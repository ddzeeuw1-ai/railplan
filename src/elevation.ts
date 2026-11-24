// Height: gradients and viaducts following Märklin's rules of thumb (Technik-Tipp 412).
import { C_TRACK } from './c-track.ts';
import { exitOf, mates, worldConnectors, worldSamples, type Placed } from './layout.ts';
import { samplePath } from './render.ts';

export const RULES = {
  /** Steepest gradient for ordinary trains. */
  maxGrade: 0.03,
  /** Only for short trains (3 to 5 two-axle wagons). */
  maxGradeShort: 0.05,
  /** A little less on curves; Märklin gives no number, this is a cautious choice. */
  curveFactor: 0.85,
  /** Consecutive pieces may differ by at most 1% in gradient (easing at the start and end). */
  step: 0.01,
  /** Height difference between two tracks for one to pass under the other: steam and diesel. */
  clearance: 75,
  /** The same with overhead wire. */
  clearanceCatenary: 105,
};

export interface Link { id: number; entry: string; exit: string; length: number; curve: boolean }

/** The selected pieces as one continuous run, or null if they do not form one. */
export function chainOf(pieces: Placed[], ids: Set<number>): Link[] | null {
  const chosen = pieces.filter((p) => ids.has(p.id));
  if (!chosen.length) return null;
  const conns = new Map(chosen.map((p) => [p.id, worldConnectors(p)]));
  const next = new Map<number, { to: number; via: string; into: string }[]>();
  for (const p of chosen) {
    const list = [];
    for (const q of chosen) if (q.id !== p.id)
      for (const a of conns.get(p.id)!) for (const b of conns.get(q.id)!) if (mates(a, b)) list.push({ to: q.id, via: a.conn, into: b.conn });
    if (list.length > 2) return null;
    next.set(p.id, list);
  }
  const ends = chosen.filter((p) => next.get(p.id)!.length <= 1);
  if (chosen.length > 1 && ends.length !== 2) return null;
  const out: Link[] = [];
  let cur = ends[0] ?? chosen[0], entry: string | null = null, prev = -1;
  for (let guard = 0; guard <= chosen.length; guard++) {
    const step = next.get(cur.id)!.find((x) => x.to !== prev);
    const piece = C_TRACK[cur.article];
    const exit = step ? step.via : exitOf(cur.article, entry ?? piece.connectors[0].id) ?? piece.connectors[0].id;
    const inn = entry ?? exitOf(cur.article, exit) ?? exit;
    const route = piece.routes.find((r) => (r.from === inn && r.to === exit) || (r.from === exit && r.to === inn)) ?? piece.routes[0];
    out.push({ id: cur.id, entry: inn, exit, length: route.length, curve: piece.category === 'curve' });
    if (!step) break;
    prev = cur.id; entry = step.into;
    cur = chosen.find((p) => p.id === step.to)!;
  }
  return out.length === chosen.length ? out : null;
}

/**
 * Heights at the joints of a gradient that starts and ends level. The gradient changes by
 * at most 1% per piece and stays under the maximum; a little lower on curves.
 */
export function climb(chain: { length: number; curve: boolean }[], target: number, maxGrade = RULES.maxGrade): number[] {
  const n = chain.length, cap = chain.map((c) => maxGrade * (c.curve ? RULES.curveFactor : 1));
  const h = [0];
  let g = 0;
  for (let i = 0; i < n; i++) {
    let pick = Math.max(0, g - RULES.step);
    for (let cand = Math.min(cap[i], g + RULES.step); cand >= Math.max(0, g - RULES.step) - 1e-9; cand -= RULES.step / 4) {
      // how much more is gained while the gradient levels off again?
      let tail = 0, k = 1, rest = cand - RULES.step;
      for (; rest > 1e-9 && i + k < n; k++, rest -= RULES.step) tail += Math.min(rest, cap[i + k]) * chain[i + k].length;
      if (rest > 1e-9) continue; // not enough pieces to end level
      if (h[i] + cand * chain[i].length + tail <= target * 1.08) { pick = cand; break; }
    }
    g = pick;
    h.push(h[i] + g * chain[i].length);
  }
  const top = h[n];
  return top > target ? h.map((x) => (x * target) / top) : h;
}

/**
 * Heights at the joints of a gradient from `from` to `to` over the whole run. The shape is that of
 * `climb` (level start and end); if the run is too short for the recommended gradient, the gradient
 * gets steeper until the height is reached. So it is never cut short; `steepest` says how steep it got.
 */
