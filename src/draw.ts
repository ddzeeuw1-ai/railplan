// Drawing and dragging: pulling track from an open end, and snapping a loose piece into place.
import { activeSystem, C_TRACK, SYSTEMS } from './c-track.ts';
import { closingArticles, buildClosure, findClosures, movesFor, step, type Move } from './close.ts';
import { analyse, attach, replacements, worldConnectors, type Placed, type WorldConn } from './layout.ts';
import type { Hole, Pt } from './table.ts';

type Pose = { x: number; y: number; heading: number };

/**
 * Curves of the same radius, from large to small (30°, 15°, 7.5°), keyed by the largest. Worked
 * out from every system's data: per radius, the curves whose angle divides the largest one (which
 * itself divides 90°), so odd counter-curves (24.3°, 5.7°, 12.1°) are left out.
 */
export const CURVE_FAMILY: Record<string, string[]> = (() => {
  const out: Record<string, string[]> = {};
  const fits = (whole: number, part: number) => Math.abs(whole / part - Math.round(whole / part)) < 1e-6;
  for (const sys of Object.values(SYSTEMS)) {
    const byRadius = new Map<number, { article: string; angle: number }[]>();
    for (const p of Object.values(sys.pieces)) {
      if (p.category !== 'curve' || p.routes[0].segments.length !== 1) continue;
      const g = p.routes[0].segments[0];
      if (g.kind !== 'arc' || !fits(90, g.angle)) continue;
      const r = Math.round(g.radius * 10) / 10;
      (byRadius.get(r) ?? byRadius.set(r, []).get(r)!).push({ article: p.article, angle: g.angle });
    }
    for (const list of byRadius.values()) {
      list.sort((a, b) => b.angle - a.angle);
      const top = list[0].angle;
      out[list[0].article] = list.filter((c) => fits(top, c.angle)).map((c) => c.article);
    }
  }
  return out;
})();
/** The 30° curves of the project's system, smallest radius first. */
export const familiesOfSystem = () => Object.keys(CURVE_FAMILY).filter((a) => activeSystem().pieces[a])
  .sort((a, b) => arcOf(a).radius - arcOf(b).radius);
/** The standard curve of the project's system (R1 for Märklin C, R40 for LEGO). */
export const baseCurve = () => {
  const role = activeSystem().roles?.curve;
  if (role && CURVE_FAMILY[role]) return role;
  return familiesOfSystem()[0] ?? Object.values(activeSystem().pieces).find((p) => p.category === 'curve')?.article ?? '24130';
};
const arcOf = (article: string) => { const s = C_TRACK[article].routes[0].segments.find((g) => g.kind === 'arc'); return s && s.kind === 'arc' ? s : { radius: 360, angle: 30 }; };
/** The 30° curve of this article's radius; R1 if it is not a curve. */
export function familyOf(article: string | undefined): string {
  for (const [base, list] of Object.entries(CURVE_FAMILY)) if (article && list.includes(article)) return base;
  return baseCurve();
}

// moves of the project's system, worked out once per system
const memo = new Map<string, { straight: Move[]; close: Move[] }>();
const movesOf = () => {
  const id = activeSystem().id;
  if (!memo.has(id)) memo.set(id, {
    straight: movesFor(Object.values(activeSystem().pieces).filter((p) => p.category === 'straight').map((p) => p.article)).sort((a, b) => b.len - a.len),
    close: movesFor(closingArticles()),
  });
  return memo.get(id)!;
};
const offTo = (p: Pose, t: Pt) => {
  const bearing = (Math.atan2(t.y - p.y, t.x - p.x) * 180) / Math.PI;
  return ((((bearing - p.heading) % 360) + 540) % 360) - 180;
};

/**
 * Steers from `start` towards the point `target`: straight on if the heading is right, otherwise
 * turning with curves of the chosen radius. Stops close to the target.
 */
/** How many of each article are left; null means anything goes. */
export type Left = Record<string, number> | null;

