// Generator: closed layout proposals from templates, fitting the table and the stock.
import { figureEights } from './figure8.ts';
import { legoProposals } from './lego-gen.ts';
import { genericProposals } from './generic-gen.ts';
import { fromTrix, toTrix } from './role-motifs.ts';
import { SYSTEM, C_TRACK, RENDER } from './c-track.ts';
import { analyse, attach, exitOf, mates, worldConnectors, worldSamples, type Placed } from './layout.ts';
import { bbox, clearOf, signedArea, type Hole, type Pt } from './table.ts';
import { motifById, motifTries, placeMotif, shortLoopNote, type Motif } from './motifs.ts';
import { sceneryProblems, type SceneryItem } from './scenery.ts';
import { movesFor, step, type Move } from './close.ts';

export interface Proposal {
  name: string; note: string; pieces: Placed[]; length: number; counts: Map<string, number>;
  /** Platforms and buildings that come with the layout (stations, industries). */
  scenery?: SceneryItem[];
  /** What the layout offers, worked out by `features`. */
  features?: Features;
  score?: number;
}
export interface Features {
  /** Places where trains can pass or wait: passing loops and station tracks. */
  passing: number; stations: number; sidings: number; doubleTrack: boolean;
  /** How many trains can run at the same time without getting in each other's way. */
  trains: number;
  /** Where the line crosses itself: on the level (a crossing piece) or over a viaduct. */
  crossings?: number; viaduct?: boolean;
  /** Share of the table the layout spreads over, 0–1. */
  spread: number;
}
export type Wish = 'station' | 'sidings' | 'passing' | 'double' | 'long' | 'eight';
/** Stock per article number; null means unlimited. */
export type Stock = Record<string, number> | null;

const CURVE: [string, string, number][] = [
  ['R1', '24130', 360], ['R2', '24230', 437.5], ['R3', '24330', 515], ['R4', '24430', 579.3], ['R5', '24530', 643.6],
];
const STRAIGHTS = Object.values(SYSTEM.pieces).filter((p) => p.category === 'straight').map((p) => ({ a: p.article, len: p.routes[0].length }));

class Builder {
  pieces: Placed[] = [];
  cursor = { x: 0, y: 0, heading: 0 };
  add(article: string, via = 'a', exit?: string): Placed {
    const p = attach(this.cursor, article, via, this.pieces.length + 1);
    this.pieces.push(p);
    const out = worldConnectors(p).find((c) => c.conn === (exit ?? exitOf(article, via)));
    if (out) this.cursor = out;
    return p;
  }
  many(articles: string[]) { articles.forEach((a) => this.add(a)); return this; }
  from(p: Placed, conn: string) { this.cursor = worldConnectors(p).find((c) => c.conn === conn)!; return this; }
  moveTo(x: number, y: number, heading = 0) { this.cursor = { x, y, heading }; return this; }
}

/**
 * Lengths that straight pieces can make, longest first. Per 30 mm step only the combination
 * with the fewest pieces is kept, so there are few candidates.
 */
function straightCombos(stock: Stock, perUse: number, minLen: number, maxLen: number, reserved: Record<string, number> = {}): string[][] {
  let sums = new Map<number, string[]>([[0, []]]);
  for (const { a, len } of STRAIGHTS) {
    const have = stock ? Math.floor(((stock[a] ?? 0) - (reserved[a] ?? 0)) / perUse) : 3;
    const next = new Map(sums);
    for (const [sum, combo] of sums)
      for (let n = 1; n <= Math.min(have, 3) && combo.length + n <= 6 && sum / 10 + n * len <= maxLen; n++) {
        const key = Math.round(sum + n * len * 10);
        if (!next.has(key) || next.get(key)!.length > combo.length + n) next.set(key, [...combo, ...Array(n).fill(a)]);
      }
    sums = next;
  }
  const buckets = new Map<number, [number, string[]]>();
  for (const [key, combo] of sums) {
    if (key < minLen * 10) continue;
    const b = Math.floor(key / 300), cur = buckets.get(b);
    if (!cur || combo.length < cur[1].length || (combo.length === cur[1].length && key > cur[0])) buckets.set(b, [key, combo]);
  }
  return [...buckets.values()].sort((p, q) => q[0] - p[0]).map((v) => v[1]);
}

const count = (pieces: Placed[]) => {
  const m = new Map<string, number>();
  for (const p of pieces) m.set(p.article, (m.get(p.article) ?? 0) + 1);
  return m;
};
const inStock = (pieces: Placed[], stock: Stock) =>
  !stock || [...count(pieces)].every(([a, n]) => (stock[a] ?? 0) >= n);

/** Finds a spot (and orientation: 0° or 90°) where the layout fits on the table, as close to the middle as possible. */
function fitOnTable(pieces: Placed[], table: Pt[], holes: Hole[]): Placed[] | null {
  const tb = bbox(table), margin = RENDER.beddingWidth / 2 + 10;
  for (const rot of [0, 90]) {
    const c = Math.cos((rot * Math.PI) / 180), s = Math.sin((rot * Math.PI) / 180);
    const turned = pieces.map((p) => ({ ...p, x: c * p.x - s * p.y, y: s * p.x + c * p.y, rot: (p.rot + rot) % 360 }));
    const pts = turned.flatMap(worldSamples).filter((_, i) => i % 2 === 0);
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const b = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    if (b.w + 2 * margin > tb.w || b.h + 2 * margin > tb.h) continue;
    const offsets: [number, number][] = [];
    for (let x = tb.x + margin; x <= tb.x + tb.w - margin - b.w + 0.01; x += 50)
      for (let y = tb.y + margin; y <= tb.y + tb.h - margin - b.h + 0.01; y += 50) offsets.push([x - b.x, y - b.y]);
    const mid: [number, number] = [tb.x + tb.w / 2 - (b.x + b.w / 2), tb.y + tb.h / 2 - (b.y + b.h / 2)];
    offsets.push(mid);
    offsets.sort((p, q) => Math.hypot(p[0] - mid[0], p[1] - mid[1]) - Math.hypot(q[0] - mid[0], q[1] - mid[1]));
    for (const [dx, dy] of offsets) {
      const ok = pts.every((p) => clearOf({ x: p.x + dx, y: p.y + dy }, table, holes, margin));
      if (ok) return turned.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
    }
  }
  return null;
}

const oval = (b: Builder, curve: string, side: string[]) =>
  b.many(side).many(Array(6).fill(curve)).many(side).many(Array(6).fill(curve));

/** Oval with a passing loop on the inside: a left turnout, a right turnout and two counter-curves. */
function passingLoop(curve: string, k: string[], s360: string[] = ['24360']): Placed[] {
  const b = new Builder();
  const t1 = b.add('24611', 'a', 'b');
  b.many([...s360, ...k]);
  b.add('24612', 'b', 'a');
  b.many(Array(6).fill(curve)).many(['24188', ...s360, ...k, '24188']).many(Array(6).fill(curve));
  b.from(t1, 'c');
  b.add('24224', 'b');
  b.many(k);
  b.add('24224', 'b');
  return b.pieces;
}

