// Generator: sluitende baanvoorstellen uit sjablonen, passend op de tafel en binnen de voorraad.
import { C_TRACK, RENDER } from './c-track.ts';
import { analyse, attach, exitOf, worldConnectors, worldSamples, type Placed } from './layout.ts';
import { bbox, clearOf, signedArea, type Hole, type Pt } from './table.ts';
import { movesFor, step, type Move } from './close.ts';

export interface Proposal { name: string; note: string; pieces: Placed[]; length: number; counts: Map<string, number> }
/** Voorraad per artikelnummer; null betekent onbeperkt. */
export type Stock = Record<string, number> | null;

const CURVE: [string, string, number][] = [
  ['R1', '24130', 360], ['R2', '24230', 437.5], ['R3', '24330', 515], ['R4', '24430', 579.3], ['R5', '24530', 643.6],
];
const STRAIGHTS = Object.values(C_TRACK).filter((p) => p.category === 'recht').map((p) => ({ a: p.article, len: p.routes[0].length }));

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
 * Haalbare lengtes uit rechte stukken, van lang naar kort. Per stap van 30 mm blijft
 * alleen de combinatie met de minste stukken over, zodat er weinig kandidaten zijn.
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

/** Zoekt een plek (en stand: 0° of 90°) waar de baan binnen de tafel past, zo dicht mogelijk bij het midden. */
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

/** Ovaal met inhaalspoor aan de binnenzijde: wissel links, wissel rechts en twee tegenbogen. */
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
 * Baan voor twee treinen: een dubbele ovaal (R1 binnen, R2 buiten), twee tegengestelde
 * wisselverbindingen om van lus te wisselen, en een keerdiagonaal door de binnenlus.
 * `g` verlengt de lange zijden; `outer` zijn de zes stukken van één buitenbocht.
 */
export function twoTrain(g: string[] = [], outer: string[] = Array(6).fill('24230')): Placed[] {
  const rest = ['24172', '24077', '24077', '24077', '24077']; // 481,7 mm: maakt de zijden even lang
  const b = new Builder();
  // binnenlus, voorzijde: keerwissel, wisselverbinding 1, opvulling
  const front = b.add('24611', 'a', 'b');
  b.add('24612', 'a', 'b');
  b.many(['24188', ...rest, ...g]).many(Array(6).fill('24130'));
  // binnenlus, achterzijde: keerwissel, wisselverbinding 2
  b.many(g);
  b.add('24611', 'a', 'b');
  b.add('24188');
  b.add('24611', 'b', 'a');
  b.many(rest).many(Array(6).fill('24130'));
  // keerdiagonaal: 48,6° schuin door de binnenlus
  b.from(front, 'c');
  b.add('24224', 'a');
  b.many(['24188', '24188', '24188']);
  b.add('24224', 'b');
  // buitenlus, 77,5 mm naar buiten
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
      if (a.open.length || a.collisions.size || a.outside.size) continue; // alleen sluitende, botsingsvrije banen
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
      // 360 mm naast de wissels: één stuk 24360, of 24188 + 24172 (samen precies 360 mm)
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
  // de tweetreinenbaan staat vooraan: zo lang als de tafel toelaat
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

// ---- Lussen die de tafelvorm volgen ----
// Een haakse tafelvorm wordt naar binnen verschoven en met bochten van 90° en rechte
// stukken nagebouwd. De rechte lengtes worden zo gekozen dat de lus precies sluit.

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
/** Alle lengtes die met 0 t/m 4 rechte stukken (uit de voorraad) te maken zijn. */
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
/** Kandidaten rond een doellengte; langere lengtes krijgen er stukken van 360 mm bij. */
function near(sums: Sum[], target: number, tol: number): Sum[] {
  // het langste rechte stuk dat er is vult lange zijden op (360 mm, of bijvoorbeeld 188,3 mm)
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

/** Haakse veelhoek, linksom, zonder dubbele of doorlopende hoekpunten; null als de vorm niet haaks is. */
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
    return { x: v.x + m * (-d1.y - d2.y), y: v.y + m * (d1.x + d2.x) }; // linker normaal van beide zijden
  });
}
/** Voegt een rechthoekige inham toe aan zijde `edge`, op afstand p vanaf het begin, breed w en diep h. */
function withNotch(poly: Pt[], edge: number, p: number, w: number, h: number): Pt[] {
  const a = poly[edge], d = unit(a, poly[(edge + 1) % poly.length]), nx = -d.y, ny = d.x;
  const pt = (along: number, deep: number) => ({ x: a.x + d.x * along + nx * deep, y: a.y + d.y * along + ny * deep });
  return [...poly.slice(0, edge + 1), pt(p, 0), pt(p, h), pt(p + w, h), pt(p + w, 0), ...poly.slice(edge + 1)];
}

