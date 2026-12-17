// Parallel track: a second track beside an existing one, at the spacing of the track system, built
// from the system's own pieces so that the parts list stays right.
//
// The line of the existing track is followed piece by piece and offset sideways: a straight stays a
// straight of the same length, a curve becomes a curve of the same angle with a radius that is one
// track spacing larger (outside) or smaller (inside). Runs of straights and of equal curves are
// merged and filled with the system's pieces (fewest pieces, the standard straight preferred). Each
// run starts at its exact offset position, so a run that cannot be matched exactly (no curve of that
// radius, a length no combination of straights makes) leaves an open gap there and nothing shifts.
import { C_TRACK, SYSTEMS } from './c-track.ts';
import { advance, type Pose, type Segment } from './geometry.ts';
import { attach, exitOf, mates, worldConnectors, worldSamples, type Placed } from './layout.ts';

/** One piece of a run, entered at `entry` and left at `exit`. */
export interface RunLink { id: number; entry: string; exit: string }

const rad = (d: number) => (d * Math.PI) / 180;
const angDiff = (a: number, b: number) => ((((a - b) % 360) + 540) % 360) - 180;

/** Distance between two parallel tracks of a system: a turnout's branch with its counter-curve after it. */
export function trackSpacing(system: string): number {
  const s = SYSTEMS[system], r = s?.roles;
  if (r?.turnoutLeft && r.counterCurve) {
    const t = attach({ x: 0, y: 0, heading: 0 }, r.turnoutLeft, 'a', 1);
    const c = worldConnectors(t).find((k) => k.conn === 'c');
    if (c) {
      const cc = attach(c, r.counterCurve, 'b', 2);
      const end = worldConnectors(cc).find((k) => k.conn === 'a')!;
      if (Math.abs(angDiff(end.heading, 0)) < 0.5) return Math.round(Math.abs(end.y) * 10) / 10;
    }
  }
  return Math.round((s?.roadbed.width ?? 40) * 1.9);
}
/**
 * The line through a piece: on through its neighbours in both directions (turnouts along their main
 * route), until an open end, a buffer stop, or back at the start (a closed loop).
 */
export function lineThrough(pieces: Placed[], id: number): { links: RunLink[]; closed: boolean } {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const conns = new Map(pieces.map((p) => [p.id, worldConnectors(p)]));
  const start = byId.get(id);
  if (!start) return { links: [], closed: false };
  const r0 = C_TRACK[start.article].routes[0];
  if (!r0.to) return { links: [], closed: false };
  const links: RunLink[] = [{ id, entry: r0.from, exit: r0.to }];
  const seen = new Set([id]);
  const neighbour = (pid: number, conn: string) => {
    const c = conns.get(pid)!.find((k) => k.conn === conn)!;
    for (const q of pieces) if (q.id !== pid) { const m = conns.get(q.id)!.find((k) => mates(c, k)); if (m) return { q, conn: m.conn }; }
    return null;
  };
  let closed = false;
  // forwards
  for (let cur = links[0]; ;) {
    const n = neighbour(cur.id, cur.exit);
    if (!n) break;
    if (n.q.id === id) { closed = n.conn === links[0].entry; break; }
    if (seen.has(n.q.id)) break;
    const exit = exitOf(n.q.article, n.conn);
    if (!exit) break;
    seen.add(n.q.id);
    cur = { id: n.q.id, entry: n.conn, exit };
    links.push(cur);
  }
  if (!closed) for (let cur = links[0]; ;) {
    const n = neighbour(cur.id, cur.entry);
    if (!n || seen.has(n.q.id)) break;
    const entry = exitOf(n.q.article, n.conn);
    if (!entry) break;
    seen.add(n.q.id);
    cur = { id: n.q.id, entry, exit: n.conn };
    links.unshift(cur);
  }
  return { links, closed };
}

/** The segments of a piece in the order a train runs through it from `entry` to `exit`, and the pose it enters with. */
function runOf(p: Placed, link: RunLink): { pose: Pose; segs: Segment[] } | null {
  const piece = C_TRACK[p.article];
  const r = piece.routes.find((x) => (x.from === link.entry && x.to === link.exit) || (x.from === link.exit && x.to === link.entry));
  if (!r) return null;
  const c = worldConnectors(p).find((k) => k.conn === link.entry)!;
  const pose = { x: c.x, y: c.y, heading: (c.heading + 180) % 360 };
  const segs = r.from === link.entry ? r.segments
    : [...r.segments].reverse().map((s): Segment => (s.kind === 'arc' ? { ...s, turn: s.turn === 'left' ? 'right' : 'left' } : s));
  return { pose, segs };
}