/**
 * Layout for two trains: a double oval (R1 inside, R2 outside), two opposed crossovers to change
 * loops, and a reversing diagonal across the inner loop.
 * `g` lengthens the long sides; `outer` are the six pieces of one outer curve.
 */
export function twoTrain(g: string[] = [], outer: string[] = Array(6).fill('24230')): Placed[] {
  const rest = ['24172', '24077', '24077', '24077', '24077']; // 481.7 mm: makes the sides the same length
  const b = new Builder();
  // inner loop, front: reversing turnout, crossover 1, filler
  const front = b.add('24611', 'a', 'b');
  b.add('24612', 'a', 'b');
  b.many(['24188', ...rest, ...g]).many(Array(6).fill('24130'));
  // inner loop, back: reversing turnout, crossover 2
  b.many(g);
  b.add('24611', 'a', 'b');
  b.add('24188');
  b.add('24611', 'b', 'a');
  b.many(rest).many(Array(6).fill('24130'));
  // reversing diagonal: 48.6° across the inner loop
  b.from(front, 'c');
  b.add('24224', 'a');
  b.many(['24188', '24188', '24188']);
  b.add('24224', 'b');
  // outer loop, 77.5 mm further out
  b.moveTo(0, -(437.5 - 360));
  b.many(['24188', '24188']);
  b.add('24612', 'b', 'a');
  b.many([...rest, ...g]).many(outer).many([...g, '24188']);
  b.add('24611', 'a', 'b');
  b.many(['24188', ...rest]).many(outer);
  return b.pieces;
}

function templates(table: Pt[], stock: Stock, holes: Hole[]): Proposal[] {
  const tb = bbox(table), maxLen = Math.max(tb.w, tb.h);
  const out: Proposal[] = [];
  const has = (a: string, n: number) => !stock || (stock[a] ?? 0) >= n;
  const tryAdd = (name: string, note: string, variants: () => Generator<Placed[]>) => {
    for (const pieces of variants()) {
      if (!inStock(pieces, stock)) continue;
      const placed = fitOnTable(pieces, table, holes);
      if (!placed) continue;
      const a = analyse(placed, table, holes);
      if (a.open.length || a.collisions.size || a.outside.size) continue; // only closed layouts without collisions
      out.push({ name, note, pieces: placed, length: a.length, counts: a.counts });
      return;
    }
  };
  const room = (radius: number) => maxLen - 2 * radius - RENDER.beddingWidth - 20;

  for (const [r, curve, radius] of CURVE) {
    if (!has(curve, 12)) continue;
    tryAdd(`Oval ${r}`, 'Single-track oval, as long as the table allows.', function* () {
      for (const side of straightCombos(stock, 2, 60, room(radius))) yield oval(new Builder(), curve, side).pieces;
    });
  }
  for (const [r, curve, radius] of CURVE.slice(0, 3)) {
    if (!has(curve, 12) || !has('24611', 1) || !has('24612', 1) || !has('24224', 2)) continue;
    tryAdd(`Oval ${r} with passing loop`, 'Two trains can pass each other on the passing loop.', function* () {
      // 360 mm beside the turnouts: one 24360, or 24188 + 24172 (exactly 360 mm together)
      const pair = !has('24360', 2);
      const s360 = pair ? ['24188', '24172'] : ['24360'];
      const reserved: Record<string, number> = pair ? { '24188': 4, '24172': 2 } : { '24360': 2, '24188': 2 };
      for (const k of straightCombos(stock, 3, 150, room(radius) - 736.6, reserved)) yield passingLoop(curve, k, s360);
    });
  }
  for (let i = 0; i + 1 < CURVE.length; i++) {
    const [r1, c1, rad1] = CURVE[i], [r2, c2, rad2] = CURVE[i + 1];
    if (!has(c1, 12) || !has(c2, 12)) continue;
    tryAdd(`Double oval ${r1} + ${r2}`, 'Two separate ovals side by side, for two trains at once.', function* () {
      for (const side of straightCombos(stock, 4, 60, room(rad2))) {
        const b = oval(new Builder(), c1, side);
        oval(b.moveTo(0, -(rad2 - rad1)), c2, side);
        yield b.pieces;
      }
    });
  }
  out.sort((a, b) => b.length - a.length);
  // the two-train layout comes first: as long as the table allows
  const before = out.length;
  for (const [label, outer] of [['', Array(6).fill('24230')], [' (outer curves from 24224 + 24206)', Array(6).fill(['24224', '24206']).flat()]] as [string, string[]][]) {
    if (out.length > before) break;
    tryAdd(`Two-train layout${label}`, 'Two loops for two trains, two crossovers to change loop and a reversing diagonal: 2 trains, 4 circuits, reversing from anticlockwise to clockwise.', function* () {
      for (const g of straightCombos(stock, 4, 0, room(437.5) - 1030)) yield twoTrain(g, outer);
      yield twoTrain([], outer);
    });
  }
  if (out.length > before) out.unshift(out.pop()!);
  return out;
}

// ---- Loops that follow the table shape ----
// A right-angled table shape is shifted inwards and rebuilt from 90° curves and straight
// pieces. The straight lengths are chosen so the loop closes exactly.

function rng(seed: number) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
const CURVE_OF: Record<number, string> = { 360: '24130', 437.5: '24230', 515: '24330' };

type Sum = { len: number; combo: string[] };
const sumCache = new Map<string, Sum[]>();
/** Every length that 0 to 4 straight pieces (from stock) can make. */
export function sumsFor(stock: Stock): Sum[] {
  const avail = STRAIGHTS.filter((x) => !stock || (stock[x.a] ?? 0) > 0);
  const key = avail.map((x) => x.a).join();
  if (!sumCache.has(key)) {
    const out: Sum[] = [{ len: 0, combo: [] }];
    const rec = (from: number, len: number, combo: string[]) => {
      if (combo.length) out.push({ len, combo });
      if (combo.length === 4) return;
      for (let i = from; i < avail.length; i++) rec(i, len + avail[i].len, [...combo, avail[i].a]);
    };
    rec(0, 0, []);
    sumCache.set(key, out);
  }
  return sumCache.get(key)!;
}
/** Candidates around a target length; longer lengths get 360 mm pieces added. */
function near(sums: Sum[], target: number, tol: number): Sum[] {
  // the longest straight available fills long sides (360 mm, or for example 188.3 mm)
  const filler = sums.filter((x) => x.combo.length === 1).reduce((p, q) => (q.len > p.len ? q : p), { len: 0, combo: [] as string[] });
  const longest = sums.reduce((m, x) => Math.max(m, x.len), 0);
  const out: Sum[] = [];
  const nMax = filler.len ? Math.max(0, Math.floor(target / filler.len)) : 0;
  for (let n = filler.len ? Math.max(0, Math.ceil((target - longest + 300) / filler.len)) : 0; n <= nMax; n++)
    for (const x of sums)
      if (Math.abs(x.len + filler.len * n - target) <= tol) out.push({ len: x.len + filler.len * n, combo: [...Array(n).fill(filler.combo[0]), ...x.combo] });
  if (!filler.len && Math.abs(target) <= tol) out.push({ len: 0, combo: [] });
  return out.sort((p, q) => Math.abs(p.len - target) - Math.abs(q.len - target) || p.combo.length - q.combo.length);
}
const exact = (sums: Sum[], target: number): Sum | null =>
  near(sums, target, 0.9).sort((p, q) => p.combo.length - q.combo.length)[0] ?? null;

