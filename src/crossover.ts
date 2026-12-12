// Crossovers between parallel tracks: two turnouts joined branch to branch, or a double slip switch
// with a turnout (or a turnout on each side, between three tracks). They are found from the track
// system's own pieces, so every system gets the connections its articles really make, at its own
// track spacing. On each track, the straights where the connection goes are taken out and the
// rest is filled again with straights, so both tracks stay whole.
import { C_TRACK, SYSTEMS } from './c-track.ts';
import { norm } from './geometry.ts';
import { attach, worldConnectors, zOf, type Placed } from './layout.ts';
import { fillLength, straightItems } from './parallel.ts';

const rad = (d: number) => (d * Math.PI) / 180;
type Frame = { x: number; y: number; h: number };
const toLocal = (f: Frame, x: number, y: number) => {
  const c = Math.cos(rad(-f.h)), s = Math.sin(rad(-f.h)), dx = x - f.x, dy = y - f.y;
  return { x: c * dx - s * dy, y: s * dx + c * dy };
};
const toWorld = (f: Frame, p: Placed): Placed => {
  const c = Math.cos(rad(f.h)), s = Math.sin(rad(f.h));
  return { ...p, x: f.x + c * p.x - s * p.y, y: f.y + s * p.x + c * p.y, rot: norm(p.rot + f.h) };
};

/** A straight piece seen from the frame: the line it lies on and where it starts and ends. */
interface OnLine { p: Placed; y: number; x0: number; x1: number }
function onLine(f: Frame, p: Placed): OnLine | null {
  if (C_TRACK[p.article].category !== 'straight') return null;
  const cs = worldConnectors(p).map((c) => ({ ...toLocal(f, c.x, c.y), h: c.heading - f.h }));
  if (cs.length !== 2 || Math.abs(cs[0].y - cs[1].y) > 0.8 || Math.abs(Math.sin(rad(cs[0].h))) > 0.03) return null;
  return { p, y: (cs[0].y + cs[1].y) / 2, x0: Math.min(cs[0].x, cs[1].x), x1: Math.max(cs[0].x, cs[1].x) };
}

/** A connection between parallel tracks, laid out with track 0 on the x axis. */
export interface Unit {
  pieces: Placed[];
  /** The stretch of each track it takes. */
  lines: { y: number; x0: number; x1: number }[];
  /** Ends that are left open (the far side of a double slip). */
  open: number;
}

/** Two connectors of a placed piece on the line y = Y, joined by a straight route. */
function straightOn(p: Placed, Y: number): { conns: string[]; x0: number; x1: number } | null {
  const cs = worldConnectors(p);
  for (const r of C_TRACK[p.article].routes) {
    if (!r.to || !r.segments.every((s) => s.kind === 'line')) continue;
    const a = cs.find((c) => c.conn === r.from)!, b = cs.find((c) => c.conn === r.to)!;
    if (Math.abs(a.y - Y) < 1 && Math.abs(b.y - Y) < 1 && Math.abs(Math.sin(rad(a.heading))) < 0.03) return { conns: [a.conn, b.conn], x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x) };
  }
  return null;
}
const linked = (article: string, a: string, b: string) => C_TRACK[article].routes.some((r) => (r.from === a && r.to === b) || (r.from === b && r.to === a));

const unitMemo = new Map<string, Unit[]>();
/**
 * Every connection between a track on the x axis and a parallel track at y = Y (and, through the far
 * side of a double slip, one at y = −Y too when `both`), from the switches of `system`.
 */
