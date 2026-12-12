// Layout model: placed track pieces, connections, collisions and the table edge.
import { C_TRACK, RENDER, SYSTEMS } from './c-track.ts';
import { place, type Placement } from './geometry.ts';
import { samplePath } from './render.ts';
import { clearOf, type Hole, type Pt } from './table.ts';

export interface Placed extends Placement {
  id: number;
  /** Height above the table in mm per connector; absent for track at table level. */
  z?: Record<string, number>;
  /** Raised track on a closed embankment or wall instead of piers (see supports.ts). */
  bank?: string;
  /** Bridge model: when set the whole raised run is a bridge of this model; unset gives a plate girder only where it crosses other track (see supports.ts). */
  bridge?: string;
}
/** Average height of a track piece above the table. */
export const zOf = (p: Placed): number => {
  const v = p.z ? Object.values(p.z) : [];
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0;
};
export interface WorldConn { piece: number; conn: string; x: number; y: number; heading: number }

/** Tolerance within which two ends count as joined (real track has some play). */
export const TOLERANCE = { mm: 2.5, deg: 2 };

const rad = (d: number) => (d * Math.PI) / 180;
const angDiff = (a: number, b: number) => ((((a - b) % 360) + 540) % 360) - 180;
const toWorld = (p: Placement, x: number, y: number): Pt => {
  const c = Math.cos(rad(p.rot)), s = Math.sin(rad(p.rot));
  return { x: p.x + c * x - s * y, y: p.y + s * x + c * y };
};

export const worldConnectors = (p: Placed): WorldConn[] =>
  C_TRACK[p.article].connectors.map((c) => ({
    piece: p.id, conn: c.id, ...toWorld(p, c.x, c.y), heading: (((c.heading + p.rot) % 360) + 360) % 360,
  }));

export const mates = (a: WorldConn, b: WorldConn) =>
  a.piece !== b.piece &&
  Math.hypot(a.x - b.x, a.y - b.y) <= TOLERANCE.mm &&
  Math.abs(angDiff(a.heading, b.heading + 180)) <= TOLERANCE.deg;

/** A new track piece whose connector `via` joins the open end `target`. */
export const attach = (target: { x: number; y: number; heading: number }, article: string, via: string, id: number): Placed =>
  ({ ...place({ x: target.x, y: target.y, heading: target.heading }, C_TRACK[article], via), id });

const localSamples = new Map<string, Pt[]>();
/** Points on the centre lines of a placed track piece, every 8 mm. */
export function worldSamples(p: Placed): Pt[] {
  if (!localSamples.has(p.article))
    localSamples.set(p.article, C_TRACK[p.article].routes.flatMap((r) => samplePath(r.start, r.segments, 8)));
  return localSamples.get(p.article)!.map((q) => toWorld(p, q.x, q.y));
}

export interface Analysis {
  open: WorldConn[];
  collisions: Set<number>;
  outside: Set<number>;
  /** Total track length in mm (main route per piece). */
  length: number;
  counts: Map<string, number>;
  /** Pieces that cross with too little height difference for one to pass under the other. */
  lowClearance: Set<number>;
  /** Pieces with a step in height at a joint. */
  steps: Set<number>;
}