/** Right-angled polygon, anticlockwise, without doubled or straight-through corners; null if the shape is not right-angled. */
export function rectilinear(poly: Pt[]): Pt[] | null {
  let p = poly.filter((v, i) => { const w = poly[(i + 1) % poly.length]; return Math.hypot(v.x - w.x, v.y - w.y) > 0.5; });
  p = p.filter((v, i) => {
    const a = p[(i + p.length - 1) % p.length], b = p[(i + 1) % p.length];
    return Math.abs((v.x - a.x) * (b.y - v.y) - (v.y - a.y) * (b.x - v.x)) > 1;
  });
  if (p.length < 4) return null;
  for (let i = 0; i < p.length; i++) {
    const b = p[(i + 1) % p.length];
    if (Math.abs(p[i].x - b.x) > 0.5 && Math.abs(p[i].y - b.y) > 0.5) return null;
  }
  return signedArea(p) > 0 ? p : [...p].reverse();
}
const unit = (a: Pt, b: Pt) => ({ x: Math.sign(Math.round(b.x - a.x)), y: Math.sign(Math.round(b.y - a.y)) });
export function inset(poly: Pt[], m: number): Pt[] {
  const n = poly.length;
  return poly.map((v, i) => {
    const d1 = unit(poly[(i + n - 1) % n], v), d2 = unit(v, poly[(i + 1) % n]);
    return { x: v.x + m * (-d1.y - d2.y), y: v.y + m * (d1.x + d2.x) }; // left normal of both sides
  });
}
/** Adds a rectangular notch to side `edge`, at distance p from its start, w wide and h deep. */
function withNotch(poly: Pt[], edge: number, p: number, w: number, h: number): Pt[] {
  const a = poly[edge], d = unit(a, poly[(edge + 1) % poly.length]), nx = -d.y, ny = d.x;
  const pt = (along: number, deep: number) => ({ x: a.x + d.x * along + nx * deep, y: a.y + d.y * along + ny * deep });
  return [...poly.slice(0, edge + 1), pt(p, 0), pt(p, h), pt(p + w, h), pt(p + w, 0), ...poly.slice(edge + 1)];
}

/**
 * Makes sides shorter than two curve radii long enough by moving the bottom of a notch
 * deeper. Returns null if that is not possible.
 */
export function relax(poly: Pt[], r: number): Pt[] | null {
  let p = poly.map((v) => ({ ...v }));
  for (let round = 0; round < 8; round++) {
    const n = p.length;
    const dir = p.map((v, i) => unit(v, p[(i + 1) % n]));
    const convex = p.map((_, i) => { const a = dir[(i + n - 1) % n], b = dir[i]; return a.x * b.y - a.y * b.x > 0; });
    const len = (i: number) => Math.abs(p[(i + 1) % n].x - p[i].x) + Math.abs(p[(i + 1) % n].y - p[i].y);
    const short = p.findIndex((_, i) => len(i) < 2 * r);
    if (short < 0) return p;
    const j = [(short + n - 1) % n, (short + 1) % n].find((e) => !convex[e] && !convex[(e + 1) % n]);
    if (j === undefined) return null;
    const move = 2 * r - len(short) + 1, d = dir[j];
    for (const v of [j, (j + 1) % n]) p[v] = { x: p[v].x - d.y * move, y: p[v].y + d.x * move };
  }
  return null;
}

/**
 * A curve around a re-entrant table corner cuts across that corner. This function moves one of
 * the two sides at such a corner further from the table edge until the curve clears the corner.
 * `poly` is the table shape shifted inwards, with the same corners as `table`.
 */
export function clearReflex(poly: Pt[], table: Pt[], r: number): Pt[] {
  const p = poly.map((v) => ({ ...v })), n = p.length;
  const half = RENDER.beddingWidth / 2;
  const need = (small: number) => half + 4 + r * (1 - Math.cos(Math.asin(Math.max(0, Math.min(1, 1 - (small - half) / r)))));
  const dir = p.map((v, i) => unit(v, p[(i + 1) % n]));
  const convex = p.map((_, i) => { const a = dir[(i + n - 1) % n], b = dir[i]; return a.x * b.y - a.y * b.x > 0; });
  for (let i = 0; i < n; i++) {
    if (convex[i]) continue;
    const prev = (i + n - 1) % n, next = i;
    // distance from each adjacent side to the table edge (along that side's normal)
    const gap = (e: number) => (dir[e].x !== 0 ? Math.abs(p[i].y - table[i].y) : Math.abs(p[i].x - table[i].x));
    if (gap(prev) >= need(gap(next)) || gap(next) >= need(gap(prev))) continue;
    // preferably move the bottom of a notch (both corners re-entrant)
    const bottom = (e: number) => !convex[e] && !convex[(e + 1) % n];
    const moved = (e: number) => {
      const other = e === prev ? next : prev;
      const q = p.map((v) => ({ ...v })), move = need(gap(other)) - gap(e), d = dir[e];
      for (const v of [e, (e + 1) % n]) q[v] = { x: q[v].x - d.y * move, y: q[v].y + d.x * move };
      // the sides on either side of the moved side must stay long enough for two curves
      const len = (k: number) => Math.abs(q[(k + 1) % n].x - q[k].x) + Math.abs(q[(k + 1) % n].y - q[k].y);
      return { q, fits: len((e + n - 1) % n) >= 2 * r && len((e + 1) % n) >= 2 * r };
    };
    const order = bottom(next) && !bottom(prev) ? [next, prev] : [prev, next];
    const tries = order.map(moved);
    const best = tries.find((t) => t.fits) ?? tries[0];
    best.q.forEach((v, k) => (p[k] = v));
  }
  return p;
}

type SeqItem = { article: string; via: string };
interface Realized { seq: SeqItem[]; start: { x: number; y: number; heading: number }; leads: number[] }

/**
 * Rebuilds the polygon from curves (radius rc on convex corners, rr on re-entrant ones) and
 * straight pieces. On the sides in `leadEdges` the straight part starts with two 24188 pieces.
 */
