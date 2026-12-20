// Blocks: the track divided into sections that only one train at a time may use, as on a real
// railway. Turnouts, crossings and slips are sections of their own ("points"); the plain track
// between them is cut at signals and, if asked, into blocks of about a train length
// (automatic block signalling). Each section knows whether it is a stop (beside a platform, or a
// siding that ends at a buffer) and whether it is long enough for a train to wait in.
import { C_TRACK } from './c-track.ts';
import { type Placed } from './layout.ts';
import { kindOf, PLATFORM_EDGE, type SceneryItem } from './scenery.ts';
import { type Head, type Network, poseAt, type Train } from './sim.ts';

export interface Section {
  id: number;
  /** track pieces in this section, in running order for plain track */
  pieces: number[];
  /** a turnout, crossing or slip: one train at a time, never a place to wait */
  points: boolean;
  /** length along the track (for points: the longest route through) */
  length: number;
  /** a place where trains stop for a while: beside a platform, or a siding that ends at a buffer */
  stop: 'station' | 'siding' | null;
  name: string;
}
export interface Blocks {
  sections: Section[];
  /** piece id -> section id */
  of: Map<number, number>;
}
export interface BlockOptions {
  /** joints with a signal, as "piece:conn" (the block ends there) */
  signals?: { piece: number; conn: string }[];
  /** cut plain track into blocks of at least this length (mm); 0 = only at points and signals */
  split?: number;
  scenery?: SceneryItem[];
}

const isPoints = (p: Placed) => C_TRACK[p.article].routes.length > 1;
const routeLen = (p: Placed) => Math.max(...C_TRACK[p.article].routes.map((r) => r.length));

/** Divides the track into sections. */
export function buildBlocks(pieces: Placed[], net: Network, opts: BlockOptions = {}): Blocks {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const cut = new Set<string>();
  for (const sg of opts.signals ?? []) {
    cut.add(`${sg.piece}:${sg.conn}`);
    const m = net.mate.get(`${sg.piece}:${sg.conn}`);
    if (m) cut.add(m);
  }
  // neighbours of a plain piece over joints that are not cut
  const conns = (p: Placed) => [...new Set(C_TRACK[p.article].routes.flatMap((r) => [r.from, r.to]).filter(Boolean) as string[])];
  const next = (p: Placed) => conns(p).flatMap((c) => {
    const key = `${p.id}:${c}`, m = net.mate.get(key);
    if (!m || cut.has(key)) return [];
    const q = byId.get(Number(m.split(':')[0]));
    return q && !isPoints(q) ? [{ q, via: c }] : [];
  });

  const sections: Section[] = [];
  const of = new Map<number, number>();
  const add = (ids: number[], points: boolean) => {
    const id = sections.length;
    sections.push({ id, pieces: ids, points, length: ids.reduce((s, i) => s + routeLen(byId.get(i)!), 0), stop: null, name: '' });
    for (const i of ids) of.set(i, id);
  };
  for (const p of pieces) {
    if (of.has(p.id)) continue;
    if (isPoints(p)) { add([p.id], true); continue; }
    // walk to one end of the run of plain track, then along it
    let start = p, prev: Placed | null = null;
    for (let guard = 0; guard < pieces.length; guard++) {
      const n = next(start).filter((x) => x.q !== prev);
      if (!n.length) break;
      prev = start; start = n[0].q;
      if (start === p) break; // a closed ring
    }
    const run: number[] = [];
    let cur: Placed | null = start; prev = null;
    while (cur && !run.includes(cur.id)) {
      run.push(cur.id);
      const n: { q: Placed }[] = next(cur).filter((x) => x.q !== prev && !run.includes(x.q.id));
      prev = cur; cur = n[0]?.q ?? null;
    }
    // automatic blocks: cut long runs into parts of at least `split` mm
    const split = opts.split ?? 0, total = run.reduce((s, i) => s + routeLen(byId.get(i)!), 0);
    if (split > 0 && total >= 2 * split) {
      const parts = Math.floor(total / split), want = total / parts;
      let part: number[] = [], len = 0, made = 0;
      for (const i of run) {
        part.push(i); len += routeLen(byId.get(i)!);
        if (len >= want && made < parts - 1) { add(part, false); part = []; len = 0; made++; }
      }
      if (part.length) add(part, false);
    } else add(run, false);
  }

  // stops: beside a platform, or a run of track that ends without a way on
  const platforms = (opts.scenery ?? []).filter((s) => kindOf(s.kind)?.group === 'platform');
  // A track serves a platform when it runs along one of the platform's long edges, at the distance
  // a snapped platform keeps (either face, for an island platform), and parallel to it. A
  // neighbouring track one spacing further on, or a curve coming in near the platform's end, does not.
  const besidePlatform = (p: Placed) => {
    const r = net.routes.find((x) => x.piece === p.id);
    if (!r) return false;
    const steps = Math.max(2, Math.ceil(r.length / 10));
    const poses = Array.from({ length: steps + 1 }, (_, i) => poseAt(r, (r.length * i) / steps));
    return platforms.some((s) => {
      const k = kindOf(s.kind)!, a = (s.rot * Math.PI) / 180, half = (s.w ?? k.w) / 2, off = PLATFORM_EDGE + k.d / 2;
      let run = 0;
      for (let i = 0; i < poses.length; i++) {
        const m = poses[i], dx = m.x - s.x, dy = m.y - s.y;
        const along = dx * Math.cos(a) + dy * Math.sin(a), side = -dx * Math.sin(a) + dy * Math.cos(a);
        const turn = Math.abs(((((m.heading - s.rot) % 180) + 270) % 180) - 90);
        if (Math.abs(along) <= half && Math.abs(Math.abs(side) - off) < 15 && turn < 10) { if (i > 0) run += r.length / steps; }
      }
      // most of the platform, or most of the piece if it is shorter than the platform
      return run >= Math.min(half, r.length / 2);
    });
  };
  const deadEnd = (p: Placed) => C_TRACK[p.article].routes.some((r) => !r.to) || conns(p).some((c) => !net.mate.has(`${p.id}:${c}`));
  let st = 0, sd = 0, bl = 0, pt = 0;
  for (const s of sections) {
    const ps = s.pieces.map((i) => byId.get(i)!);
    if (s.points) { s.name = `Points ${++pt}`; continue; }
    s.stop = ps.some(besidePlatform) ? 'station' : ps.some(deadEnd) ? 'siding' : null;
    s.name = s.stop === 'station' ? `Platform track ${++st}` : s.stop === 'siding' ? `Siding ${++sd}` : `Block ${++bl}`;
  }
  return { sections, of };
}