/** Which way the left side of a run lies, in words for the buttons ("outside", "above", …). */
export function sideNames(pieces: Placed[], links: RunLink[], closed: boolean): { left: string; right: string } {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  if (closed) {
    let area = 0;
    const pts = links.map((l) => worldConnectors(byId.get(l.id)!).find((k) => k.conn === l.entry)!);
    pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; area += p.x * q.y - q.x * p.y; });
    return area > 0 ? { left: 'inside', right: 'outside' } : { left: 'outside', right: 'inside' };
  }
  let nx = 0, ny = 0;
  for (const l of links) {
    const p = byId.get(l.id)!, run = runOf(p, l);
    if (!run) continue;
    const len = C_TRACK[p.article].routes[0].length;
    nx += -Math.sin(rad(run.pose.heading)) * len; ny += Math.cos(rad(run.pose.heading)) * len;
  }
  return Math.abs(nx) > Math.abs(ny)
    ? (nx > 0 ? { left: 'on the right', right: 'on the left' } : { left: 'on the left', right: 'on the right' })
    : (ny > 0 ? { left: 'above', right: 'below' } : { left: 'below', right: 'above' });
}

interface Item { a: string; v: number; cost: number }
/** Pieces whose values add up to `target` within `tol` (fewest, cheapest), or as near below it as possible. */
export function combo(items: Item[], target: number, tol: number, res = 0.1): { list: string[]; sum: number; exact: boolean } {
  if (target <= tol) return { list: [], sum: 0, exact: Math.abs(target) <= tol };
  if (!items.length) return { list: [], sum: 0, exact: false };
  const T = Math.round(target / res), W = Math.max(1, Math.round(tol / res)), N = T + W;
  const units = items.map((i) => Math.max(1, Math.round(i.v / res)));
  const dp = new Float64Array(N + 1).fill(Infinity), from = new Int32Array(N + 1).fill(-1);
  dp[0] = 0;
  for (let s = 0; s <= N; s++) {
    if (dp[s] === Infinity) continue;
    for (let k = 0; k < items.length; k++) {
      const t = s + units[k];
      if (t <= N && dp[s] + items[k].cost < dp[t] - 1e-9) { dp[t] = dp[s] + items[k].cost; from[t] = k; }
    }
  }
  const back = (s: number) => { const out: string[] = []; let sum = 0; while (s > 0) { const k = from[s]; out.push(items[k].a); sum += items[k].v; s -= units[k]; } return { list: out, sum }; };
  let best = -1;
  for (let s = T - W; s <= N; s++) if (s >= 0 && dp[s] < Infinity && (best < 0 || dp[s] < dp[best] - 1e-9 || (Math.abs(dp[s] - dp[best]) < 1e-9 && Math.abs(s - T) < Math.abs(best - T)))) best = s;
  if (best >= 0) { const b = back(best); if (Math.abs(b.sum - target) <= tol + 0.05 * b.list.length) return { ...b, exact: true }; }
  for (let s = T; s > 0; s--) if (dp[s] < Infinity) return { ...back(s), exact: false };
  return { list: [], sum: 0, exact: false };
}

const fillMemo = new Map<string, { dp: Float64Array; from: Int32Array; units: number[]; items: Item[] }>();
const RES = 0.1, MAXLEN = 3000;
/**
 * Straights of `system` that together make `length` mm (within `tol`), fewest first and the
 * standard straight preferred; [] for no length at all, null when no combination fits.
 */