export function realize(poly: Pt[], rc: number, rr: number, sums: Sum[], leadEdges: number[] = []): Realized | null {
  const n = poly.length;
  const dir = poly.map((v, i) => unit(v, poly[(i + 1) % n]));
  const convex = poly.map((_, i) => { const a = dir[(i + n - 1) % n], b = dir[i]; return a.x * b.y - a.y * b.x > 0; });
  const r = convex.map((c) => (c ? rc : rr));
  const fixed = poly.map((_, i) => r[i] + r[(i + 1) % n] + (leadEdges.includes(i) ? 376.6 : 0));
  const target = poly.map((v, i) => { const w = poly[(i + 1) % n]; return Math.abs(w.x - v.x) + Math.abs(w.y - v.y) - fixed[i]; });
  if (target.some((t) => t < -0.5)) return null;
  const chosen: Sum[] = new Array(n);
  for (const axis of ['x', 'y'] as const) {
    let edges = dir.map((d, i) => i).filter((i) => dir[i][axis] !== 0);
    // the longest side closes the loop exactly; the others follow the intended shape as closely as possible
    const free = edges.reduce((p, q) => (target[q] > target[p] ? q : p));
    const at = edges.indexOf(free);
    edges = [...edges.slice(at + 1), ...edges.slice(0, at)];
    const solve = (changed: number, rank: number): boolean => {
      let err = 0; // actual minus intended position along this axis
      const pick: Sum[] = [];
      for (let k = 0; k < edges.length; k++) {
        const i = edges[k], sign = dir[i][axis];
        const c = near(sums, Math.max(0, target[i] - sign * err), 70)[k === changed ? rank : 0];
        if (!c) return false;
        pick.push(c);
        err += sign * (c.len - target[i]);
      }
      const need = target[free] - dir[free][axis] * err;
      const hit = need > -0.9 ? exact(sums, Math.max(0, need)) : null;
      if (!hit) return false;
      edges.forEach((i, k) => (chosen[i] = pick[k]));
      chosen[free] = hit;
      return true;
    };
    let ok = solve(-1, 0);
    for (let k = 0; k < edges.length && !ok; k++) for (let rank = 1; rank <= 10 && !ok; rank++) ok = solve(k, rank);
    if (!ok) return null;
  }
  const seq: SeqItem[] = [], leads: number[] = [];
  for (let i = 0; i < n; i++) {
    if (leadEdges.includes(i)) { leads.push(seq.length); seq.push({ article: '24188', via: 'a' }, { article: '24188', via: 'a' }); }
    for (const a of chosen[i].combo) seq.push({ article: a, via: 'a' });
    const k = (i + 1) % n;
    for (let j = 0; j < 3; j++) seq.push({ article: CURVE_OF[r[k]], via: convex[k] ? 'a' : 'b' });
  }
  const h = (Math.atan2(dir[0].y, dir[0].x) * 180) / Math.PI;
  return { seq, start: { x: poly[0].x + dir[0].x * r[0], y: poly[0].y + dir[0].y * r[0], heading: (h + 360) % 360 }, leads };
}
export function buildSeq(seq: SeqItem[], start: { x: number; y: number; heading: number }, id0: number): Placed[] {
  const out: Placed[] = [];
  let cur = start;
  for (const s of seq) {
    const p = attach(cur, s.article, s.via, id0 + out.length);
    out.push(p);
    cur = worldConnectors(p).find((c) => c.conn === exitOf(s.article, s.via))!;
  }
  return out;
}
const reversedTurnout = (p: Placed, article: string): Placed => {
  const b = worldConnectors(p).find((c) => c.conn === 'b')!;
  return attach({ x: b.x, y: b.y, heading: (b.heading + 180) % 360 }, article, 'a', p.id);
};

/** Replaces 188.3 mm straights with a turnout, a siding and a buffer stop where that fits. */
function addSpurs(loop: Placed[], table: Pt[], holes: Hole[], stock: Stock, rand: () => number, max = 2): { pieces: Placed[]; spurs: number } {
  let pieces = loop, spurs = 0;
  const candidates = loop.filter((p) => p.article === '24188').sort(() => rand() - 0.5);
  for (const target of candidates) {
    if (spurs >= max) break;
    let done = false;
    const ends = worldConnectors(target);
    for (const turnout of rand() < 0.5 ? ['24611', '24612'] : ['24612', '24611']) {
      for (const end of ends) {
        for (const n of [2, 1]) {
          if (done) break;
          const b = new Builder();
          b.pieces = [];
          const t = attach({ x: end.x, y: end.y, heading: (end.heading + 180) % 360 }, turnout, 'a', target.id);
          b.from(t, 'c');
          b.add('24224', turnout === '24611' ? 'b' : 'a');
          b.many(Array(n).fill('24188'));
          b.add('24977');
          const base = 100000 + spurs * 100;
          const all = [...pieces.map((p) => (p.id === target.id ? t : p)), ...b.pieces.map((p, i) => ({ ...p, id: base + i }))];
          if (!inStock(all, stock)) continue;
          const a = analyse(all, table, holes);
          if (a.open.length || a.collisions.size || a.outside.size) continue;
          pieces = all; spurs++; done = true;
        }
      }
    }
  }
  return { pieces, spurs };
}

/**
 * A right-angled outline for any table shape: the table is laid on a grid of `cell` mm, the
 * cells that lie wholly on the table (and clear of holes) are kept, and the outline of the
 * largest group of them is traced. Used for tables with slanted or rounded sides.
 */
export function gridOutline(table: Pt[], holes: Hole[], cell = 50): Pt[] | null {
  const b = bbox(table), cols = Math.floor(b.w / cell), rows = Math.floor(b.h / cell);
  if (cols < 4 || rows < 4) return null;
  const on = (i: number, j: number) => i >= 0 && j >= 0 && i < cols && j < rows && grid[j * cols + i] === 1;
  const grid = new Uint8Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x0 = b.x + i * cell, y0 = b.y + j * cell;
    const corners = [[x0 + 1, y0 + 1], [x0 + cell - 1, y0 + 1], [x0 + 1, y0 + cell - 1], [x0 + cell - 1, y0 + cell - 1], [x0 + cell / 2, y0 + cell / 2]];
    if (corners.every(([x, y]) => clearOf({ x, y }, table, holes, 0.01))) grid[j * cols + i] = 1;
  }
  // keep the largest connected group
  const label = new Int32Array(cols * rows).fill(-1);
  let best = -1, bestSize = 0;
  for (let k = 0; k < cols * rows; k++) {
    if (!grid[k] || label[k] >= 0) continue;
    const stack = [k]; let size = 0; label[k] = k;
    while (stack.length) {
      const c = stack.pop()!; size++;
      const i = c % cols, j = Math.floor(c / cols);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = (j + dj) * cols + i + di; if (on(i + di, j + dj) && label[n] < 0) { label[n] = k; stack.push(n); } }
    }
    if (size > bestSize) { bestSize = size; best = k; }
  }
  if (best < 0) return null;
  for (let k = 0; k < cols * rows; k++) grid[k] = label[k] === best ? 1 : 0;
  // fill pockets inside the group, so the outline is a single ring
  // trace the outline: walk boundary edges with the group on the left (anticlockwise)
  const edges = new Map<string, [number, number]>();
  const key = (x: number, y: number) => `${x},${y}`;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    if (!on(i, j)) continue;
    if (!on(i, j - 1)) edges.set(key(i, j), [i + 1, j]);
    if (!on(i + 1, j)) edges.set(key(i + 1, j), [i + 1, j + 1]);
    if (!on(i, j + 1)) edges.set(key(i + 1, j + 1), [i, j + 1]);
    if (!on(i - 1, j)) edges.set(key(i, j + 1), [i, j]);
  }
  const startKey = [...edges.keys()][0];
  if (!startKey) return null;
  const ring: [number, number][] = [];
  let cur = startKey.split(',').map(Number) as [number, number];
  for (let guard = 0; guard < edges.size + 2; guard++) {
    ring.push(cur);
    const next = edges.get(key(...cur));
    if (!next) return null;
    cur = next;
    if (key(...cur) === startKey) break;
  }
  const pts = ring.map(([i, j]) => ({ x: b.x + i * cell, y: b.y + j * cell }));
  const r = rectilinear(pts);
  return r && trimSteps(r, 760);
}

