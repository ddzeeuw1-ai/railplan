// Where a signal's mast goes: beside its own track, clear of every other track, road and signal.
import { C_TRACK } from './c-track.ts';
import { type Placed, worldConnectors } from './layout.ts';
import type { Buckets } from './near.ts';
import { nearestOn, type RoadLine } from './roads.ts';
import { routeSamples } from './supports.ts';
import type { Hole, Pt } from './table.ts';
import { edgeDistance, type TrackSample } from './terrain.ts';

export interface SignalPose { x: number; y: number; heading: number; /** the joint it guards */ cx: number; cy: number; z: number }
export interface Joint { piece: number; conn: string }
/** What there is on the table to stay clear of. */
export interface Yard { pieces: Placed[]; table: Pt[]; holes: Hole[]; roads: RoadLine[]; lego: boolean; /** points along all track */ track: Buckets<TrackSample> }

/** The way back from a joint, against the running direction: points with that direction, on this piece and the one before it. */
function wayBack(pieces: Placed[], p: Placed, conn: string): { x: number; y: number; z: number; heading: number; back: number }[] {
  const out: { x: number; y: number; z: number; heading: number; back: number }[] = [];
  let piece: Placed | undefined = p, at = conn, back = 0;
  for (let n = 0; n < 3 && piece && back < 260; n++) {
    const def = C_TRACK[piece.article], i = def.routes.findIndex((r) => r.from === at || r.to === at);
    if (i < 0) break;
    const route = def.routes[i], fwd = route.to === at, samples = routeSamples(piece)[i];
    if (!samples) break;
    const pts = fwd ? [...samples].reverse() : samples;
    pts.forEach((q, k) => { if (k) back += Math.hypot(q.x - pts[k - 1].x, q.y - pts[k - 1].y); out.push({ x: q.x, y: q.y, z: q.z, heading: (q.h * 180) / Math.PI + (fwd ? 0 : 180), back }); });
    const far = fwd ? route.from : route.to, end = worldConnectors(piece).find((c) => c.conn === far);
    if (!end) break;
    let next: { p: Placed; conn: string } | undefined;
    for (const q of pieces) { if (q.id === piece.id || Math.hypot(q.x - end.x, q.y - end.y) > 900) continue; const c = worldConnectors(q).find((x) => Math.hypot(x.x - end.x, x.y - end.y) < 2); if (c) { next = { p: q, conn: c.conn }; break; } }
    piece = next?.p; at = next?.conn ?? '';
  }
  return out;
}
/**
 * Where a signal stands: to the right of the track at its joint, seen in the direction it applies
 * to. Where another track or a road is in the way there (beside a turnout, on a tight parallel
 * line), or the table ends, it stands closer by, a little before the joint or on the left: never
 * on the track. `taken`: the signals placed already.
 */
export function signalSpot(sg: Joint, yard: Yard, taken: (SignalPose | null)[] = []): SignalPose | null {
  const p = yard.pieces.find((q) => q.id === sg.piece), c = p && worldConnectors(p).find((x) => x.conn === sg.conn);
  if (!p || !c) return null;
  const { lego, track, roads } = yard, offs = lego ? [58, 50, 46] : [38, 32, 26], need = lego ? 44 : 25, z = p.z?.[sg.conn] ?? 0;
  const toEdge = edgeDistance(yard.table, yard.holes);
  const place = (q: { x: number; y: number; heading: number }, off: number, side: 1 | -1): SignalPose => {
    const h = ((q.heading - 90 * side) * Math.PI) / 180;
    return { x: q.x + off * Math.cos(h), y: q.y + off * Math.sin(h), heading: q.heading, cx: c.x, cy: c.y, z };
  };
  const free = (s: SignalPose) => {
    let ok = toEdge(s.x, s.y) > 3 && !taken.some((o) => o && Math.hypot(o.x - s.x, o.y - s.y) < 14);
    // track well below (under a bridge) or well above is not in the way
    if (ok) track.near(s.x, s.y, need, (t) => { if (t.z > z - 30 && t.z < z + 110 && Math.hypot(t.x - s.x, t.y - s.y) < need) ok = false; });
    // clear of roads, and of the crossing signs beside them
    return ok && !roads.some((r) => nearestOn(r.pts, s.x, s.y).d < r.half + 28);
  };
  const usual = place(c, offs[0], 1);
  if (free(usual)) return usual;
  const way = [{ x: c.x, y: c.y, heading: c.heading, back: 0 }, ...wayBack(yard.pieces, p, sg.conn).filter((q, i) => q.back > 0 && i % 3 === 0)];
  let from = -1;
  for (const until of [30, 90, 260]) {
    for (const side of [1, -1] as const) for (const q of way) {
      if (q.back <= from || q.back > until) continue;
      for (const off of offs) { const s = place(q, off, side); if (free(s)) return s; }
    }
    from = until;
  }
  return usual;
}