export function greedyPath(start: Pose, target: Pt, curve = baseCurve(), coarse = false, left: Left = null): Move[] {
  const used = new Map<string, number>();
  const free = (m: Move) => !left || (left[m.article] ?? 0) - (used.get(m.article) ?? 0) > 0;
  // coarse: only 30° curves, so what follows is easy to close exactly
  const family = CURVE_FAMILY[familyOf(curve)].slice(0, coarse ? 1 : 3).map((a) => movesFor([a])); // per angle: [left, right]
  const radius = arcOf(familyOf(curve)).radius;
  const out: Move[] = [];
  let pose = start, sameWay = 0, lastTurn = 0, turned = 0;
  // distance to the target after each piece; the path ends where it came closest
  const reach: number[] = [];
  const d0 = Math.hypot(target.x - start.x, target.y - start.y);
  for (let i = 0; i < 60; i++) {
    const d = Math.hypot(target.x - pose.x, target.y - pose.y);
    if (d < 45) break;
    const off = offTo(pose, target), abs = Math.abs(off);
    let move: Move | undefined, forced = false;
    if (abs <= (coarse ? 15 : 4)) move = movesOf().straight.find((m) => m.len <= d + 20 && free(m));
    else {
      // if the target lies inside the turning circle, first go straight a little to make room
      const h = ((pose.heading + (off > 0 ? 90 : -90)) * Math.PI) / 180;
      const centre = { x: pose.x + radius * Math.cos(h), y: pose.y + radius * Math.sin(h) };
      if (Math.hypot(target.x - centre.x, target.y - centre.y) < radius - 25 && abs < 100) { move = movesOf().straight.find((m) => m.len <= 190 && free(m)); forced = true; }
      else {
        // the curve whose angle fits best, from what is (still) available
        const usable = family.filter((f) => free(f[0]));
        const ang = (f: Move[]) => Math.min(f[0].dh, 360 - f[0].dh);
        const best = usable.sort((p, q) => Math.abs(ang(p) - Math.min(abs, 30)) - Math.abs(ang(q) - Math.min(abs, 30)))[0];
        move = best?.[off > 0 ? 0 : 1];
      }
    }
    if (!move) break;
    const next = step(pose, move);
    if (move.dh === 0 && !forced && Math.hypot(target.x - next.x, target.y - next.y) > d) break;
    // do not keep circling a target that lies inside the curve
    const way = move.dh === 0 ? 0 : move.via === 'a' ? 1 : -1;
    sameWay = way !== 0 && way === lastTurn ? sameWay + 1 : way !== 0 ? 1 : sameWay;
    if (way !== 0) lastTurn = way;
    if (sameWay > 12) break;
    // more than half a turn is no longer a route but a loop around a target that cannot be reached
    turned += way * Math.min(move.dh, 360 - move.dh);
    if (Math.abs(turned) > 270) break;
    out.push(move);
    // turning far counts as a detour: 1.2 mm per degree beyond 120°
    reach.push(Math.hypot(target.x - next.x, target.y - next.y) + Math.max(0, Math.abs(turned) - 120) * 1.2);
    used.set(move.article, (used.get(move.article) ?? 0) + 1);
    pose = next;
  }
  // if the target lies inside the turning circle the curve circles it: cut at the closest point
  let best = -1, bd = d0;
  reach.forEach((r, i) => { if (r < bd - 1) { bd = r; best = i; } });
  const path = out.slice(0, best + 1);
  const off0 = offTo(start, target);
  if (d0 >= 45 && Math.abs(off0) > 15 && path.every((m) => m.dh === 0)) {
    // out of reach with this radius: one curve that way, so the track still follows the cursor
    const first = family.find((f) => !left || (left[f[0].article] ?? 0) > 0);
    return first ? [first[off0 > 0 ? 0 : 1]] : [];
  }
  return path;
}

const build = (start: Pose, moves: Move[], id0: number): Placed[] => {
  const out: Placed[] = [];
  let p = start;
  for (const m of moves) { out.push(attach(p, m.article, m.via, id0 + out.length)); p = step(p, m); }
  return out;
};

export interface Drawn { pieces: Placed[]; connected: boolean; clean: boolean }

/**
 * Track from the open end `from` to the cursor. If the cursor hovers over another open end
 * (`to`), a run is searched for that joins it exactly.
 */