/**
 * Takes the small steps out of a staircase outline (as along a slanted table side): where a side
 * is shorter than `min` between two sides running the same way, the outer of those two is moved
 * in line with the inner one. The outline only ever shrinks, so it stays on the table.
 */
export function trimSteps(poly: Pt[], min: number): Pt[] {
  let p = poly;
  for (let round = 0; round < 40; round++) {
    const n = p.length;
    const len = (i: number) => Math.hypot(p[(i + 1) % n].x - p[i].x, p[(i + 1) % n].y - p[i].y);
    const i = p.findIndex((_, k) => {
      if (len(k) >= min) return false;
      const a = unit(p[(k + n - 1) % n], p[k]), c = unit(p[(k + 1) % n], p[(k + 2) % n]);
      return a.x === c.x && a.y === c.y; // the sides before and after run the same way: a step
    });
    if (i < 0) return p;
    const A = p[(i + n - 1) % n], B = p[i], C = p[(i + 1) % n], D = p[(i + 2) % n];
    const horizontal = Math.abs(A.y - B.y) < 0.5;
    // two ways to remove the step: bring A-B onto the line of C-D, or C-D onto the line of A-B
    const opt1 = p.map((v, k) => (k === (i + n - 1) % n || k === i ? (horizontal ? { x: v.x, y: C.y } : { x: C.x, y: v.y }) : v));
    const opt2 = p.map((v, k) => (k === (i + 1) % n || k === (i + 2) % n ? (horizontal ? { x: v.x, y: B.y } : { x: B.x, y: v.y }) : v));
    void D;
    const smaller = Math.abs(signedArea(opt1)) < Math.abs(signedArea(opt2)) ? opt1 : opt2;
    const next = rectilinear(smaller);
    if (!next) return p;
    p = next;
  }
  return p;
}

/** What a layout offers: passing places, stations, sidings, double track, and how many trains it suits. */
export function features(pieces: Placed[], table: Pt[], scenery: SceneryItem[] = []): Features {
  const n = (a: string[]) => pieces.filter((p) => a.includes(p.article)).length;
  // any system: turnouts and buffer stops by their kind
  const turnouts = pieces.filter((p) => C_TRACK[p.article].category === 'turnout' && C_TRACK[p.article].routes.length > 1 && p.article !== '24624').length;
  const buffers = pieces.filter((p) => C_TRACK[p.article].category === 'buffer').length;
  // stations: groups of platforms standing close together
  const plats = scenery.filter((q) => q.kind.startsWith('platform')), group = plats.map((_, i) => i);
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i])));
  plats.forEach((a, i) => plats.forEach((b, j) => { if (j > i && Math.hypot(a.x - b.x, a.y - b.y) < 600) group[root(i)] = root(j); }));
  const stations = new Set(plats.map((_, i) => root(i))).size;
  const pts = pieces.flatMap(worldSamples), xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), tb = bbox(table);
  const spread = pts.length ? Math.min(1, ((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys))) / (tb.w * tb.h)) : 0;
  // two turnouts per passing place or crossover; sidings each take one turnout and end in a buffer stop
  const passing = Math.max(0, Math.floor((turnouts - buffers) / 2));
  // double track: most of the track has a parallel track beside it, at the usual 77.5 mm
  const mids = pieces.map((p) => { const q = worldSamples(p), m = q[Math.floor(q.length / 2)]; return { x: m.x, y: m.y, h: ((p.rot % 180) + 180) % 180, len: C_TRACK[p.article].routes[0].length }; });
  const paired = mids.filter((a, i) => mids.some((b, j) => j !== i && Math.abs(((a.h - b.h + 270) % 180) - 90) < 4 && Math.abs(Math.hypot(a.x - b.x, a.y - b.y) - 77.5) < 30));
  const total = mids.reduce((t, m) => t + m.len, 0), pairedLen = paired.reduce((t, m) => t + m.len, 0);
  const doubleTrack = total > 0 && pairedLen / total > 0.6;
  const crossings = n(['24640', '24649']), viaduct = pieces.some((p) => p.z && Object.values(p.z).some((z) => z > 40));
  return { passing, stations, sidings: buffers, doubleTrack, trains: (doubleTrack ? 2 : 1 + passing) + (buffers ? 1 : 0), spread, crossings, viaduct };
}

/** A score for sorting: what the wishes ask for counts most, then length and how well the table is used. */
export function scoreOf(f: Features, length: number, short: number, wishes: Wish[]): number {
  const want = (w: Wish) => (wishes.includes(w) ? 3 : 1);
  return f.stations * 30 * want('station') + f.passing * 18 * want('passing') + Math.min(4, f.sidings) * 10 * want('sidings') + (f.doubleTrack ? 25 * want('double') : 0)
    + (length / 1000) * 6 * want('long') + f.spread * 20 - short * 4 + ((f.crossings ?? 0) || f.viaduct ? (wishes.includes('eight') ? 120 : 15) : 0);
}

/**
 * Sets an inline motif (station, passing loop, siding …) into a straight run of a closed loop:
 * some straight pieces make way for the motif and, where needed, shorter straights fill up.
 * Returns the new pieces and scenery, or null if no run is long enough or the result does not fit.
 */
/**
 * Pieces on the running line: plain track that dead-ends (a siding and the track to its buffer)
 * is peeled off, so motifs go on the line trains run round, never inside a siding.
 */