/**
 * Maakt zijden die korter zijn dan twee bochtstralen lang genoeg door de bodem van een
 * inham dieper te leggen. Geeft null als dat niet kan.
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
 * Een bocht om een inspringende tafelhoek snijdt die hoek af. Deze functie legt een van de
 * twee zijden bij zo'n hoek verder van de tafelrand, tot de bocht vrij blijft van de hoek.
 * `poly` is de naar binnen verschoven tafelvorm, met dezelfde hoekpunten als `table`.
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
    // afstand van elke aangrenzende zijde tot de tafelrand (langs de normaal van die zijde)
    const gap = (e: number) => (dir[e].x !== 0 ? Math.abs(p[i].y - table[i].y) : Math.abs(p[i].x - table[i].x));
    if (gap(prev) >= need(gap(next)) || gap(next) >= need(gap(prev))) continue;
    // bij voorkeur de bodem van een inham (beide hoeken inspringend) verleggen
    const bottom = (e: number) => !convex[e] && !convex[(e + 1) % n];
    const moved = (e: number) => {
      const other = e === prev ? next : prev;
      const q = p.map((v) => ({ ...v })), move = need(gap(other)) - gap(e), d = dir[e];
      for (const v of [e, (e + 1) % n]) q[v] = { x: q[v].x - d.y * move, y: q[v].y + d.x * move };
      // de zijden aan weerskanten van de verlegde zijde moeten lang genoeg blijven voor twee bochten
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
 * Bouwt de veelhoek na met bochten (straal rc op uitspringende, rr op inspringende hoeken)
 * en rechte stukken. Op de zijden in `leadEdges` begint het rechte deel met twee stukken 24188.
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
    // de langste zijde sluit de lus precies; de andere volgen de bedoelde vorm zo dicht mogelijk
    const free = edges.reduce((p, q) => (target[q] > target[p] ? q : p));
    const at = edges.indexOf(free);
    edges = [...edges.slice(at + 1), ...edges.slice(0, at)];
    const solve = (changed: number, rank: number): boolean => {
      let err = 0; // werkelijke min bedoelde positie langs deze as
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

/** Vervangt rechte stukken van 188,3 mm door een wissel met een kopspoor en stootblok, waar dat past. */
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

export interface GenerateOptions { seed?: number }