/** Lengths of the stretches of plain track between points (each made of one or more blocks). */
export function plainRuns(net: Network, blocks: Blocks): number[] {
  const parent = blocks.sections.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (const [a, b] of net.mate) {
    const sa = blocks.of.get(Number(a.split(':')[0])), sb = blocks.of.get(Number(b.split(':')[0]));
    if (sa == null || sb == null || blocks.sections[sa].points || blocks.sections[sb].points) continue;
    parent[find(sa)] = find(sb);
  }
  const len = new Map<number, number>();
  for (const s of blocks.sections) if (!s.points) len.set(find(s.id), (len.get(find(s.id)) ?? 0) + s.length);
  return [...len.values()];
}

/** Sections under a train, from its head to its tail. */
export function underTrain(net: Network, blocks: Blocks, train: Train): Set<number> {
  const out = new Set<number>(), t = train.trail, end = t[t.length - 1].cum - train.length - 4;
  for (let i = t.length - 1; i >= 0; i--) {
    const s = blocks.of.get(net.routes[t[i].head.route].piece);
    if (s != null) out.add(s);
    if (t[i].cum < end) break;
  }
  return out;
}

export interface Step { route: number; forward: boolean }
export interface Path {
  /** routes to run over, starting with the one the head is on */
  steps: Step[];
  /** turnout settings needed (piece -> index), for facing points on the way */
  sets: Record<number, number>;
  /** sections along the path, in order */
  sections: number[];
  /** the section where the path ends */
  target: number;
  /** distance from the head to the end of the path (mm) */
  length: number;
  /** the path ends against a buffer or the end of the track */
  deadEnd: boolean;
}

/**
 * Shortest way from the head, without reversing, to the nearest section that `goal` accepts,
 * over sections that `ok` allows; the path runs on to the far end of that section.
 * `goal` also gets the length of plain track (no points) on the way just before the section, so a
 * long train can wait over several short blocks; `startRun` is the plain track the train already
 * stands on behind its head. `penalty` (optional) adds a cost per facing turnout choice, to vary
 * the routes trains take.
 */