export function rampProfile(chain: { length: number; curve: boolean }[], from: number, to: number, maxGrade = RULES.maxGrade): number[] {
  const rise = Math.abs(to - from);
  if (rise < 0.01) return [from, ...chain.map(() => from)];
  const up = to > from, seq = up ? chain : [...chain].reverse();
  let h = climb(seq, rise, maxGrade);
  const top = h[h.length - 1];
  if (top >= rise * 0.2) h = h.map((x) => (x * rise) / top);
  else {
    // far too short to ease: evenly over the length
    const total = seq.reduce((s, c) => s + c.length, 0);
    let run = 0;
    h = [0, ...seq.map((c) => ((run += c.length) / total) * rise)];
  }
  h[h.length - 1] = rise;
  return up ? h.map((x) => from + x) : h.map((x) => to + x).reverse();
}

/** Viaduct: from `from` up to `top` and back down to `to`; the top is halfway along the run. */
export function viaductProfile(chain: { length: number; curve: boolean }[], from: number, top: number, to: number, maxGrade = RULES.maxGrade): number[] {
  if (chain.length < 2) return rampProfile(chain, from, to, maxGrade);
  const total = chain.reduce((s, c) => s + c.length, 0);
  let m = 0, run = 0;
  while (m < chain.length && run + chain[m].length / 2 < total / 2) run += chain[m++].length;
  m = Math.max(1, Math.min(chain.length - 1, m));
  return [...rampProfile(chain.slice(0, m), from, top, maxGrade), ...rampProfile(chain.slice(m), top, to, maxGrade).slice(1)];
}

/** Steepest gradient (as a fraction) in a run of joint heights. */
export const steepestOf = (chain: { length: number }[], joints: number[]) =>
  Math.max(0, ...chain.map((c, i) => Math.abs(joints[i + 1] - joints[i]) / c.length));

/** Length an eased gradient of `rise` mm needs with 188.3 mm pieces. */
export function neededLength(rise: number, grade: number): number {
  for (let n = 2; n < 160; n++) {
    const h = climb(Array.from({ length: n }, () => ({ length: 188.3, curve: false })), rise, grade);
    if (h[n] >= rise - 0.5) return n * 188.3;
  }
  return 0;
}

/** Sets the heights of a run of pieces; `base` is the height where the run starts. */
export function applyHeights(pieces: Placed[], chain: Link[], joints: number[], base = 0): Placed[] {
  const at = new Map(chain.map((c, i) => [c.id, i]));
  return pieces.map((p) => {
    const i = at.get(p.id);
    if (i === undefined) return p;
    const a = base + joints[i], b = base + joints[i + 1];
    if (Math.abs(a) < 0.05 && Math.abs(b) < 0.05) { const { z: _z, ...flat } = p; return flat; }
    // connectors off the direction of travel (a turnout's branch) get the height of the exit
    const z: Record<string, number> = {};
    for (const c of C_TRACK[p.article].connectors) z[c.id] = c.id === chain[i].entry ? a : b;
    return { ...p, z };
  });
}

/** Height of the track the run joins at its start (0 if there is none). */
export const baseHeight = (pieces: Placed[], chain: Link[]): number => neighbourHeight(pieces, chain) ?? 0;
/** Like `baseHeight`, but null if no other track joins the start of the run. */
/** The piece joined on before the start of the run (outside it), or null. */
export function neighbourOf(pieces: Placed[], chain: Link[]): Placed | null {
  const first = pieces.find((p) => p.id === chain[0].id)!;
  const entry = worldConnectors(first).find((c) => c.conn === chain[0].entry)!;
  for (const p of pieces) if (!chain.some((c) => c.id === p.id))
    for (const c of worldConnectors(p)) if (mates(entry, c)) return p;
  return null;
}
export function neighbourHeight(pieces: Placed[], chain: Link[]): number | null {
  const first = pieces.find((p) => p.id === chain[0].id)!;
  const entry = worldConnectors(first).find((c) => c.conn === chain[0].entry)!;
  for (const p of pieces) if (!chain.some((c) => c.id === p.id))
    for (const c of worldConnectors(p)) if (mates(entry, c)) return p.z?.[c.conn] ?? 0;
  return null;
}

export interface Pier { x: number; y: number; z: number; heading: number; moved: boolean }
const PIER = { reach: 46, below: 12, step: 12, minZ: 6 };