export function drawPath(
  pieces: Placed[], from: WorldConn, cursor: Pt, to: WorldConn | null,
  table: Pt[], holes: Hole[], curve: string, id0: number, left: Left = null, coarse = false,
): Drawn {
  const owned = (m: Move) => !left || (left[m.article] ?? 0) > 0;
  const check = (extra: Placed[]) => {
    if (left) {
      const n = new Map<string, number>();
      for (const p of extra) n.set(p.article, (n.get(p.article) ?? 0) + 1);
      if ([...n].some(([a, k]) => k > (left[a] ?? 0))) return false;
    }
    const a = analyse([...pieces, ...extra], table, holes);
    return !extra.some((p) => a.collisions.has(p.id) || a.outside.has(p.id));
  };
  if (!to) {
    // coarse (only whole curves, no small corrections the other way) when tracks are laid beside it
    const extra = build(from, greedyPath(from, cursor, curve, coarse, left), id0);
    return { pieces: extra, connected: false, clean: check(extra) };
  }
  // First steer to a point straight in front of the target, then close the last bit exactly.
  // Several approaches are tried: direct, and with a straight piece first.
  const h = (to.heading * Math.PI) / 180;
  const aim = { x: to.x + 260 * Math.cos(h), y: to.y + 260 * Math.sin(h) };
  const base = familyOf(curve);
  const fast = movesFor([...movesOf().straight.map((m) => m.article), base]).filter(owned);
  const all = movesOf().close.filter(owned);
  const leads: Move[][] = [greedyPath(from, aim, curve, true, left)];
  for (const s of movesOf().straight.filter(owned)) leads.push([s, ...greedyPath(step(from, s), aim, curve, true, left)]);
  let fallback: Placed[] | null = null;
  const attempt = (prefix: Move[], moves: Move[]): Drawn | null => {
    const end = prefix.reduce(step, from as Pose);
    if (Math.hypot(to.x - end.x, to.y - end.y) > 1900) return null;
    for (const raw of findClosures(end, to, moves, 3, 6)) {
      const head = build(from, prefix, id0);
      const extra = [...head, ...buildClosure(end, to, raw, id0 + head.length)];
      if (check(extra)) return { pieces: extra, connected: true, clean: true };
      fallback ??= extra;
    }
    return null;
  };
  // short gaps and odd angles: try every straight and curve
  const direct = attempt([], all);
  if (direct) return direct;
  for (const lead of leads)
    for (let cut = 0; cut <= lead.length; cut++) {
      const hit = attempt(lead.slice(0, lead.length - cut), fast);
      if (hit) return hit;
    }
  for (let cut = 0; cut <= Math.min(3, leads[0].length); cut++) {
    const hit = attempt(leads[0].slice(0, leads[0].length - cut), all);
    if (hit) return hit;
  }
  if (fallback) return { pieces: fallback, connected: true, clean: false };
  const extra = build(from, greedyPath(from, to, curve, false, left), id0);
  return { pieces: extra, connected: false, clean: check(extra) };
}

export interface Snapped { placed: Placed; target: WorldConn | null; via: string }

/**
 * Placement for a piece hovering over the table. Near an open end it snaps onto it, in the
 * orientation that puts the piece closest under the cursor (so you choose a curve's side by
 * moving the cursor that way). Otherwise it lies loose under the cursor.
 */
export function snapPlacement(article: string, cursor: Pt, rot: number, open: WorldConn[], reach: number, id: number): Snapped {
  const centreOf = (p: Placed) => {
    const cs = worldConnectors(p);
    return { x: cs.reduce((s, c) => s + c.x, 0) / cs.length, y: cs.reduce((s, c) => s + c.y, 0) / cs.length };
  };
  const near = open.filter((o) => Math.hypot(o.x - cursor.x, o.y - cursor.y) <= reach)
    .sort((p, q) => Math.hypot(p.x - cursor.x, p.y - cursor.y) - Math.hypot(q.x - cursor.x, q.y - cursor.y))[0];
  if (near) {
    let best: Snapped | null = null, bestD = Infinity;
    for (const c of C_TRACK[article].connectors) {
      const placed = attach(near, article, c.id, id), m = centreOf(placed);
      // a piece with one connector has its middle on that point: use the distance to its end instead
      const d = Math.hypot(m.x - cursor.x, m.y - cursor.y);
      if (d < bestD) { bestD = d; best = { placed, target: near, via: c.id }; }
    }
    if (best) return best;
  }
  const free = attach({ x: 0, y: 0, heading: rot }, article, 'a', id), m = centreOf(free);
  return { placed: { ...free, x: free.x + cursor.x - m.x, y: free.y + cursor.y - m.y }, target: null, via: 'a' };
}

export const TURNOUTS = ['24611', '24612', '24671', '24672', '24711', '24712', '53407', '53404'];

const turning = (pieces: Placed[]) =>
  pieces.reduce((sum, p) => sum + (C_TRACK[p.article].category === 'curve' ? arcOf(p.article).angle : 0), 0);

