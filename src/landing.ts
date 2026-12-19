// Help with closing a loop. While you draw from one open end towards another, this works out how
// far apart the two ends are (and so why they do not join), and every spot where the track you
// are drawing could arrive and still be closed into the other end with a few pieces: the landing
// spots, shown as arrows. Pointing at one lays track from your end to the spot and on to the end.
import { buildClosure, closingArticles, movesFor, step, angDiff, type Move } from './close.ts';
import { drawPath, type Drawn, type Left } from './draw.ts';
import { analyse, TOLERANCE, worldConnectors, worldSamples, type Placed, type WorldConn } from './layout.ts';
import { clearOf, type Hole, type Pt } from './table.ts';

type Pose = { x: number; y: number; heading: number };

/** Every pose reachable from `start` with 1 to `depth` moves, with the moves that lead there. */
function walk(start: Pose, moves: Move[], depth: number): (Pose & { seq: number[] })[] {
  const out: (Pose & { seq: number[] })[] = [];
  const go = (p: Pose, seq: number[]) => {
    if (seq.length) out.push({ ...p, seq });
    if (seq.length === depth) return;
    for (let i = 0; i < moves.length; i++) go(step(p, moves[i]), [...seq, i]);
  };
  go(start, []);
  return out;
}

/** How far two open ends are from joining. */
export interface Gap {
  /** degrees the track still has to turn, either way, for the ends to face each other */
  apart: number;
  /** millimetres that `to` lies beside the line straight on from `from` */
  offset: number;
  /** millimetres between the ends */
  distance: number;
  /** how close the best run of up to 2 + 2 pieces gets, in mm (null: none even faces the right way) */
  nearest: number | null;
}

export function gapBetween(from: Pose, to: Pose, moves: Move[] = movesFor(closingArticles()), depth = 2): Gap {
  const h = (from.heading * Math.PI) / 180, dx = to.x - from.x, dy = to.y - from.y;
  const fa = [{ ...from, seq: [] }, ...walk(from, moves, depth)], fb = [{ ...to, seq: [] }, ...walk(to, moves, depth)];
  // bucket the poses from `to` by the heading the other side needs, so only matching ones are compared
  const byHeading = new Map<number, Pose[]>();
  for (const m of fb) { const k = Math.round((((m.heading + 180) % 360) + 360) % 360); (byHeading.get(k) ?? byHeading.set(k, []).get(k)!).push(m); }
  let nearest: number | null = null;
  for (const n of fa) {
    const k = Math.round(((n.heading % 360) + 360) % 360);
    for (const kk of [k - 2, k - 1, k, k + 1, k + 2])
      for (const m of byHeading.get((kk + 360) % 360) ?? []) {
        if (Math.abs(angDiff(n.heading, m.heading + 180)) > TOLERANCE.deg) continue;
        const d = Math.hypot(n.x - m.x, n.y - m.y);
        if (nearest == null || d < nearest) nearest = d;
      }
  }
  return {
    apart: Math.abs(angDiff(to.heading + 180, from.heading)),
    offset: Math.abs(-dx * Math.sin(h) + dy * Math.cos(h)),
    distance: Math.hypot(dx, dy),
    nearest,
  };
}

/** The gap in words, for the status line. */
export function describeGap(g: Gap): string {
  const parts: string[] = [];
  if (g.apart > TOLERANCE.deg) parts.push(`the ends point ${Math.round(g.apart)}° apart`);
  if (g.offset > TOLERANCE.mm) parts.push(`${parts.length ? 'are' : 'the ends are'} ${Math.round(g.offset)} mm out of line`);
  const where = parts.length ? `: ${parts.join(' and ')}` : '';
  const miss = g.nearest == null ? ' No short run of pieces even faces the right way.'
    : g.nearest > TOLERANCE.mm ? ` The closest run of up to 4 pieces still misses by ${Math.round(g.nearest)} mm.` : '';
  return `Does not close here${where}.${miss}`;
}

/** A spot where track arriving with this heading can be closed into the target end. */
export interface Spot extends Pose {
  /** the run from the target end to this spot */
  moves: Move[];
}