function shapeLoops(table: Pt[], stock: Stock, holes: Hole[], opts: GenerateOptions): Proposal[] {
  const base = rectilinear(table);
  if (!base) return [];
  const rand = rng(opts.seed ?? 1), sums = sumsFor(stock);
  const has = (a: string, n: number) => !stock || (stock[a] ?? 0) >= n;
  const out: Proposal[] = [];
  const valid = (pieces: Placed[]) => {
    if (!inStock(pieces, stock)) return null;
    const a = analyse(pieces, table, holes);
    return a.open.length || a.collisions.size || a.outside.size ? null : a;
  };
  const push = (name: string, note: string, pieces: Placed[]) => {
    const a = valid(pieces);
    if (a) out.push({ name, note, pieces, length: a.length, counts: a.counts });
    return !!a;
  };
  const shuffled = <T,>(list: T[]) => list.map((v) => [rand(), v] as const).sort((p, q) => p[0] - q[0]).map((x) => x[1]);
  const range = (from: number, to: number, stepBy: number) => Array.from({ length: Math.floor((to - from) / stepBy) + 1 }, (_, i) => from + i * stepBy);
  // eerst een paar willekeurige afstanden tot de rand, daarna alles aflopen (smalle tafeldelen passen maar bij enkele)
  const insets = [...shuffled(range(30, 200, 10)).slice(0, 6), ...range(22, 120, 2)];
  const radii = shuffled([360, 437.5]).filter((r) => has(CURVE_OF[r], 12));
  const longest = (poly: Pt[]) => poly.map((v, i) => i).sort((p, q) => {
    const len = (i: number) => Math.hypot(poly[(i + 1) % poly.length].x - poly[i].x, poly[(i + 1) % poly.length].y - poly[i].y);
    return len(q) - len(p);
  });
  /** Schuift de gebouwde lus zo dat hij midden op de bedoelde veelhoek ligt. */
  const centred = (pieces: Placed[], poly: Pt[]): Placed[] => {
    const pts = pieces.flatMap(worldSamples), pb = bbox(poly);
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const dx = pb.x + pb.w / 2 - (Math.min(...xs) + Math.max(...xs)) / 2, dy = pb.y + pb.h / 2 - (Math.min(...ys) + Math.max(...ys)) / 2;
    return pieces.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
  };
  /** De tafelvorm, naar binnen verschoven en waar nodig aangepast zodat er een lus met straal r langs past. */
  const shape = (m: number, r: number) => relax(clearReflex(inset(base, m), base, r), r);
  const single = (poly: Pt[], r: number): Placed[] | null => {
    // waar het kan beginnen de twee langste zijden met 2x 24188, zodat daar een wissel kan komen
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

  // 1. Lus langs de tafelrand
  let edgeLoop: Placed[] | null = null;
  search: for (const m of insets) for (const r of radii) {
    const poly = shape(m, r);
    const pieces = poly && single(poly, r);
    if (pieces && valid(pieces)) { edgeLoop = pieces; break search; }
  }
  if (edgeLoop) {
    withSpurs('Along the table edge', 'Loop that follows the shape of the table.', edgeLoop);
    push('Along the table edge', 'Loop that follows the shape of the table.', edgeLoop);
  }

  // 2. Lus met een of twee inhammen (U-vorm of slinger)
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
        // tweede inham op de zijde ertegenover (zelfde lengte, andere kant)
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
      withSpurs('Loop with inlet', 'Loop that runs around an inlet, with a narrow middle.', u);
      push('Loop with inlet', 'Loop that runs around an inlet, with a narrow middle.', u);
    }
    const s2 = notched(2);
    if (s2) push('Winding loop', 'Loop with two opposite inlets: the track winds across the table.', s2);
  }

  // 3. Dubbelspoor langs de rand, zo mogelijk met overloopwissels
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
        // z.leads volgt de volgorde van de zijden; leads[0] is de langste zijde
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

/** Baanvoorstellen: eerst lussen die de tafelvorm volgen, daarna de sjablonen (beste per soort). */
export function generate(table: Pt[], stock: Stock, holes: Hole[] = [], opts: GenerateOptions = {}): Proposal[] {
  const seen = new Set<string>();
  const perKind = templates(table, stock, holes).filter((p) => {
    const kind = p.name.replace(/R\d( \+ R\d)?/, '');
    return seen.has(kind) ? false : (seen.add(kind), true);
  });
  const two = perKind.filter((p) => p.name.startsWith('Two-train layout'));
  return [...two, ...shapeLoops(table, stock, holes, opts), ...perKind.filter((p) => !two.includes(p))];
}