export function runningLine(pieces: Placed[]): Set<number> {
  const conns = pieces.flatMap(worldConnectors);
  const mateOf = new Map<string, number>();
  for (let i = 0; i < conns.length; i++) for (let j = i + 1; j < conns.length; j++)
    if (mates(conns[i], conns[j])) { mateOf.set(`${conns[i].piece}:${conns[i].conn}`, conns[j].piece); mateOf.set(`${conns[j].piece}:${conns[j].conn}`, conns[i].piece); }
  const live = new Set(pieces.map((p) => p.id));
  const plain = (p: Placed) => C_TRACK[p.article].routes.length === 1;
  for (let changed = true; changed;) {
    changed = false;
    for (const p of pieces) {
      if (!live.has(p.id) || !plain(p)) continue;
      const def = C_TRACK[p.article], ends = [def.routes[0].from, def.routes[0].to];
      if (ends.some((c) => !c || !live.has(mateOf.get(`${p.id}:${c}`) ?? -1))) { live.delete(p.id); changed = true; }
    }
  }
  return live;
}

export function insertMotif(loop: Placed[], m: Motif, table: Pt[], holes: Hole[], stock: Stock, sums: Sum[], rand: () => number, scenery: SceneryItem[] = []):
  { pieces: Placed[]; scenery: SceneryItem[] } | null {
  const line = runningLine(loop);
  // straight track on the level (not up on a gradient or a viaduct)
  const straight = (p: Placed) => C_TRACK[p.article].category === 'straight' && line.has(p.id) && !(p.z && Object.values(p.z).some((z) => Math.abs(z) > 0.05));
  // runs of consecutive straight pieces on the running line (in laying order)
  const runs: [number, number][] = [];
  for (let i = 0; i < loop.length; i++) {
    if (!straight(loop[i])) continue;
    let j = i;
    while (j + 1 < loop.length && straight(loop[j + 1]) && Math.abs(((loop[j + 1].rot - loop[i].rot + 540) % 360) - 180) < 0.5) j++;
    runs.push([i, j]); i = j;
  }
  const len = (p: Placed) => C_TRACK[p.article].routes[0].length;
  const options: { i: number; j: number; fill: Sum }[] = [];
  for (const [a, b] of runs) for (let i = a; i <= b; i++) {
    let total = 0;
    for (let j = i; j <= b; j++) {
      total += len(loop[j]);
      if (total < m.span - 0.9) continue;
      const fill = total - m.span < 0.9 ? { len: 0, combo: [] } : exact(sums, total - m.span);
      if (fill) options.push({ i, j, fill });
      break;
    }
  }
  // in the middle of long runs first, so the motif sits on a straight stretch, not at its end
  // fewest filler pieces first; among equals, a random pick, so each run gives other layouts
  const order = options.map((o) => ({ o, k: rand() })).sort((p, q) => p.o.fill.combo.length - q.o.fill.combo.length || p.k - q.k).map((x) => x.o);
  const maxId = Math.max(0, ...loop.map((p) => p.id));
  for (const { i, j, fill } of order.slice(0, 14)) for (const end of [0, 1]) {
    const first = loop[i], a = worldConnectors(first).find((c) => c.conn === 'a')!;
    // the joint where the run starts; laying order runs from a to b on these straights
    const target = { x: a.x, y: a.y, heading: (a.heading + 180) % 360 };
    const placed = placeMotif(m, end, target, maxId + 1);
    const h = (target.heading * Math.PI) / 180;
    let cur = { x: target.x + Math.cos(h) * m.span, y: target.y + Math.sin(h) * m.span, heading: target.heading };
    const filler: Placed[] = [];
    for (const art of fill.combo) {
      const p = attach(cur, art, 'a', maxId + 1 + placed.pieces.length + filler.length);
      filler.push(p);
      cur = worldConnectors(p).find((c) => c.conn === 'b')!;
    }
    const pieces = [...loop.slice(0, i), ...placed.pieces, ...filler, ...loop.slice(j + 1)];
    if (!inStock(pieces, stock)) continue;
    const an = analyse(pieces, table, holes);
    if (an.open.length || an.collisions.size || an.outside.size) continue;
    // platforms or buildings that would stand on other track or off the table are left out
    let sid = Math.max(0, ...scenery.map((q) => q.id));
    const items = placed.scenery.map((q) => ({ ...q, id: ++sid }));
    if (scenery.length) { const old = sceneryProblems(scenery, pieces, table, holes); if (old.track.size) continue; } // the new track must not run through earlier platforms
    const sp = sceneryProblems(items, pieces, table, holes);
    const kept = items.filter((q) => !sp.track.has(q.id) && !sp.outside.has(q.id));
    if (items.length && !kept.length) continue; // a station without any platform is no station
    return { pieces, scenery: [...scenery, ...kept] };
  }
  return null;
}

export interface GenerateOptions {
  seed?: number;
  /** What the layout should offer most of all; proposals are sorted by it. */
  wishes?: Wish[];
  /** The pieces you own, to count what would have to be bought (when generating without a stock limit). */
  owned?: Record<string, number>;
  /** Track system: 'marklin-c' (default) or 'lego'. */
  system?: string;
  /** The longest train (mm): passing loops and stations get tracks long enough to hold it. */
  trainLength?: number;
}

function shapeLoops(table: Pt[], stock: Stock, holes: Hole[], opts: GenerateOptions): Proposal[] {
  const exactShape = rectilinear(table);
  if (exactShape) return shapeLoopsOn(exactShape, table, stock, holes, opts);
  // a table with slanted or rounded sides: a right-angled outline inside it, coarse first (fewer steps)
  for (const cell of [400, 300, 200, 150]) {
    const base = gridOutline(table, holes, cell);
    const out = base ? shapeLoopsOn(base, table, stock, holes, opts) : [];
    if (out.length) return out;
  }
  return [];
}