export function analyse(pieces: Placed[], table: Pt[], holes: Hole[] = [], clearance = 75): Analysis {
  const half = RENDER.beddingWidth / 2;
  const conns = pieces.map(worldConnectors);
  const samples = pieces.map(worldSamples);
  const boxes = samples.map((s) => ({
    x0: Math.min(...s.map((p) => p.x)) - half, x1: Math.max(...s.map((p) => p.x)) + half,
    y0: Math.min(...s.map((p) => p.y)) - half, y1: Math.max(...s.map((p) => p.y)) + half,
  }));
  const n = pieces.length;
  // joints[i][j]: points where pieces i and j join
  const joints: Pt[][][] = pieces.map(() => pieces.map(() => []));
  const mated = new Set<string>();
  const steps = new Set<number>(), lowClearance = new Set<number>();
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++)
    for (const a of conns[i]) for (const b of conns[j]) if (mates(a, b)) {
      if (Math.abs((pieces[i].z?.[a.conn] ?? 0) - (pieces[j].z?.[b.conn] ?? 0)) > 1.5) { steps.add(pieces[i].id); steps.add(pieces[j].id); }
      joints[i][j].push(a); joints[j][i].push(a);
      mated.add(`${a.piece}:${a.conn}`); mated.add(`${b.piece}:${b.conn}`);
    }
  const open = conns.flat().filter((c) => !mated.has(`${c.piece}:${c.conn}`));

  const collisions = new Set<number>();
  const LIMIT = RENDER.beddingWidth - 4;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const A = boxes[i], B = boxes[j];
    if (A.x1 < B.x0 || B.x1 < A.x0 || A.y1 < B.y0 || B.y1 < A.y0) continue;
    // enough height difference: one track crosses the other on a bridge
    const dz = Math.abs(zOf(pieces[i]) - zOf(pieces[j]));
    if (dz >= clearance - 0.5) continue;
    // Exempt: close to where the two join, and two pieces on the same turnout or
    // crossing (their roadbeds overlap in reality too).
    const exempt: { p: Pt; r: number }[] = joints[i][j].map((p) => ({ p, r: 45 }));
    for (let k = 0; k < n; k++) {
      if (k === i || k === j || !joints[i][k].length || !joints[j][k].length) continue;
      const cat = C_TRACK[pieces[k].article].category;
      // a short piece between the two (a 22.5 mm K straight, say) brings their ends close together too
      if (cat !== 'turnout' && cat !== 'crossing') {
        if (C_TRACK[pieces[k].article].routes[0].length < 2 * LIMIT) for (const p of [...joints[i][k], ...joints[j][k]]) exempt.push({ p, r: 45 });
        continue;
      }
      for (const p of [...joints[i][k], ...joints[j][k]]) exempt.push({ p, r: 130 });
    }
    const free = (q: Pt) => !exempt.some((e) => Math.hypot(q.x - e.p.x, q.y - e.p.y) < e.r);
    const sa = samples[i].filter(free), sb = samples[j].filter(free);
    if (sa.some((p) => sb.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < LIMIT))) {
      collisions.add(pieces[i].id); collisions.add(pieces[j].id);
      if (dz > 3) { lowClearance.add(pieces[i].id); lowClearance.add(pieces[j].id); }
    }
  }

  const outside = new Set<number>();
  pieces.forEach((p, i) => {
    const out = samples[i].some((q) => !clearOf(q, table, holes, half - 0.5));
    if (out) outside.add(p.id);
  });

  const counts = new Map<string, number>();
  let length = 0;
  for (const p of pieces) {
    counts.set(p.article, (counts.get(p.article) ?? 0) + 1);
    length += C_TRACK[p.article].routes[0].length;
  }
  return { open, collisions, outside, length, counts, lowClearance, steps };
}

/** The end you come out at when you enter a piece through `via` (main route first). */
export function exitOf(article: string, via: string): string | undefined {
  const r = C_TRACK[article].routes.find((x) => (x.from === via && x.to) || x.to === via);
  return r ? (r.from === via ? r.to : r.from) : undefined;
}

// ---- Replacing, mirroring and moving (groups of) track pieces ----

type Target = { x: number; y: number; heading: number };
const sameSpot = (a: Target, b: Target) =>
  Math.hypot(a.x - b.x, a.y - b.y) <= 1 && Math.abs(angDiff(a.heading, b.heading)) <= 1;

/** Connectors of a piece that another piece is joined to. */
/**
 * New pieces laid on to raised track carry on at the height of the end they join, flat, and on
 * the same embankment or bridge, instead of dropping to the table. Pieces join through other new
 * pieces too (a drawn run, a motif). Returns the pieces, with the new ones lifted where needed.
 */