/**
 * Spots for piers under raised track: in principle at every joint. If lower track is in the way
 * (the pier would stand on it or against it), it slides along the track to the nearest free spot;
 * if there is none within one piece, the pier is dropped and the deck spans the crossing.
 */
/** `keepOut`: places a pier must not stand (on a road or in a river); it moves along the track instead. */
export function pierSpots(pieces: Placed[], keepOut: (x: number, y: number) => boolean = () => false): { piers: Pier[]; dropped: number } {
  const raised = pieces.filter((p) => p.z && Object.values(p.z).some((v) => v >= PIER.minZ));
  if (!raised.length) return { piers: [], dropped: 0 };
  const samples = new Map(pieces.map((p) => [p.id, worldSamples(p)]));
  const lowest = new Map(pieces.map((p) => [p.id, p.z ? Math.min(...C_TRACK[p.article].connectors.map((c) => p.z![c.id] ?? 0)) : 0]));
  const blocked = (x: number, y: number, z: number, own: Set<number>) => keepOut(x, y) || pieces.some((q) =>
    !own.has(q.id) && lowest.get(q.id)! <= z - PIER.below && samples.get(q.id)!.some((s) => Math.hypot(s.x - x, s.y - y) < PIER.reach));
  /** Points along the piece, away from connector `conn`, with their distance from it. */
  const along = (p: Placed, conn: string) => {
    const piece = C_TRACK[p.article];
    const route = piece.routes.find((r) => r.from === conn || r.to === conn);
    if (!route || !route.to) return [];
    const r = (p.rot * Math.PI) / 180, c = Math.cos(r), sn = Math.sin(r);
    let pts = samplePath(route.start, route.segments, PIER.step);
    const z0 = p.z?.[route.from] ?? 0, z1 = p.z?.[route.to] ?? z0, n = pts.length - 1;
    let out = pts.map((q, i) => ({ x: p.x + c * q.x - sn * q.y, y: p.y + sn * q.x + c * q.y, z: z0 + ((z1 - z0) * i) / (n || 1), heading: q.heading + p.rot, d: (route.length * i) / (n || 1) }));
    if (route.to === conn) out = out.reverse().map((q) => ({ ...q, d: route.length - q.d }));
    return out.slice(1, -1);
  };
  const piers: Pier[] = [], seen = new Set<string>();
  let dropped = 0;
  const conns = new Map(raised.map((p) => [p.id, worldConnectors(p)]));
  for (const p of raised) for (const c of conns.get(p.id)!) {
    const z = p.z![c.conn] ?? 0, key = `${Math.round(c.x / 4)},${Math.round(c.y / 4)}`;
    if (z < PIER.minZ || seen.has(key)) continue;
    seen.add(key);
    // the pieces that meet at this joint
    const here: { p: Placed; conn: string }[] = [{ p, conn: c.conn }];
    for (const q of raised) if (q.id !== p.id) for (const d of conns.get(q.id)!) if (mates(c, d)) here.push({ p: q, conn: d.conn });
    // a joint on an embankment or on a run that is a bridge end to end needs no pier
    if (here.every((x) => x.p.bank || x.p.bridge)) continue;
    const own = new Set(here.map((x) => x.p.id));
    if (!blocked(c.x, c.y, z, own)) { piers.push({ x: c.x, y: c.y, z, heading: c.heading, moved: false }); continue; }
    const options = here.flatMap((x) => along(x.p, x.conn)).sort((a, b) => a.d - b.d);
    const free = options.find((o) => o.z >= PIER.minZ && !blocked(o.x, o.y, o.z, own));
    if (free) piers.push({ x: free.x, y: free.y, z: free.z, heading: free.heading, moved: true }); else dropped++;
  }
  return { piers, dropped };
}

export interface GradeStats { highest: number; steepest: number; piers: number; dropped: number }
/** Highest point, steepest gradient (as a fraction) and the number of joints above the table (spots for a pier). */
export function gradeStats(pieces: Placed[]): GradeStats {
  let highest = 0, steepest = 0;
  for (const p of pieces) {
    if (!p.z) continue;
    const piece = C_TRACK[p.article];
    for (const r of piece.routes) if (r.to) steepest = Math.max(steepest, Math.abs((p.z[r.to] ?? 0) - (p.z[r.from] ?? 0)) / r.length);
    for (const c of piece.connectors) highest = Math.max(highest, p.z[c.id] ?? 0);
  }
  const spots = pierSpots(pieces);
  return { highest, steepest, piers: spots.piers.length, dropped: spots.dropped };
}