function shapeLoopsOn(base: Pt[], table: Pt[], stock: Stock, holes: Hole[], opts: GenerateOptions): Proposal[] {
  const rand = rng(opts.seed ?? 1), sums = sumsFor(stock);
  const has = (a: string, n: number) => !stock || (stock[a] ?? 0) >= n;
  const out: Proposal[] = [];
  const valid = (pieces: Placed[]) => {
    if (!inStock(pieces, stock)) return null;
    const a = analyse(pieces, table, holes);
    return a.open.length || a.collisions.size || a.outside.size ? null : a;
  };
  const push = (name: string, note: string, pieces: Placed[], scenery: SceneryItem[] = []) => {
    const a = valid(pieces);
    if (a) out.push({ name, note, pieces, length: a.length, counts: a.counts, scenery });
    return !!a;
  };
  /** The loop dressed with motifs: a station, a passing loop, sidings, a yard. */
  const dressed = (name: string, note: string, loops: Placed[][]) => {
    const wishes = opts.wishes ?? [];
    const plans: [string, string, string[]][] = [
      ['with station', 'A through station with two platforms, where trains can pass and stop.', ['station-long']],
      ['with two stations', 'Two stations, so trains can run from one to the other.', ['station-2', 'station-2']],
      ['with station and sidings', 'A station for passing and stopping, and sidings to park trains and wagons.', ['station-2', 'siding-right', 'siding-left']],
      ['with passing loops', 'Two passing loops, so two or three trains can run and pass each other.', ['passing-loop', 'passing-loop']],
      ['with yard', 'A ladder of sidings to sort and store wagons, and an industry siding.', ['yard-3', 'industry']],
      ['with station and yard', 'A station, a yard and an industry: room for shunting as well as running.', ['station-2', 'yard-3', 'industry']],
    ];
    // the wishes decide which dressings are tried first
    const rankPlan = (pl: [string, string, string[]]) => -pl[2].reduce((n, id) => n + (id.startsWith('station') && wishes.includes('station') ? 2 : 0) + ((id.startsWith('siding') || id.startsWith('yard') || id === 'industry') && wishes.includes('sidings') ? 2 : 0) + (id === 'passing-loop' && wishes.includes('passing') ? 2 : 0), 0);
    const seenNames = new Set<string>();
    for (const [, , ids] of [...plans].sort((p, q) => rankPlan(p) - rankPlan(q))) {
      // on each of the candidate loops in turn, until one takes all the motifs
      let cur = { pieces: loops[0], scenery: [] as SceneryItem[] }, got: string[] = [], used: Motif[] = [];
      for (const loop of loops) {
        let c = { pieces: loop, scenery: [] as SceneryItem[] };
        const g: string[] = [], u: Motif[] = [];
        for (const id of ids) {
          // stretched to hold the longest train first, then as drawn
          const tries = (id === 'station-long' ? ['station-long', 'station-2'] : [id]).flatMap((t) => motifTries(t, opts.trainLength).map((m) => [t, m] as const));
          for (const [t, m] of tries) {
            const next = insertMotif(c.pieces, m, table, holes, stock, sums, rand, c.scenery);
            if (next) { c = next; g.push(t); u.push(m); break; }
          }
        }
        if (g.length > got.length) { cur = c; got = g; used = u; }
        if (got.length === ids.length) break;
      }
      if (!got.length) continue;
      // the name says what was actually laid
      const has = (k: string) => got.filter((g) => g.startsWith(k)).length;
      const parts = [has('station') > 1 ? `${has('station')} stations` : has('station') ? 'station' : '', has('passing') ? (has('passing') > 1 ? `${has('passing')} passing loops` : 'passing loop') : '',
        has('yard') ? 'yard' : '', has('industry') ? 'industry' : '', has('siding') ? (has('siding') > 1 ? `${has('siding')} sidings` : 'siding') : ''].filter(Boolean);
      const label = `${name} with ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0]}`;
      if (seenNames.has(label)) continue;
      seenNames.add(label);
      const why = [has('station') ? 'A through station with platforms, where trains stop and pass.' : '', has('passing') ? 'Trains can pass each other on the passing loops.' : '',
        has('yard') ? 'A ladder of sidings to sort and store wagons.' : '', has('industry') ? 'An industry siding with a warehouse.' : '', has('siding') ? 'Sidings to park trains.' : ''].filter(Boolean).join(' ');
      push(label, `${note} ${why}${shortLoopNote(used, opts.trainLength)}`, cur.pieces, cur.scenery);
    }
  };
  const shuffled = <T,>(list: T[]) => list.map((v) => [rand(), v] as const).sort((p, q) => p[0] - q[0]).map((x) => x[1]);
  const range = (from: number, to: number, stepBy: number) => Array.from({ length: Math.floor((to - from) / stepBy) + 1 }, (_, i) => from + i * stepBy);
  // first a few random distances from the edge, then try them all (narrow table parts only fit a few)
  const insets = [...shuffled(range(30, 200, 10)).slice(0, 6), ...range(22, 120, 2)];
  const radii = shuffled([360, 437.5]).filter((r) => has(CURVE_OF[r], 12));
  const longest = (poly: Pt[]) => poly.map((v, i) => i).sort((p, q) => {
    const len = (i: number) => Math.hypot(poly[(i + 1) % poly.length].x - poly[i].x, poly[(i + 1) % poly.length].y - poly[i].y);
    return len(q) - len(p);
  });
  /** Shifts the built loop so it sits centred on the intended polygon. */
  const centred = (pieces: Placed[], poly: Pt[]): Placed[] => {
    const pts = pieces.flatMap(worldSamples), pb = bbox(poly);
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const dx = pb.x + pb.w / 2 - (Math.min(...xs) + Math.max(...xs)) / 2, dy = pb.y + pb.h / 2 - (Math.min(...ys) + Math.max(...ys)) / 2;
    return pieces.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
  };
  /** The table shape, shifted inwards and adjusted where needed so a loop of radius r fits along it. */
  const shape = (m: number, r: number) => relax(clearReflex(inset(base, m), base, r), r);
  const single = (poly: Pt[], r: number): Placed[] | null => {
    // where possible the two longest sides start with 2× 24188, so a turnout can go there
    const order = longest(poly);
    for (const leads of [order.slice(0, 2), order.slice(0, 1), []]) {
      const z = realize(poly, r, r, sums, leads);
      if (z) return centred(buildSeq(z.seq, z.start, 1), poly);
    }
    return null;
  };
  const withSpurs = (name: string, note: string, pieces: Placed[]) => {
    const s = addSpurs(pieces, table, holes, stock, rand);
    if (s.spurs) push(`${name} with ${s.spurs === 1 ? 'siding' : `${s.spurs} sidings`}`, `${note} With a stub track and buffer stop to park a train.`, s.pieces);
  };

  // 1. Loop along the table edge
  const edgeLoops: Placed[][] = [];
  const triedInsets = new Set<number>();
  search: for (const m of insets) for (const r of radii) {
    if (triedInsets.has(m)) continue;
    const poly = shape(m, r);
    const pieces = poly && single(poly, r);
    if (pieces && valid(pieces)) { edgeLoops.push(pieces); triedInsets.add(m); if (edgeLoops.length >= 3) break search; }
  }
  const edgeLoop = edgeLoops[0] ?? null;
  if (edgeLoop) {
    dressed('Along the table edge', 'Loop that follows the shape of the table.', edgeLoops);
    withSpurs('Along the table edge', 'Loop that follows the shape of the table.', edgeLoop);
    push('Along the table edge', 'Loop that follows the shape of the table.', edgeLoop);
  }

  // 2. Loop with one or two notches (U shape or meander)
  const notched = (count: 1 | 2): Placed[] | null => {
    for (let attempt = 0; attempt < 24; attempt++) {
      const r = 360, m = insets[attempt % insets.length];
      const relaxed = shape(m, r);
      if (!relaxed) continue;
      let poly = relaxed;
      const order = longest(poly);
      const cut = (p: Pt[], edge: number): Pt[] | null => {
        const a = p[edge], b = p[(edge + 1) % p.length], len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len < 6 * r) return null;
        const w = 2 * r + Math.floor(rand() * 3) * 90, pos = 2 * r + rand() * (len - 4 * r - w);
        if (pos + w + 2 * r > len) return null;
        return withNotch(p, edge, pos, w, 2 * r + Math.floor(rand() * 4) * 60);
      };
      const first = cut(poly, order[0]);
      if (!first) continue;
      poly = first;
      if (count === 2) {
        // second notch on the opposite side (same length, other side)
        const again = longest(poly).find((i) => { const d = unit(poly[i], poly[(i + 1) % poly.length]), d0 = unit(first[order[0]], first[order[0] + 1]); return d.x === -d0.x && d.y === -d0.y; });
        const second = again === undefined ? null : cut(poly, again);
        if (!second) continue;
        poly = second;
      }
      const pieces = single(poly, r);
      if (pieces && valid(pieces)) return pieces;
    }
    return null;
  };
  if (has('24130', 20)) {
    const u = notched(1);
    if (u) {
      dressed('Loop with inlet', 'Loop that runs around an inlet, with a narrow middle.', [u]);
      withSpurs('Loop with inlet', 'Loop that runs around an inlet, with a narrow middle.', u);
      push('Loop with inlet', 'Loop that runs around an inlet, with a narrow middle.', u);
    }
    const s2 = notched(2);
    if (s2) push('Winding loop', 'Loop with two opposite inlets: the track winds across the table.', s2);
  }

  // 3. Double track along the edge, with crossovers where possible
  if (has('24130', 12) && has('24230', 12)) {
    doubled: for (const m of insets) {
      const cleared = clearReflex(inset(base, m), base, 360);
      const poly = relax(cleared, 437.5);
      if (!poly) continue;
      const order = longest(poly);
      for (const leads of [order.slice(0, 2), order.slice(0, 1), []]) {
        if (leads.length && !(has('24611', 2) && (leads.length < 2 || has('24612', 2)))) continue;
        const z = realize(poly, 437.5, 360, sums, leads);
        if (!z) continue;
        const outer = buildSeq(z.seq, z.start, 1);
        const swap: Record<string, string> = { '24130': '24230', '24230': '24130' };
        const h = (z.start.heading * Math.PI) / 180;
        const inner = buildSeq(z.seq.map((s) => ({ ...s, article: swap[s.article] ?? s.article })),
          { ...z.start, x: z.start.x - 77.5 * Math.sin(h), y: z.start.y + 77.5 * Math.cos(h) }, outer.length + 1);
        // z.leads follows the order of the sides; leads[0] is the longest side
        const at = (edge: number) => z.leads[[...leads].sort((p, q) => p - q).indexOf(edge)];
        if (leads.length >= 1) { const i = at(leads[0]); outer[i] = { ...outer[i], article: '24611' }; inner[i + 1] = reversedTurnout(inner[i + 1], '24611'); }
        if (leads.length >= 2) { const i = at(leads[1]); inner[i] = { ...inner[i], article: '24612' }; outer[i + 1] = reversedTurnout(outer[i + 1], '24612'); }
        const name = leads.length ? 'Double track along the table edge with crossovers' : 'Double track along the table edge';
        const note = leads.length === 2 ? 'Two tracks side by side; the crossovers let a train change track and back.'
          : leads.length === 1 ? 'Two tracks side by side, with a crossover from the outer to the inner track.' : 'Two separate tracks side by side that follow the table shape.';
        if (push(name, note, [...outer, ...inner])) break doubled;
      }
    }
  }
  return out;
}