export function inheritLevel(pieces: Placed[], fresh: Set<number>): Placed[] {
  const out = pieces.map((p) => (fresh.has(p.id) ? { ...p } : p));
  const conns = new Map(out.map((p) => [p.id, worldConnectors(p)]));
  const settled = new Set(out.filter((p) => !fresh.has(p.id) || p.z).map((p) => p.id));
  for (let changed = true; changed;) {
    changed = false;
    for (const p of out) {
      if (settled.has(p.id)) continue;
      for (const c of conns.get(p.id)!) {
        const from = out.find((q) => settled.has(q.id) && conns.get(q.id)!.some((o) => mates(c, o) && (o.conn in (q.z ?? {}) || q.bank || q.bridge)));
        if (!from) continue;
        const o = conns.get(from.id)!.find((x) => mates(c, x))!, h = from.z?.[o.conn] ?? 0;
        if (h > 0.05) p.z = Object.fromEntries(C_TRACK[p.article].connectors.map((k) => [k.id, h]));
        if (from.bank) p.bank = from.bank;
        if (from.bridge) p.bridge = from.bridge;
        settled.add(p.id); changed = true;
        break;
      }
    }
  }
  return out;
}

export function matedConnectors(piece: Placed, pieces: Placed[]): WorldConn[] {
  const others = pieces.filter((p) => p.id !== piece.id).flatMap(worldConnectors);
  return worldConnectors(piece).filter((c) => others.some((o) => mates(c, o)));
}

/**
 * Every orientation in which `article` can be placed so that it has a connector on each
 * of the `targets` (position and outward heading).
 */
export function fitPlacements(article: string, targets: Target[], id: number): Placed[] {
  const out: Placed[] = [];
  if (!targets.length) return out;
  const anchor = targets[0];
  for (const c of C_TRACK[article].connectors) {
    const p = attach({ x: anchor.x, y: anchor.y, heading: (anchor.heading + 180) % 360 }, article, c.id, id);
    const conns = worldConnectors(p);
    if (!targets.every((t) => conns.some((k) => sameSpot(k, t)))) continue;
    if (!out.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.5 && Math.abs(angDiff(q.rot, p.rot)) < 0.5)) out.push(p);
  }
  return out;
}

/** Orientations in which `article` can replace `piece` without its neighbours coming loose. */
export function replacements(piece: Placed, pieces: Placed[], article: string): Placed[] {
  const mated = matedConnectors(piece, pieces);
  // no neighbours: any orientation from the first connector will do
  if (!mated.length) {
    const a = worldConnectors(piece)[0];
    return C_TRACK[article].connectors.map((c) => attach({ x: a.x, y: a.y, heading: (a.heading + 180) % 360 }, article, c.id, piece.id));
  }
  return fitPlacements(article, mated, piece.id);
}

/** Longest distance between two connectors of each article, to skip pairs that can never reach. */
const SPAN = new Map<string, number>();
const spanOf = (a: string) => {
  let s = SPAN.get(a);
  if (s == null) {
    const cs = C_TRACK[a].connectors;
    s = 0;
    for (const p of cs) for (const q of cs) s = Math.max(s, Math.hypot(p.x - q.x, p.y - q.y));
    SPAN.set(a, s);
  }
  return s;
};

/**
 * Two pieces that together take the place of `piece` between its two neighbours: for instance a
 * turnout and a shorter straight instead of one long straight. The first keeps the piece's id;
 * the second gets `nextId`. Any further ends (the branch of a turnout) are left open.
 */