/**
 * Drawing onto existing track: puts a turnout into the track near the cursor (the piece pointed
 * at or a neighbour, wherever the branch lines up best) and draws the track up to that branch.
 * Returns null if no turnout nearby fits for the track to join.
 */
export function turnoutConnect(
  pieces: Placed[], over: Placed, from: WorldConn, cursor: Pt,
  table: Pt[], holes: Hole[], curve: string, left: Left = null, clearance = 75,
): (Drawn & { swap: Placed }) | null {
  const centre = (p: Placed) => { const c = worldConnectors(p); return { x: c.reduce((s, k) => s + k.x, 0) / c.length, y: c.reduce((s, k) => s + k.y, 0) / c.length }; };
  // the piece pointed at and the pieces around it, nearest first
  const near = pieces.filter((p) => p.id !== from.piece && Math.hypot(centre(p).x - cursor.x, centre(p).y - cursor.y) < 650)
    .sort((a, b) => (a.id === over.id ? -1 : b.id === over.id ? 1 : Math.hypot(centre(a).x - cursor.x, centre(a).y - cursor.y) - Math.hypot(centre(b).x - cursor.x, centre(b).y - cursor.y)));
  const options: { target: Placed; swap: Placed; to: WorldConn; score: number }[] = [];
  for (const target of near) {
    const others = pieces.filter((p) => p.id !== target.id).flatMap(worldConnectors);
    for (const article of TURNOUTS) {
      if (left && !(left[article] > 0)) continue;
      for (const swap of replacements(target, pieces, article))
        for (const c of worldConnectors(swap)) {
          if (others.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < 3)) continue; // this end is already joined
          // the branch must point at the start of the new line, and the line at the branch
          const dx = from.x - c.x, dy = from.y - c.y, d = Math.hypot(dx, dy) || 1;
          const hc = (c.heading * Math.PI) / 180, hf = (from.heading * Math.PI) / 180;
          const a1 = (dx * Math.cos(hc) + dy * Math.sin(hc)) / d, a2 = -(dx * Math.cos(hf) + dy * Math.sin(hf)) / d;
          if (a1 < -0.2 || a2 < -0.2) continue;
          options.push({ target, swap, to: c, score: d * (3 - a1 - a2) + (target.id === over.id ? 0 : 150) });
        }
    }
  }
  options.sort((a, b) => a.score - b.score);
  let best: (Drawn & { swap: Placed; cost: number }) | null = null;
  const owned = movesOf().close.filter((m) => !left || (left[m.article] ?? 0) > 0);
  // preferably only straight track, curves of the radius being built and the turnout's counter-curve
  const family = new Set([...CURVE_FAMILY[familyOf(curve)], ...[activeSystem().roles?.counterCurve, '24206'].filter((a): a is string => !!a)]);
  const tidy = owned.filter((m) => C_TRACK[m.article].category === 'straight' || family.has(m.article));
  for (const [moves, n] of [[tidy, 10], [owned, 6]] as const) {
  if (best?.clean) break;
  for (const o of options.slice(0, n)) {
    const with_ = pieces.map((p) => (p.id === o.target.id ? o.swap : p));
    // fast: close directly with at most 6 pieces, or first roughly towards the branch and then close
    const ways: Move[][] = [[]];
    const dist = Math.hypot(o.to.x - from.x, o.to.y - from.y);
    if (dist > 700) {
      const h = (o.to.heading * Math.PI) / 180;
      const lead = greedyPath(from, { x: o.to.x + 300 * Math.cos(h), y: o.to.y + 300 * Math.sin(h) }, curve, true, left);
      for (let cut = 0; cut <= Math.min(4, lead.length); cut++) ways.push(lead.slice(0, lead.length - cut));
    }
    for (const prefix of ways) {
      const end = prefix.reduce(step, from as Pose);
      if (Math.hypot(o.to.x - end.x, o.to.y - end.y) > 1500) continue;
      const raw = findClosures(end, o.to, moves, 3, 4)[0];
      if (!raw) continue;
      const head = build(from, prefix, 900000);
      const extra = [...head, ...buildClosure(end, o.to, raw, 900000 + head.length)];
      if (turning(extra) > 200) continue; // no loops
      if (left) {
        const n = new Map<string, number>();
        for (const p of [...extra, o.swap]) n.set(p.article, (n.get(p.article) ?? 0) + 1);
        if ([...n].some(([art, k]) => k > (left[art] ?? 0))) continue;
      }
      const a = analyse([...with_, ...extra], table, holes, clearance);
      const clean = !extra.some((p) => a.collisions.has(p.id) || a.outside.has(p.id)) && !a.collisions.has(o.swap.id);
      const cost = extra.length + turning(extra) / 30 + (clean ? 0 : 100);
      if (!best || cost < best.cost) best = { pieces: extra, connected: true, clean, swap: o.swap, cost };
      break;
    }
    if (best?.clean && best.pieces.length <= 5) break;
  }
  }
  if (!best) return null;
  const { cost: _c, ...out } = best;
  return out;
}