export function fillLength(system: string, length: number, tol = 1): string[] | null {
  if (Math.abs(length) <= tol) return [];
  if (length < 0) return null;
  if (length > MAXLEN - 2 * tol) { const c = combo(straightItems(system), length, tol); return c.exact ? c.list : null; }
  let f = fillMemo.get(system);
  if (!f) {
    const items = straightItems(system), units = items.map((i) => Math.max(1, Math.round(i.v / RES))), N = Math.round(MAXLEN / RES);
    const dp = new Float64Array(N + 1).fill(Infinity), from = new Int32Array(N + 1).fill(-1);
    dp[0] = 0;
    for (let s = 0; s <= N; s++) if (dp[s] < Infinity) for (let k = 0; k < items.length; k++) {
      const t = s + units[k];
      if (t <= N && dp[s] + items[k].cost < dp[t] - 1e-9) { dp[t] = dp[s] + items[k].cost; from[t] = k; }
    }
    f = { dp, from, units, items };
    fillMemo.set(system, f);
  }
  const T = Math.round(length / RES), W = Math.round(tol / RES);
  let best = -1;
  for (let s = Math.max(1, T - W); s <= T + W; s++) if (f.dp[s] < Infinity && (best < 0 || f.dp[s] < f.dp[best] - 1e-9 || (Math.abs(f.dp[s] - f.dp[best]) < 1e-9 && Math.abs(s - T) < Math.abs(best - T)))) best = s;
  if (best < 0) return null;
  const out: string[] = [];
  let sum = 0;
  for (let s = best; s > 0; s -= f.units[f.from[s]]) { out.push(f.items[f.from[s]].a); sum += f.items[f.from[s]].v; }
  return Math.abs(sum - length) <= tol + 0.05 * out.length ? out : null;
}
/** Can `length` be filled? A quick look-up for searches that try many lengths. */
export const fillable = (system: string, length: number, tol = 1) => fillLength(system, length, tol) !== null;

/** Straights of a system as items for `combo`, the standard straight a little cheaper. */
export function straightItems(system: string): Item[] {
  const s = SYSTEMS[system], std = s.roles?.straight;
  return Object.values(s.pieces).filter((p) => p.category === 'straight').map((p) => ({ a: p.article, v: p.routes[0].length, cost: p.article === std ? 0.9 : 1 }));
}
/** Curves of a system with a given radius (within 1 mm). */
function curveItems(system: string, radius: number): Item[] {
  return Object.values(SYSTEMS[system].pieces).flatMap((p) => {
    const s = p.routes[0].segments;
    return p.category === 'curve' && s.length === 1 && s[0].kind === 'arc' && Math.abs(s[0].radius - radius) < 1 ? [{ a: p.article, v: s[0].angle, cost: 1 }] : [];
  });
}

/** Lays `articles` one after another from `pose`, curves turning `turn`. */
function lay(pose: Pose, articles: string[], turn: 'left' | 'right' | null, id0: number): { pieces: Placed[]; end: Pose } {
  const out: Placed[] = [];
  let cur = pose;
  for (const a of articles) {
    const via = turn === 'right' ? 'b' : 'a';
    const p = attach(cur, a, via, id0 + out.length);
    out.push(p);
    const e = worldConnectors(p).find((k) => k.conn !== via)!;
    cur = { x: e.x, y: e.y, heading: e.heading };
  }
  return { pieces: out, end: cur };
}

export interface ParallelResult {
  pieces: Placed[];
  /** Places where the new track could not be laid, in words. */
  problems: string[];
  closed: boolean;
}

/**
 * Track parallel to the run `links`, `spacing` mm to its left (side 1) or right (side -1), made of
 * the pieces of `system`. New pieces get ids from `id0`; where track already lies, none is laid.
 */