export function findPath(net: Network, blocks: Blocks, head: Head, ok: (s: number) => boolean, goal: (s: number, plainBefore: number) => boolean, penalty?: (piece: number, choice: number) => number, startRun = 0): Path | null {
  const key = (r: number, f: boolean) => `${r}:${f ? 1 : 0}`;
  const r0 = net.routes[head.route];
  const startSec = blocks.of.get(r0.piece)!;
  const dist = new Map<string, number>(), prev = new Map<string, { from: string; set?: [number, number] }>();
  const run = new Map<string, number>();
  const isPoints = (sec: number) => blocks.sections[sec].points;
  const room0 = head.forward ? r0.length - head.s : head.s;
  const k0 = key(head.route, head.forward);
  dist.set(k0, room0);
  run.set(k0, isPoints(startSec) ? 0 : startRun);
  const open: [number, number, boolean][] = [[room0, head.route, head.forward]];
  let found: string | null = null;
  const done = new Set<string>();
  while (open.length) {
    open.sort((a, b) => a[0] - b[0]);
    const [d, ri, fwd] = open.shift()!;
    const k = key(ri, fwd);
    if (done.has(k)) continue;
    done.add(k);
    const r = net.routes[ri], sec = blocks.of.get(r.piece)!;
    if (k !== k0 && sec !== startSec && goal(sec, run.get(k) ?? 0)) { found = k; break; }
    const exit = fwd ? r.to : r.from;
    const m = exit ? net.mate.get(`${r.piece}:${exit}`) : undefined;
    if (!m) continue;
    const cands = net.byConn.get(m)!, [mp, mc] = m.split(':');
    cands.forEach((ci, i) => {
      const nr = net.routes[ci], nf = nr.from === mc, ns = blocks.of.get(nr.piece)!;
      if (ns !== sec && !ok(ns)) return;
      const nk = key(ci, nf), nd = d + nr.length + (cands.length > 1 && penalty ? penalty(Number(mp), i) : 0);
      if (nd < (dist.get(nk) ?? Infinity)) {
        dist.set(nk, nd);
        prev.set(nk, { from: k, set: cands.length > 1 ? [Number(mp), i] : undefined });
        // plain track since the last points, up to the start of the next route
        run.set(nk, isPoints(ns) || isPoints(sec) ? 0 : (run.get(k) ?? 0) + (k === k0 ? room0 : r.length));
        open.push([nd, ci, nf]);
      }
    });
  }
  if (!found) return null;
  // back from the goal to the head
  const chain: string[] = [];
  const sets: Record<number, number> = {};
  for (let k: string | undefined = found; k; k = prev.get(k)?.from) {
    chain.unshift(k);
    const s = prev.get(k)?.set;
    if (s) sets[s[0]] = s[1];
    if (k === k0) break;
  }
  const steps: Step[] = chain.map((k) => { const [r, f] = k.split(':'); return { route: Number(r), forward: f === '1' }; });
  // run on to the far end of the target section
  const target = blocks.of.get(net.routes[steps[steps.length - 1].route].piece)!;
  let deadEnd = false;
  for (let guard = 0; guard < 500; guard++) {
    const last = steps[steps.length - 1], r = net.routes[last.route];
    const exit = last.forward ? r.to : r.from;
    const m = exit ? net.mate.get(`${r.piece}:${exit}`) : undefined;
    if (!m) { deadEnd = true; break; }
    const cands = net.byConn.get(m)!, [, mc] = m.split(':');
    const nr = net.routes[cands[0]];
    if (blocks.of.get(nr.piece) !== target || steps.some((s) => s.route === cands[0])) break;
    steps.push({ route: cands[0], forward: nr.from === mc });
  }
  const sections: number[] = [];
  for (const s of steps) { const b = blocks.of.get(net.routes[s.route].piece)!; if (sections[sections.length - 1] !== b) sections.push(b); }
  const length = room0 + steps.slice(1).reduce((s, x) => s + net.routes[x.route].length, 0);
  return { steps, sets, sections, target, length, deadEnd };
}

/** Distance from the head to the end of the path, or null if the head has left the path. */
export function remainingOn(net: Network, path: Path, head: Head, from = 0): { left: number; index: number } | null {
  for (let i = from; i < path.steps.length; i++) {
    const s = path.steps[i];
    if (s.route !== head.route || s.forward !== head.forward) continue;
    const r = net.routes[s.route];
    let left = s.forward ? r.length - head.s : head.s;
    for (let j = i + 1; j < path.steps.length; j++) left += net.routes[path.steps[j].route].length;
    return { left, index: i };
  }
  return null;
}