export function units(system: string, Y: number, both = false): Unit[] {
  const key = `${system}|${Y.toFixed(1)}|${both}`;
  if (unitMemo.has(key)) return unitMemo.get(key)!;
  const pieces = SYSTEMS[system].pieces;
  // turnouts with a straight main track, and double slips (two straight routes); no three-way or curved turnouts
  const straightRoutes = (a: string) => C_TRACK[a].routes.filter((r) => r.to && r.segments.every((x) => x.kind === 'line')).length;
  const switches = Object.values(pieces).filter((p) => p.category === 'turnout' && ((p.connectors.length === 3 && straightRoutes(p.article) === 1) || (p.connectors.length === 4 && straightRoutes(p.article) === 2))).map((p) => p.article);
  // the standard turnouts first; of two switches with the same shape (24624 and its digital twin 24620) only the first
  const roles = SYSTEMS[system].roles;
  const shape = (a: string) => C_TRACK[a].connectors.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)},${c.heading.toFixed(1)}`).join(' ');
  switches.sort((a, b) => Number(b === roles?.turnoutLeft || b === roles?.turnoutRight) - Number(a === roles?.turnoutLeft || a === roles?.turnoutRight) || Number(/digital/i.test(C_TRACK[a].name)) - Number(/digital/i.test(C_TRACK[b].name)) || a.localeCompare(b));
  for (let i = switches.length - 1; i > 0; i--) if (switches.slice(0, i).some((x) => shape(x) === shape(switches[i]))) switches.splice(i, 1);
  const plain = switches.filter((a) => C_TRACK[a].connectors.length === 3);
  const sign = Math.sign(Y);
  const out: Unit[] = [];
  const seen = new Set<string>();
  const add = (list: Placed[], lines: Unit['lines']) => {
    const x = Math.min(...lines.map((l) => l.x0));
    const ps = list.map((p, i) => ({ ...p, id: i, x: p.x - x }));
    const ls = lines.map((l) => ({ y: l.y, x0: l.x0 - x, x1: l.x1 - x }));
    const k = ps.map((p) => `${p.article}@${p.x.toFixed(0)},${p.y.toFixed(0)},${norm(p.rot).toFixed(0)}`).sort().join(' ');
    if (seen.has(k)) return;
    seen.add(k);
    // ends not joined inside the unit and not on one of its tracks
    const cs = ps.flatMap(worldConnectors);
    const open = cs.filter((c) => !cs.some((o) => o !== c && o.piece !== c.piece && Math.hypot(o.x - c.x, o.y - c.y) < 1) && !ls.some((l) => Math.abs(c.y - l.y) < 1 && Math.abs(Math.sin(rad(c.heading))) < 0.03)).length;
    out.push({ pieces: ps, lines: ls, open });
  };
  for (const a1 of switches) for (const r of C_TRACK[a1].routes) {
    if (!r.to || !r.segments.every((s) => s.kind === 'line')) continue;
    for (const at of [r.from, r.to]) {
      const p1 = attach({ x: 0, y: 0, heading: 0 }, a1, at, 0);
      const main = straightOn(p1, 0);
      if (!main) continue;
      const cs = worldConnectors(p1).filter((c) => !main.conns.includes(c.conn));
      for (const k of cs) {
        if (Math.sin(rad(k.heading)) * sign < 0.1) continue;
        for (const a2 of both ? plain : switches) for (const c2 of C_TRACK[a2].connectors) {
          const p2 = attach(k, a2, c2.id, 1);
          const there = straightOn(p2, Y);
          if (!there || there.conns.includes(c2.id) || !there.conns.some((t) => linked(a2, c2.id, t))) continue;
          const lines = [{ y: 0, x0: main.x0, x1: main.x1 }, { y: Y, x0: there.x0, x1: there.x1 }];
          if (!both) { add([p1, p2], lines); continue; }
          // the far side of a double slip on the middle track, to a turnout on the third track
          for (const k2 of cs) {
            if (k2 === k || Math.sin(rad(k2.heading)) * sign > -0.1) continue;
            for (const a3 of plain) for (const c3 of C_TRACK[a3].connectors) {
              const p3 = attach(k2, a3, c3.id, 2);
              const far = straightOn(p3, -Y);
              if (!far || far.conns.includes(c3.id) || !far.conns.some((t) => linked(a3, c3.id, t))) continue;
              add([p1, p2, p3], [...lines, { y: -Y, x0: far.x0, x1: far.x1 }]);
            }
          }
        }
      }
    }
  }
  // fewest open ends first, then the fewest and most standard pieces
  const std = (u: Unit) => u.pieces.filter((p) => p.article !== roles?.turnoutLeft && p.article !== roles?.turnoutRight).length;
  out.sort((a, b) => a.open - b.open || a.pieces.length - b.pieces.length || std(a) - std(b));
  unitMemo.set(key, out);
  return out;
}

export interface Connection {
  /** Short description, such as "24611 + 24611". */
  title: string;
  note: string;
  /** The new pieces, in the world, with ids from `id0`. */
  pieces: Placed[];
  /** Ids of the straights they replace. */
  remove: number[];
}

/**
 * Ways to connect the straight piece `id` to a parallel track beside it with switches of `system`:
 * crossovers both ways, and double slips where the system has them. Each fits where the straights
 * on both tracks can be filled up again exactly, as close to the chosen piece as possible.
 */
export function connections(pieces: Placed[], id: number, system: string, id0: number): Connection[] {
  const p0 = pieces.find((p) => p.id === id);
  if (!p0 || C_TRACK[p0.article].category !== 'straight' || !SYSTEMS[system]) return [];
  const [a, b] = worldConnectors(p0);
  const f: Frame = { x: a.x, y: a.y, h: b.heading };
  const all = pieces.map((p) => onLine(f, p)).filter((x): x is OnLine => !!x && Math.abs(x.y) < 400);
  const here = toLocal(f, (a.x + b.x) / 2, (a.y + b.y) / 2).x;
  // the other tracks beside it: lines at a distance, with the pieces on them
  const ys: number[] = [];
  for (const o of all) if (Math.abs(o.y) > 15 && !ys.some((y) => Math.abs(y - o.y) < 1)) ys.push(o.y);
  const lens = [...new Set(straightItems(system).map((i) => i.v))];
  // a short fill of one straight: the unit may start or end that far from a joint
  const shortFills = [0, ...lens];
  const out: Connection[] = [];
  const seen = new Set<string>();
  for (const Y of ys) {
    const third = ys.find((y) => Math.abs(y + Y) < 1.5);
    for (const both of third != null && Y > 0 ? [false, true] : [false]) {
      for (const u of units(system, Y, both).filter((x) => x.open <= 1)) {
        // the unit's lines are track 0, the track at Y and (with a double slip in the middle) the third one
        const tracks = u.lines.map((_, i) => all.filter((o) => Math.abs(o.y - [0, Y, third ?? -Y][i]) < 1.2).sort((p, q) => p.x0 - q.x0));
        // where to put it: a start or end of the unit at, or a short fill away from, a joint of one of the tracks
        const cands = new Set<number>();
        u.lines.forEach((l, i) => { for (const o of tracks[i]) for (const x of [o.x0, o.x1]) if (Math.abs(x - here) < 1200) for (const c of shortFills) { cands.add(Math.round((x + c - l.x0) * 10) / 10); cands.add(Math.round((x - c - l.x1) * 10) / 10); } });
        type Fill = { y: number; x: number; list: string[] };
        let best: { score: number; plan: { take: OnLine[]; fills: Fill[] }; at: number } | null = null;
        for (const at of cands) {
          const plan = { take: [] as OnLine[], fills: [] as Fill[] };
          let ok = true, count = 0;
          for (let i = 0; i < u.lines.length && ok; i++) {
            const f0 = at + u.lines[i].x0, f1 = at + u.lines[i].x1, line = tracks[i];
            const lo = line.findIndex((o) => o.x1 > f0 + 0.5), hi = line.length - 1 - [...line].reverse().findIndex((o) => o.x0 < f1 - 0.5);
            if (lo < 0 || hi >= line.length || lo > hi || line[lo].x0 > f0 + 0.5 || line[hi].x1 < f1 - 0.5) { ok = false; break; }
            // take out the straights under it, and up to two more on each side if that makes the rest fit
            let pick: { take: OnLine[]; fills: Fill[]; n: number } | null = null;
            for (let el = 0; el <= 2; el++) for (let er = 0; er <= 2; er++) {
              const a0 = lo - el, a1 = hi + er;
              if (a0 < 0 || a1 >= line.length) continue;
              const take = line.slice(a0, a1 + 1);
              if (take.some((o, j) => j && o.x0 - take[j - 1].x1 > 2.5)) continue;
              const y = take.reduce((s, o) => s + o.y, 0) / take.length;
              const left = fillLength(system, f0 - take[0].x0), right = fillLength(system, take[take.length - 1].x1 - f1);
              if (!left || !right) continue;
              const n = left.length + right.length - take.length * 0.5;
              if (!pick || n < pick.n) pick = { take, fills: [{ y, x: take[0].x0, list: left }, { y, x: f1, list: right }], n };
            }
            if (!pick) { ok = false; break; }
            plan.take.push(...pick.take); plan.fills.push(...pick.fills);
            count += pick.fills.reduce((s, x) => s + x.list.length, 0);
          }
          if (!ok) continue;
          const mid = at + (u.lines[0].x0 + u.lines[0].x1) / 2;
          const score = Math.abs(mid - here) + 40 * count;
          if (!best || score < best.score) best = { score, plan, at };
        }
        if (!best) continue;
        // the new pieces, in the frame of the chosen piece, then in the world
        const local: Placed[] = u.pieces.map((p) => ({ ...p, x: p.x + best!.at }));
        for (const fill of best.plan.fills) {
          let cur = { x: fill.x, y: fill.y, heading: 0 };
          for (const art of fill.list) {
            const s = attach(cur, art, 'a', 0);
            local.push(s);
            const e = worldConnectors(s).find((k) => k.conn === 'b')!;
            cur = { x: e.x, y: e.y, heading: 0 };
          }
        }
        const z = best.plan.take.reduce((s, o) => s + zOf(o.p), 0) / best.plan.take.length;
        const lifted = (p: Placed): Placed => (z > 0.05 ? { ...p, z: Object.fromEntries(C_TRACK[p.article].connectors.map((c) => [c.id, z])) } : p);
        const world = local.map((p, i) => lifted({ ...toWorld(f, p), id: id0 + i }));
        const key = world.map((p) => `${p.article}@${p.x.toFixed(0)},${p.y.toFixed(0)}`).sort().join(' ');
        if (seen.has(key)) continue;
        seen.add(key);
        const sw = u.pieces.map((p) => p.article);
        const slip = sw.some((x) => C_TRACK[x].connectors.length === 4 && /slip/i.test(C_TRACK[x].name));
        // which way the other track lies, as seen on the plan
        const nx = -Math.sin(rad(f.h)) * Math.sign(Y), ny = Math.cos(rad(f.h)) * Math.sign(Y);
        const where = u.pieces.length === 3 ? '' : Math.abs(nx) > Math.abs(ny) ? (nx > 0 ? ', to the track on the right' : ', to the track on the left') : (ny > 0 ? ', to the track above' : ', to the track below');
        out.push({
          title: sw.join(' + '),
          note: (u.pieces.length === 3 ? 'Double slip on the middle track, with a turnout to each side'
            : slip ? `Double slip switch and ${sw.filter((x) => !/slip/i.test(C_TRACK[x].name)).length ? 'a turnout' : 'a second double slip'}`
            : 'Crossover: two turnouts') + where + (u.open ? `; ${u.open === 1 ? "one end stays" : `${u.open} ends stay`} open` : ''),
          pieces: world,
          remove: [...new Set(best.plan.take.map((o) => o.p.id))],
        });
      }
    }
  }
  const rank = (c: Connection) => (/stays open/.test(c.note) ? 10 : 0) + (/middle track/.test(c.note) ? 1 : 0);
  return out.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).slice(0, 10).map((x) => x.c);
}

/**
 * When no connection fits: is there a parallel track beside the straight `id` at all, and how long a
 * straight stretch does the shortest crossover of the system take? Null when there is no track beside it.
 */
export function crossoverNeeds(pieces: Placed[], id: number, system: string): number | null {
  const p0 = pieces.find((p) => p.id === id);
  if (!p0 || C_TRACK[p0.article].category !== 'straight' || !SYSTEMS[system]) return null;
  const [a, b] = worldConnectors(p0);
  const f: Frame = { x: a.x, y: a.y, h: b.heading };
  const ys = pieces.map((p) => onLine(f, p)).filter((x): x is OnLine => !!x && Math.abs(x.y) > 15 && Math.abs(x.y) < 400).map((o) => o.y);
  let best: number | null = null;
  for (const Y of ys) for (const u of units(system, Y).filter((x) => x.open === 0)) {
    const len = Math.max(...u.lines.map((l) => l.x1)) - Math.min(...u.lines.map((l) => l.x0));
    if (best == null || len < best) best = len;
  }
  return best;
}