export function parallelTrack(pieces: Placed[], links: RunLink[], side: 1 | -1, spacing: number, system: string, id0: number, closed = false): ParallelResult {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  type Off = { start: Pose; seg: Segment; src: number; copy: string | null };
  const offs: Off[] = [];
  const problems: string[] = [];
  for (const l of links) {
    const p = byId.get(l.id);
    const run = p && runOf(p, l);
    if (!run) continue;
    let pose = run.pose;
    for (const s of run.segs) {
      const h = rad(pose.heading);
      const start = { x: pose.x - Math.sin(h) * spacing * side, y: pose.y + Math.cos(h) * spacing * side, heading: pose.heading };
      const seg: Segment = s.kind === 'line' ? s : { ...s, radius: s.radius - side * spacing * (s.turn === 'left' ? 1 : -1) };
      // a straight of the system is copied as it is, so the joints of both tracks line up
      const copy = C_TRACK[p.article].category === 'straight' && SYSTEMS[system].pieces[p.article] ? p.article : null;
      offs.push({ start, seg, src: l.id, copy });
      pose = advance(pose, s);
    }
  }
  // merge runs of straights and of equal curves
  type Run = { start: Pose; seg: Segment; src: number[]; copy: (string | null)[] };
  const runs: Run[] = [];
  for (const o of offs) {
    const last = runs[runs.length - 1];
    if (last) {
      const end = advance(last.start, last.seg);
      const joined = Math.hypot(end.x - o.start.x, end.y - o.start.y) < 1 && Math.abs(angDiff(end.heading, o.start.heading)) < 0.5;
      if (joined && last.seg.kind === 'line' && o.seg.kind === 'line') { last.seg = { ...last.seg, length: last.seg.length + o.seg.length }; last.src.push(o.src); last.copy.push(o.copy); continue; }
      if (joined && last.seg.kind === 'arc' && o.seg.kind === 'arc' && last.seg.turn === o.seg.turn && Math.abs(last.seg.radius - o.seg.radius) < 0.5) { last.seg = { ...last.seg, angle: last.seg.angle + o.seg.angle }; last.src.push(o.src); continue; }
    }
    runs.push({ start: o.start, seg: o.seg, src: [o.src], copy: [o.copy] });
  }
  // a closed loop that starts in the middle of a straight or curve: join the last run to the first
  if (closed && runs.length > 1) {
    const a = runs[runs.length - 1], b = runs[0], end = advance(a.start, a.seg);
    const joined = Math.hypot(end.x - b.start.x, end.y - b.start.y) < 1;
    if (joined && a.seg.kind === 'line' && b.seg.kind === 'line') { b.start = a.start; b.seg = { ...b.seg, length: a.seg.length + b.seg.length }; b.copy = [...a.copy, ...b.copy]; runs.pop(); }
    else if (joined && a.seg.kind === 'arc' && b.seg.kind === 'arc' && a.seg.turn === b.seg.turn && Math.abs(a.seg.radius - b.seg.radius) < 0.5) { b.start = a.start; b.seg = { ...b.seg, angle: a.seg.angle + b.seg.angle }; runs.pop(); }
  }
  const out: Placed[] = [];
  const sItems = straightItems(system);
  let short = 0;
  for (const r of runs) {
    const id = id0 + out.length;
    if (r.seg.kind === 'line') {
      if (r.copy.every((a) => a)) { out.push(...lay(r.start, r.copy as string[], null, id).pieces); continue; }
      const c = combo(sItems, r.seg.length, 1);
      if (!c.exact) short++;
      out.push(...lay(r.start, c.list, null, id).pieces);
    } else {
      if (r.seg.radius < 50) { problems.push(`no room for a curve on the inside of radius ${Math.round(r.seg.radius + spacing)} mm`); continue; }
      const items = curveItems(system, r.seg.radius);
      if (!items.length) { problems.push(`${SYSTEMS[system].name} has no curve of radius ${(Math.round(r.seg.radius * 10) / 10)} mm`); continue; }
      const c = combo(items, r.seg.angle, 0.2, 0.01);
      if (!c.exact) short++;
      out.push(...lay(r.start, c.list, r.seg.turn, id).pieces);
    }
  }
  if (short) problems.push(`${short} short gap${short > 1 ? 's' : ''} where no combination of pieces fits exactly`);
  // no new track where track already lies
  const cell = 20, grid = new Map<string, { x: number; y: number }[]>();
  for (const p of pieces) for (const q of worldSamples(p)) {
    const k = `${Math.floor(q.x / cell)},${Math.floor(q.y / cell)}`;
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(q);
  }
  const taken = (q: { x: number; y: number }) => {
    const gx = Math.floor(q.x / cell), gy = Math.floor(q.y / cell);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of grid.get(`${gx + i},${gy + j}`) ?? []) if (Math.hypot(o.x - q.x, o.y - q.y) < 8) return true;
    return false;
  };
  let kept = out.filter((p) => { const s = worldSamples(p); return s.filter(taken).length < s.length / 2; });
  if (kept.length < out.length) problems.push('skipped where track already lies');
  // raised track: the new track follows the height of the old one beside it
  const src = links.map((l) => byId.get(l.id)!).filter(Boolean);
  if (src.some((p) => p.z || p.bank || p.bridge)) {
    const joints = src.flatMap((p) => worldConnectors(p).map((c) => ({ ...c, z: p.z?.[c.conn] ?? 0, p })));
    kept = kept.map((p) => {
      const z: Record<string, number> = {};
      let near = joints[0];
      for (const c of worldConnectors(p)) {
        const two = [...joints].sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y)).slice(0, 2);
        near = two[0];
        const d0 = Math.hypot(two[0].x - c.x, two[0].y - c.y), d1 = two[1] ? Math.hypot(two[1].x - c.x, two[1].y - c.y) : Infinity;
        z[c.conn] = d1 === Infinity ? two[0].z : (two[0].z * d1 + two[1].z * d0) / (d0 + d1);
      }
      const lifted = Object.values(z).some((v) => v > 0.05);
      return { ...p, ...(lifted ? { z } : {}), ...(near.p.bank ? { bank: near.p.bank } : {}), ...(near.p.bridge ? { bridge: near.p.bridge } : {}) };
    });
  }
  return { pieces: kept.map((p, i) => ({ ...p, id: id0 + i })), problems, closed };
}