export function pairReplacements(piece: Placed, pieces: Placed[], articles: string[], nextId: number): [Placed, Placed][] {
  const mated = matedConnectors(piece, pieces);
  if (mated.length !== 2) return [];
  const out: [Placed, Placed][] = [];
  for (const [A, B] of [[mated[0], mated[1]], [mated[1], mated[0]]]) {
    for (const a1 of articles) for (const c1 of C_TRACK[a1].connectors) {
      const p1 = attach({ x: A.x, y: A.y, heading: (A.heading + 180) % 360 }, a1, c1.id, piece.id);
      for (const e of worldConnectors(p1)) {
        if (e.conn === c1.id) continue;
        const gap = Math.hypot(e.x - B.x, e.y - B.y);
        if (gap < 1) continue; // the first piece alone already fills the spot
        for (const a2 of articles) {
          if (spanOf(a2) < gap - 1) continue;
          for (const c2 of C_TRACK[a2].connectors) {
            const p2 = attach(e, a2, c2.id, nextId);
            if (!worldConnectors(p2).some((k) => sameSpot(k, B))) continue;
            // the same two pieces in the same places, whichever end we started from
            const ends = (p: Placed) => worldConnectors(p);
            const same = (p: Placed, q: Placed) => p.article === q.article && ends(p).every((k) => ends(q).some((m) => Math.hypot(k.x - m.x, k.y - m.y) < 1 && Math.abs(angDiff(k.heading, m.heading)) < 1));
            if (out.some(([q1, q2]) => (same(q1, p1) && same(q2, p2)) || (same(q1, p2) && same(q2, p1)))) continue;
            out.push([p1, p2]);
          }
        }
      }
    }
  }
  return out;
}

// left and right turnouts of every system (from the systems' mirrorOf)
const MIRRORED: Record<string, string> = Object.assign({}, ...Object.values(SYSTEMS).map((s) => s.mirrors));
/** Mirrors the pieces with the given ids about a vertical axis through their middle. */
export function mirrorPieces(pieces: Placed[], ids: Set<number>): Placed[] {
  const group = pieces.filter((p) => ids.has(p.id));
  if (!group.length) return pieces;
  const xs = group.flatMap(worldConnectors).map((c) => c.x);
  const axis = (Math.min(...xs) + Math.max(...xs)) / 2;
  return pieces.map((p) => {
    if (!ids.has(p.id)) return p;
    const targets = worldConnectors(p).map((c) => ({ x: 2 * axis - c.x, y: c.y, heading: (540 - c.heading) % 360 }));
    const m = fitPlacements(MIRRORED[p.article] ?? p.article, targets, p.id)[0];
    if (!m) return p;
    if (p.z) {
      const orig = worldConnectors(p), now = worldConnectors(m);
      m.z = {};
      targets.forEach((t, k) => { const c = now.find((x) => sameSpot(x, t)); if (c) m.z![c.conn] = p.z![orig[k].conn] ?? 0; });
    }
    return m;
  });
}

/** Rotates the pieces with the given ids about the point (cx, cy). */
export function rotatePieces(pieces: Placed[], ids: Set<number>, deg: number, cx: number, cy: number): Placed[] {
  const c = Math.cos(rad(deg)), s = Math.sin(rad(deg));
  return pieces.map((p) => (ids.has(p.id)
    ? { ...p, x: cx + c * (p.x - cx) - s * (p.y - cy), y: cy + s * (p.x - cx) + c * (p.y - cy), rot: (((p.rot + deg) % 360) + 360) % 360 }
    : p));
}

/**
 * Snaps a moved group: if an open end of the group comes close to an open end of the rest,
 * the group slides and turns until they join exactly.
 */
export function snapGroup(pieces: Placed[], ids: Set<number>, reach = 25, maxAngle = 12): Placed[] {
  const inside = pieces.filter((p) => ids.has(p.id)), outside = pieces.filter((p) => !ids.has(p.id));
  if (!inside.length || !outside.length) return pieces;
  const openOf = (list: Placed[]) => { const c = list.flatMap(worldConnectors); return c.filter((a) => !c.some((b) => mates(a, b))); };
  let best: { s: WorldConn; o: WorldConn; d: number } | null = null;
  for (const s of openOf(inside)) for (const o of openOf(outside)) {
    const d = Math.hypot(s.x - o.x, s.y - o.y);
    if (d <= reach && Math.abs(angDiff(s.heading, o.heading + 180)) <= maxAngle && (!best || d < best.d)) best = { s, o, d };
  }
  if (!best) return pieces;
  const turned = rotatePieces(pieces, ids, angDiff(best.o.heading + 180, best.s.heading), best.s.x, best.s.y);
  const dx = best.o.x - best.s.x, dy = best.o.y - best.s.y;
  return turned.map((p) => (ids.has(p.id) ? { ...p, x: p.x + dx, y: p.y + dy } : p));
}