/** Layout proposals: first loops that follow the table shape, then the templates (best of each kind). */
/** Figure eights (on the level or over a viaduct), plain and with a station or a passing loop. */
function eights(table: Pt[], stock: Stock, holes: Hole[], opts: GenerateOptions): Proposal[] {
  const out: Proposal[] = [], sums = sumsFor(stock), rand = rng(opts.seed ?? 1);
  for (const e of figureEights(table, holes, stock)) {
    const a = analyse(e.pieces, table, holes);
    out.push({ name: e.name, note: e.note, pieces: e.pieces, length: a.length, counts: a.counts });
    for (const [id, label, note] of [['station-2', 'with station', 'A station on the straight, where trains stop and pass.'], ['passing-loop', 'with passing loop', 'A passing loop, so a second train can wait while the first goes by.']] as const) {
      let got: ReturnType<typeof insertMotif> = null, used: Motif | null = null;
      for (const m of motifTries(id, opts.trainLength)) if ((got = insertMotif(e.pieces, m, table, holes, stock, sums, rand))) { used = m; break; }
      if (!got) continue;
      const b = analyse(got.pieces, table, holes);
      out.push({ name: `${e.name} ${label}`.replace(/ (R\d) (with .*)$/, ' $2 ($1)'), note: `${e.note} ${note}${shortLoopNote(used ? [used] : [], opts.trainLength)}`, pieces: got.pieces, length: b.length, counts: b.counts, scenery: got.scenery });
    }
  }
  return out;
}

export function generate(table: Pt[], stock: Stock, holes: Hole[] = [], opts: GenerateOptions = {}): Proposal[] {
  if (opts.system === 'lego') return scored(legoProposals(table, holes, opts.trainLength), table, opts, stock);
  // Trix C is Märklin C renumbered: Märklin's proposals, with Trix article numbers
  if (opts.system === 'trix-c') {
    const back = (s: Record<string, number> | null | undefined) => (s ? Object.fromEntries(Object.entries(s).map(([a, n]) => [fromTrix(a), n])) : s);
    const props = generate(table, back(stock) as Stock, holes, { ...opts, system: 'marklin-c', owned: back(opts.owned) ?? undefined });
    return props.map((p) => ({ ...p, pieces: p.pieces.map((q) => ({ ...q, article: toTrix(q.article) })), counts: new Map([...p.counts].map(([a, n]) => [toTrix(a), n])) }));
  }
  if (opts.system && opts.system !== 'marklin-c') return scored(genericProposals(opts.system, table, holes, opts.trainLength), table, opts, stock);
  const seen = new Set<string>();
  const perKind = templates(table, stock, holes).filter((p) => {
    const kind = p.name.replace(/R\d( \+ R\d)?/, '');
    return seen.has(kind) ? false : (seen.add(kind), true);
  });
  const two = perKind.filter((p) => p.name.startsWith('Two-train layout'));
  const all = [...two, ...shapeLoops(table, stock, holes, opts), ...eights(table, stock, holes, opts), ...perKind.filter((p) => !two.includes(p))];
  return scored(all, table, opts, stock);
}
/** Features and score of each proposal; one of each name (the best), best first. */
function scored(all: Proposal[], table: Pt[], opts: GenerateOptions, stock: Stock): Proposal[] {
  const owned = opts.owned ?? stock;
  for (const p of all) {
    p.features = features(p.pieces, table, p.scenery);
    const short = owned ? [...p.counts].reduce((n, [a, c]) => n + Math.max(0, c - (owned[a] ?? 0)), 0) : 0;
    p.score = scoreOf(p.features, p.length, short, opts.wishes ?? []);
  }
  const best = new Map<string, Proposal>();
  for (const p of all) if (!best.has(p.name) || (best.get(p.name)!.score ?? 0) < (p.score ?? 0)) best.set(p.name, p);
  return [...best.values()].sort((p, q) => (q.score ?? 0) - (p.score ?? 0));
}