/**
 * Landing spots for the open end `to`: every pose from which up to `depth` pieces close into it,
 * on the table, clear of holes and not on top of existing track. `heading` is the direction the
 * arriving track travels in. One spot per 20 mm and degree, with the shortest run.
 */
export function landingSpots(
  to: WorldConn, pieces: Placed[], table: Pt[], holes: Hole[], left: Left = null, depth = 3,
): Spot[] {
  const moves = movesFor(closingArticles()).filter((m) => !left || (left[m.article] ?? 0) > 0);
  // existing track, hashed on a 40 mm grid
  const CELL = 40, cell = (x: number, y: number) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
  const track = new Map<string, Pt[]>();
  for (const p of pieces) for (const q of worldSamples(p)) { const k = cell(q.x, q.y); (track.get(k) ?? track.set(k, []).get(k)!).push(q); }
  const onTrack = (x: number, y: number) => {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++)
      for (const q of track.get(`${cx + i},${cy + j}`) ?? []) if (Math.hypot(q.x - x, q.y - y) < 30) return true;
    return false;
  };
  const best = new Map<string, Spot>();
  for (const n of walk(to, moves, depth)) {
    const heading = (((n.heading + 180) % 360) + 360) % 360;
    const key = `${Math.round(n.x / 20)},${Math.round(n.y / 20)},${Math.round(heading)}`;
    const cur = best.get(key);
    if (cur && cur.moves.length <= n.seq.length) continue;
    if (!clearOf(n, table, holes, 20) || onTrack(n.x, n.y)) continue;
    best.set(key, { x: n.x, y: n.y, heading, moves: n.seq.map((i) => moves[i]) });
  }
  return [...best.values()];
}

/** The pieces of a spot's run, laid from the target end. */
export function spotRun(spot: Spot, to: WorldConn, id0: number): Placed[] {
  const arrive = { x: spot.x, y: spot.y, heading: spot.heading };
  return buildClosure(arrive, to, { fromA: [], fromB: spot.moves, error: 0, count: spot.moves.length }, id0);
}

/**
 * Track from `from` through the landing spot and on into `to`: the existing closing search to the
 * spot, then the spot's own run. connected is false if the search does not reach the spot.
 */
export function drawVia(
  pieces: Placed[], from: WorldConn, cursor: Pt, spot: Spot, to: WorldConn,
  table: Pt[], holes: Hole[], curve: string, id0: number, left: Left = null, clearance = 75,
): Drawn {
  // a connector at the spot that the arriving track mates with
  const gate: WorldConn = { piece: -1, conn: 'spot', x: spot.x, y: spot.y, heading: (spot.heading + 180) % 360 };
  const tail = spotRun(spot, to, id0 + 500);
  const head = drawPath([...pieces, ...tail], from, cursor, gate, table, holes, curve, id0, left);
  if (!head.connected) return head;
  const all = [...head.pieces, ...tail];
  if (left) {
    const n = new Map<string, number>();
    for (const p of all) n.set(p.article, (n.get(p.article) ?? 0) + 1);
    if ([...n].some(([a, k]) => k > (left[a] ?? 0))) return { pieces: head.pieces, connected: false, clean: false };
  }
  const a = analyse([...pieces, ...all], table, holes, clearance);
  return { pieces: all, connected: true, clean: !all.some((p) => a.collisions.has(p.id) || a.outside.has(p.id)) };
}

/** Where the drawn run ends now, heading the way it travels: the open end of its last piece, or `from`. */
export function runEnd(from: WorldConn, drawn: Placed[]): Pose {
  if (!drawn.length) return { x: from.x, y: from.y, heading: from.heading };
  const last = drawn[drawn.length - 1];
  const others = [from, ...drawn.slice(0, -1).flatMap(worldConnectors)];
  const free = worldConnectors(last).filter((c) => !others.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < 3));
  const end = free[0] ?? worldConnectors(last)[0];
  return { x: end.x, y: end.y, heading: end.heading };
}
