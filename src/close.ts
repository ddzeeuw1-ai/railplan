// Closing aid: finds a short run of track pieces that joins two open ends.
import { activeSystem, C_TRACK } from './c-track.ts';
import { analyse, attach, exitOf, mates, worldConnectors, TOLERANCE, type Placed, type WorldConn } from './layout.ts';
import type { Hole, Pt } from './table.ts';

/** A track piece in a given orientation, as a move of the running position. */
export interface Move { article: string; via: string; dx: number; dy: number; dh: number; len: number }
type Pose = { x: number; y: number; heading: number };

export function movesFor(articles: string[]): Move[] {
  const out: Move[] = [];
  for (const article of articles) {
    const piece = C_TRACK[article];
    const vias = piece.category === 'curve' ? ['a', 'b'] : ['a'];
    for (const via of vias) {
      const p = attach({ x: 0, y: 0, heading: 0 }, article, via, 0);
      const exit = worldConnectors(p).find((c) => c.conn === exitOf(article, via))!;
      out.push({ article, via, dx: exit.x, dy: exit.y, dh: exit.heading, len: piece.routes[0].length });
    }
  }
  return out;
}
export const closingArticles = () => Object.values(activeSystem().pieces)
  .filter((p) => p.category === 'straight' || (p.category === 'curve' && p.article !== '24912'))
  .map((p) => p.article);

export const step = (p: Pose, m: Move): Pose => {
  const h = (p.heading * Math.PI) / 180, c = Math.cos(h), s = Math.sin(h);
  return { x: p.x + c * m.dx - s * m.dy, y: p.y + s * m.dx + c * m.dy, heading: (p.heading + m.dh) % 360 };
};
export const angDiff = (a: number, b: number) => ((((a - b) % 360) + 540) % 360) - 180;

export interface Node { x: number; y: number; heading: number; seq: number[] }
/** Every pose reachable from `start` with up to `depth` moves, skipping those too far from `target` to come back. */
export function reach(start: Pose, moves: Move[], depth: number, target: Pt, maxStep: number, other: number): Node[] {
  const out: Node[] = [];
  const walk = (p: Pose, seq: number[]) => {
    out.push({ ...p, seq });
    if (seq.length === depth) return;
    for (let i = 0; i < moves.length; i++) {
      const q = step(p, moves[i]);
      // too far away to reach the target with the pieces that are left
      if (Math.hypot(q.x - target.x, q.y - target.y) > (depth - seq.length - 1 + other) * maxStep + 5) continue;
      walk(q, [...seq, i]);
    }
  };
  walk(start, []);
  return out;
}

export interface RawClosure { fromA: Move[]; fromB: Move[]; error: number; count: number }

/** Runs (built from A and from B) that make the two open ends meet. */
export function findClosures(a: Pose, b: Pose, moves: Move[], depth = 3, limit = 12): RawClosure[] {
  const maxStep = Math.max(...moves.map((m) => Math.hypot(m.dx, m.dy)));
  const fa = reach(a, moves, depth, b, maxStep, depth);
  const fb = reach(b, moves, depth, a, maxStep, depth);
  const CELL = 4, key = (x: number, y: number) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
  const grid = new Map<string, Node[]>();
  for (const n of fb) { const k = key(n.x, n.y); (grid.get(k) ?? grid.set(k, []).get(k)!).push(n); }
  const best = new Map<string, RawClosure>();
  for (const n of fa)
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++)
      for (const m of grid.get(key(n.x + i * CELL, n.y + j * CELL)) ?? []) {
        const d = Math.hypot(n.x - m.x, n.y - m.y), ang = Math.abs(angDiff(n.heading, m.heading + 180));
        if (d > TOLERANCE.mm || ang > TOLERANCE.deg || n.seq.length + m.seq.length === 0) continue;
        const A = n.seq.map((k) => moves[k]), B = m.seq.map((k) => moves[k]);
        const id = [...A, ...B].map((x) => x.article).sort().join('+');
        const error = d + ang, cur = best.get(id);
        if (!cur || error < cur.error) best.set(id, { fromA: A, fromB: B, error, count: A.length + B.length });
      }
  return [...best.values()].sort((p, q) => p.count - q.count || p.error - q.error).slice(0, limit);
}

/** Builds the pieces of a closure; ids count up from `id0`. */
export function buildClosure(a: Pose, b: Pose, c: RawClosure, id0: number): Placed[] {
  const out: Placed[] = [];
  for (const [start, seq] of [[a, c.fromA], [b, c.fromB]] as const) {
    let p = start;
    for (const m of seq) { out.push(attach(p, m.article, m.via, id0 + out.length)); p = step(p, m); }
  }
  return out;
}

export interface Suggestion { removed: number; added: string[]; error: number; pieces: Placed[] }

/**
 * Proposals to close the track from the chosen open end to another open end: `target` if given,
 * otherwise the nearest. Also tries variants in which the last 1 or 2 pieces are dropped.
 */
export function suggestClosures(
  pieces: Placed[], sel: { piece: number; conn: string }, table: Pt[], holes: Hole[],
  stock: Record<string, number> | null, id0: number, target?: { piece: number; conn: string }, clearance = 75,
): Suggestion[] {
  const moves = movesFor(closingArticles());
  const out: Suggestion[] = [];
  let current = pieces, end: { piece: number; conn: string } | null = sel;
  for (let removed = 0; removed <= 2 && end; removed++) {
    const conns = current.flatMap(worldConnectors);
    const open = conns.filter((c) => !conns.some((d) => mates(c, d)));
    const a = open.find((c) => c.piece === end!.piece && c.conn === end!.conn);
    const others = open.filter((c) => c !== a);
    if (!a || !others.length) break;
    const b = target ? others.find((c) => c.piece === target.piece && c.conn === target.conn)
      : others.reduce((p, q) => (Math.hypot(q.x - a.x, q.y - a.y) < Math.hypot(p.x - a.x, p.y - a.y) ? q : p));
    if (!b) break;
    const before = analyse(current, table, holes, clearance);
    for (const raw of findClosures(a, b, moves)) {
      const extra = buildClosure(a, b, raw, id0);
      const all = [...current, ...extra];
      if (stock) {
        const used = new Map<string, number>();
        for (const p of all) used.set(p.article, (used.get(p.article) ?? 0) + 1);
        if ([...used].some(([art, n]) => n > (stock[art] ?? 0))) continue;
      }
      const after = analyse(all, table, holes, clearance);
      if (after.open.length !== before.open.length - 2) continue;
      if (extra.some((p) => after.collisions.has(p.id) || after.outside.has(p.id))) continue;
      out.push({ removed, added: extra.map((p) => p.article), error: raw.error, pieces: all });
    }
    // next variant: drop the piece at this end
    const owner = current.find((p) => p.id === end!.piece)!;
    if (target && owner.id === target.piece) break;
    const mine: WorldConn[] = worldConnectors(owner);
    if (mine.length !== 2) break;
    const far = mine.find((c) => c.conn !== end!.conn)!;
    const next = conns.find((c) => mates(far, c));
    current = current.filter((p) => p.id !== owner.id);
    end = next ? { piece: next.piece, conn: next.conn } : null;
  }
  return out.sort((p, q) => p.removed + p.added.length - (q.removed + q.added.length) || p.error - q.error).slice(0, 6);
}