/**
 * Drawing with a key held: a fixed shape instead of following the cursor freely.
 * straight: only straight track, as far ahead as the cursor;
 * corner: straight on, a quarter turn towards the cursor's side, and straight on to the cursor (an L);
 * uturn: straight on and half a turn back, towards the cursor's side;
 * curves: only curves of one radius, as far round as comes closest to the cursor.
 */
export type DrawShape = 'straight' | 'corner' | 'uturn' | 'curves';

/** The moves of a drawing shape from `start` towards `target`, using only what is `left`. */
export function shapedPath(start: Pose, target: Pt, shape: DrawShape, curve = baseCurve(), left: Left = null): Move[] {
  const used = new Map<string, number>();
  const free = (m: Move) => !left || (left[m.article] ?? 0) - (used.get(m.article) ?? 0) > 0;
  const take = (m: Move) => { used.set(m.article, (used.get(m.article) ?? 0) + 1); return m; };
  const h = (start.heading * Math.PI) / 180, dx = target.x - start.x, dy = target.y - start.y;
  const ahead = dx * Math.cos(h) + dy * Math.sin(h), side = -dx * Math.sin(h) + dy * Math.cos(h);
  const straights = movesOf().straight;
  /** Straight pieces, longest first, to cover `d` mm as closely as the pieces allow. */
  const run = (d: number): Move[] => {
    const out: Move[] = [];
    let rest = d;
    for (let i = 0; i < 40 && rest > 0; i++) {
      const m = straights.find((s) => s.len <= rest + 12 && free(s)) ?? (rest > (straights.at(-1)?.len ?? 0) / 2 ? [...straights].reverse().find(free) : undefined);
      if (!m) break;
      out.push(take(m)); rest -= m.len;
    }
    return out;
  };
  // curves of the radius in use: the largest angle first (30° for most systems)
  const family = CURVE_FAMILY[familyOf(curve)].map((a) => movesFor([a]));
  const radius = arcOf(familyOf(curve)).radius;
  const turnWay = side >= 0 ? 0 : 1; // via a turns left, via b turns right
  /** Curves that together turn `deg` degrees towards the cursor's side. */
  const turn = (deg: number): Move[] => {
    const out: Move[] = [];
    let rest = deg;
    for (let i = 0; i < 48 && rest > 0.5; i++) {
      const f = family.find((x) => { const a = Math.min(x[0].dh, 360 - x[0].dh); return a <= rest + 0.5 && free(x[turnWay]); });
      if (!f) break;
      out.push(take(f[turnWay])); rest -= Math.min(f[0].dh, 360 - f[0].dh);
    }
    return out;
  };
  if (shape === 'straight') return run(Math.max(0, ahead));
  if (shape === 'corner') return [...run(ahead - radius), ...turn(90), ...run(Math.abs(side) - radius)];
  if (shape === 'uturn') return [...run(ahead - radius), ...turn(180)];
  // curves only: as many as bring the end closest to the cursor, up to a full circle
  const all = turn(360);
  let pose = start, best = 0, bd = Math.hypot(dx, dy);
  all.forEach((m, i) => {
    pose = step(pose, m);
    const d = Math.hypot(target.x - pose.x, target.y - pose.y);
    if (d < bd - 1) { bd = d; best = i + 1; }
  });
  return all.slice(0, Math.max(1, best));
}

/** Track of a fixed shape from the open end `from` towards the cursor (see shapedPath). */
export function drawShaped(
  pieces: Placed[], from: WorldConn, cursor: Pt, shape: DrawShape,
  table: Pt[], holes: Hole[], curve: string, id0: number, left: Left = null, clearance?: number,
): Drawn {
  const extra = build(from, shapedPath(from, cursor, shape, curve, left), id0);
  const a = analyse([...pieces, ...extra], table, holes, clearance);
  return { pieces: extra, connected: false, clean: !extra.some((p) => a.collisions.has(p.id) || a.outside.has(p.id)) };
}