/** The pieces of a freshly drawn run as a run, in the order they were laid, starting at `start`. */
export function runOfDrawn(drawn: Placed[], start: { x: number; y: number }): RunLink[] {
  const out: RunLink[] = [];
  let at = start;
  for (const p of drawn) {
    const cs = worldConnectors(p);
    const entry = cs.reduce((b, c) => (Math.hypot(c.x - at.x, c.y - at.y) < Math.hypot(b.x - at.x, b.y - at.y) ? c : b), cs[0]);
    const exit = exitOf(p.article, entry.conn);
    if (!exit) break;
    out.push({ id: p.id, entry: entry.conn, exit });
    at = cs.find((c) => c.conn === exit)!;
  }
  return out;
}

/**
 * Extra tracks beside a run being drawn: `tracks` − 1 of them, each one spacing further out, on
 * the left (1) or right (−1), or on whichever side the system has the curves for (0, keeping
 * `prefer` when both sides do equally well). Curves get the radius one, two or three spacings
 * larger or smaller.
 */
export function besideDrawn(pieces: Placed[], drawn: Placed[], start: { x: number; y: number }, tracks: number, side: 1 | -1 | 0, system: string, id0: number, prefer: 1 | -1 = -1): { pieces: Placed[]; side: 1 | -1; problems: string[] } {
  const links = runOfDrawn(drawn, start);
  const spacing = trackSpacing(system);
  // the system's radii (of curves that make a quarter circle), and the way the drawn run mostly turns
  const radii = [...new Set(Object.values(SYSTEMS[system].pieces).flatMap((p) => {
    const g = p.routes[0].segments;
    return p.category === 'curve' && g.length === 1 && g[0].kind === 'arc' && Math.abs(90 / g[0].angle - Math.round(90 / g[0].angle)) < 1e-6 ? [Math.round(g[0].radius * 10) / 10] : [];
  }))].sort((a, b) => a - b);
  const byId = new Map(drawn.map((p) => [p.id, p]));
  let turn = 0;
  const seen = new Map<number, number>();
  for (const l of links) {
    const run = runOf(byId.get(l.id)!, l);
    for (const g of run?.segs ?? []) if (g.kind === 'arc') {
      turn += (g.turn === 'left' ? 1 : -1) * g.angle;
      const r = Math.round(g.radius * 10) / 10;
      seen.set(r, (seen.get(r) ?? 0) + g.angle);
    }
  }
  const R = [...seen].sort((a, b) => b[1] - a[1])[0]?.[0];
  /** How far out track k lies: on curves the next radius out (or in) of the system, else k spacings. */
  const offset = (s: 1 | -1, k: number) => {
    const i = R == null ? -1 : radii.findIndex((r) => Math.abs(r - R) < 0.5);
    if (i < 0 || !turn) return spacing * k;
    const outward = (turn > 0) !== (s > 0);
    const j = outward ? i + k : i - k;
    if (j < 0 || j >= radii.length) return spacing * k;
    const d = Math.abs(radii[j] - radii[i]);
    // only radii that are a track spacing apart, more or less (R4 and R5 of Märklin C are 64.3 mm apart)
    return Math.abs(d / k - spacing) < spacing * 0.25 ? d : spacing * k;
  };
  const lay = (s: 1 | -1) => {
    const out: Placed[] = [], problems: string[] = [];
    for (let k = 1; k < tracks; k++) {
      const r = parallelTrack([...pieces, ...drawn, ...out], links, s, offset(s, k), system, id0 + out.length);
      out.push(...r.pieces);
      for (const p of r.problems) if (!problems.includes(p) && !/already lies/.test(p)) problems.push(p);
    }
    return { pieces: out, side: s, problems };
  };
  if (tracks < 2 || !links.length) return { pieces: [], side: side || prefer, problems: [] };
  if (side) return lay(side);
  const a = lay(prefer), b = lay(prefer === 1 ? -1 : 1);
  return b.problems.length < a.problems.length ? b : a;
}
