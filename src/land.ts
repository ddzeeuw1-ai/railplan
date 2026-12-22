// The ground as it is shown in 3D: the sculpted terrain, cut back beside open track, carved by
// rivers and lakes, levelled under roads, and shaped around the stone tunnel portals.
// Pure geometry (no three.js), so it can be tested.
import { edgeDistance, heightAt, isFlat, trackSamples, tunnels, type Portal, type Terrain, type TrackSample } from './terrain.ts';
import { AREAS, type Crossing, crossings, outlineOf, type Area } from './scenery.ts';
import { Buckets, densify, inside } from './near.ts';
import { BANK, groundWithRoads, junctions, type Junction, levelJunctions, ROAD_TUNNEL, roadArchWidth, type RoadLine, roadPortals, roadProfiles } from './roads.ts';
import type { Placed } from './layout.ts';
import { type Hole, nearestEdge, type Pt } from './table.ts';

/** Portal block sizes (mm): half width beside each track, arch, depth of the block and of the dark passage. */
export const PORTAL = { side: 74, archW: 58, archH: 72, depth: 48, passage: 20, minTop: 84, maxTop: 170 };
/** Behind this depth (inside the block) the hill may rise to the top of the block; in front of it the ground stays down. */
const LOW_UNTIL = PORTAL.passage + 4, HIGH_FROM = LOW_UNTIL + 12;
/** Side slope of cuttings and banks (rise per mm). */
const CUT = 2.2;
/** Height of a road's base at a level crossing: its surface (drawn 0.9 higher) just under the rail heads. */
export const CROSSING_TOP = 7.5;

/** One stone portal: a block across one or more tracks, its front on the line through the mouths. */
export interface Gate {
  /** Centre of the front face in plan, and the lowest rail base. */
  x: number; y: number; z: number;
  /** Unit vector into the tunnel, and across it. */
  ix: number; iy: number; nx: number; ny: number;
  /** Lateral extent of the block, and the lateral position and height of each track. */
  lo: number; hi: number; tracks: { lat: number; z: number }[];
  /** Height of the block above z. */
  top: number;
  /** The opening: its width and height, and how much of that height the curved top takes. */
  arch: { w: number; h: number; rise: number };
  /** Half the width that stays open in front of each arch. */
  clear: number;
  /** A road runs through it, not track. */
  road?: boolean;
}
export type { RoadLine } from './roads.ts';
export interface Ground {
  x0: number; y0: number; step: number; cols: number; rows: number; h: Float32Array;
  /** Shown ground height at a point (bilinear in the grid). */
  at(x: number, y: number): number;
  gates: Gate[];
  roads: RoadLine[];
  /** Where roads meet, and where they cross the rails on the level. */
  junctions: Junction[];
  level: Crossing[];
}

/** Portals next to each other (parallel tracks entering together) share one block. */
export function gatesOf(portals: Portal[], t: Terrain): Gate[] {
  const groups: Portal[][] = [];
  for (const q of portals) {
    const near = groups.find((gr) => gr.some((o) => Math.hypot(o.x - q.x, o.y - q.y) < 130 && Math.abs(((o.inward - q.inward + 540) % 360) - 180) < 35));
    if (near) near.push(q); else groups.push([q]);
  }
  return groups.map((gr) => {
    const a = (gr[0].inward * Math.PI) / 180, ix = Math.cos(a), iy = Math.sin(a), nx = -iy, ny = ix;
    const cx = gr.reduce((s, q) => s + q.x, 0) / gr.length, cy = gr.reduce((s, q) => s + q.y, 0) / gr.length;
    const along = gr.map((q) => (q.x - cx) * ix + (q.y - cy) * iy), shift = Math.min(...along);
    const fx = cx + ix * shift, fy = cy + iy * shift, z = Math.min(...gr.map((q) => q.z));
    const tracks = gr.map((q) => ({ lat: (q.x - cx) * nx + (q.y - cy) * ny, z: q.z }));
    let top = PORTAL.minTop;
    for (const tr of tracks) top = Math.max(top, heightAt(t, fx + nx * tr.lat + ix * 55, fy + ny * tr.lat + iy * 55) - z + 6);
    return {
      x: fx, y: fy, z, ix, iy, nx, ny, tracks,
      lo: Math.min(...tracks.map((tr) => tr.lat)) - PORTAL.side, hi: Math.max(...tracks.map((tr) => tr.lat)) + PORTAL.side,
      top: Math.min(PORTAL.maxTop, top), arch: { w: PORTAL.archW, h: PORTAL.archH, rise: PORTAL.archW / 2 }, clear: 34,
    };
  });
}
/** The stone portals of road tunnels: like those of the track, as wide as the road needs. */
export function roadGatesOf(roads: RoadLine[], t: Terrain): Gate[] {
  return roadPortals(roads).map((q) => {
    const a = (q.inward * Math.PI) / 180, ix = Math.cos(a), iy = Math.sin(a), w = roadArchWidth(q.half), side = w / 2 + 28;
    const top = Math.max(ROAD_TUNNEL.archH + 12, heightAt(t, q.x + ix * 55, q.y + iy * 55) - q.z + 6);
    return { x: q.x, y: q.y, z: q.z, ix, iy, nx: -iy, ny: ix, tracks: [{ lat: 0, z: q.z }], lo: -side, hi: side, top: Math.min(PORTAL.maxTop, top), arch: { w, h: ROAD_TUNNEL.archH, rise: Math.min(w / 2, 30) }, clear: w / 2 + 4, road: true };
  });
}

/** Rise of the ramp up to a level crossing, per mm along the road. */
const RAMP = 0.12;
/** Lifts a road to each level crossing on it: flat over the rails, then an even ramp measured along the road. */
export function raiseToCrossings(r: RoadLine, level: Crossing[]): void {
  const s: number[] = [0];
  for (let i = 1; i < r.pts.length; i++) s.push(s[i - 1] + Math.hypot(r.pts[i].x - r.pts[i - 1].x, r.pts[i].y - r.pts[i - 1].y));
  for (const c of level) {
    // where the road's middle passes closest to the crossing
    let best = -1, bd = Infinity;
    r.pts.forEach((p, i) => { const d = Math.hypot(p.x - c.x, p.y - c.y); if (d < bd) { bd = d; best = i; } });
    if (best < 0 || bd > r.half + c.span / 2) continue;
    // the stretch of road that lies over the track stays at rail height
    const flatHalf = 26 + r.half * 0.2;
    r.pts.forEach((p, i) => {
      const d = Math.abs(s[i] - s[best]);
      p.z = Math.max(p.z, c.z + CROSSING_TOP - Math.max(0, d - flatHalf) * RAMP);
    });
  }
}

export interface GroundInput { terrain: Terrain | null; pieces: Placed[]; areas: Area[]; table: Pt[]; holes: Hole[]; step?: number }

export function buildGround(inp: GroundInput): Ground {
  const t = inp.terrain;
  const xs = inp.table.map((p) => p.x), ys = inp.table.map((p) => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), W = Math.max(...xs) - x0, H = Math.max(...ys) - y0;
  const flat = !t || isFlat(t);
  // roads: over or through the hills, level with each other where they meet
  const roads = roadProfiles(inp.areas, t, inp.pieces), meet = junctions(roads);
  // at a level crossing the road rises to the rails, with an even ramp along the road on either side
  const level = crossings(inp.areas, inp.pieces, groundWithRoads(roads, t)).filter((c) => c.kind === 'level');
  for (const r of roads) raiseToCrossings(r, level);
  levelJunctions(roads, meet);
  if (flat) {
    const roadZ = (x: number, y: number) => { void x; void y; return 0; };
    return { x0, y0, step: W, cols: 2, rows: 2, h: new Float32Array(4), at: roadZ, gates: [], roads, junctions: meet, level };
  }
  const step = inp.step ?? Math.max(10, Math.sqrt((W * H) / 90000));
  const cols = Math.ceil(W / step) + 1, rows = Math.ceil(H / step) + 1;

  const samples = new Buckets<TrackSample>(trackSamples(inp.pieces, t, 20));
  const roadPts = new Buckets(roads.flatMap((r) => r.pts.map((p) => ({ ...p, half: r.half }))));
  const rivers = new Buckets(inp.areas.filter((a) => a.kind === 'river').flatMap((a) => densify(outlineOf(a), 8).map((p) => ({ ...p, half: (a.width ?? AREAS.river.width) / 2 }))));
  const lakes = inp.areas.filter((a) => a.kind === 'lake' && a.pts.length > 2).map((a) => {
    const poly = outlineOf(a), b = { x0: Math.min(...poly.map((p) => p.x)), x1: Math.max(...poly.map((p) => p.x)), y0: Math.min(...poly.map((p) => p.y)), y1: Math.max(...poly.map((p) => p.y)) };
    return { poly, b, edge: new Buckets(densify([...poly, poly[0]], 8)) };
  });
  const gates = [...gatesOf(tunnels(inp.pieces, t).portals, t), ...roadGatesOf(roads, t)];
  const reach = Math.max(160, ...roads.map((r) => r.half + 130));
  const dist = edgeDistance(inp.table, inp.holes);
  const REACH = 62, MOUTH = 32;

  const shape = (x: number, y: number): number => {
    if (dist(x, y) < 0) return 0;
    let h = heightAt(t, x, y);
    // portals: the hill is raised to meet the top of each block (cut down in front of it at the end)
    let inBlock = false;
    for (const g of gates) {
      const dx = x - g.x, dy = y - g.y, al = dx * g.ix + dy * g.iy, lat = dx * g.nx + dy * g.ny;
      const e = Math.max(0, g.lo - lat, lat - g.hi);
      if (e > 220 || al < -90 || al > PORTAL.depth + 220) continue;
      const behind = al >= (e > 0 ? 1 : HIGH_FROM);
      if (behind && g.road && al < PORTAL.depth + 10) inBlock = true;
      if (behind) h = Math.max(h, g.z + g.top - 2 - e * 1.05 - Math.max(0, al - PORTAL.depth) * 1.05);
    }
    // roads: level under the road, cut or filled banks beside it; a road inside the hill leaves the hill alone
    let rd = Infinity, rz = 0, covered = Infinity;
    roadPts.near(x, y, reach, (p) => {
      const d = Math.hypot(p.x - x, p.y - y) - p.half;
      if (p.tunnel) covered = Math.min(covered, d); else if (d < rd) { rd = d; rz = p.z; }
    });
    if (inBlock || rd >= covered + MOUTH) { /* above a road tunnel */ }
    else if (rd < 4) h = rz;
    else if (rd < Infinity) { const m = (rd - 4) * BANK; h = Math.max(rz - m, Math.min(rz + m, h)); }
    if (h < 0.5) return 0;
    // rivers and lakes carve their bed down to the table
    rivers.near(x, y, 200, (p) => { h = Math.min(h, Math.max(0, Math.hypot(p.x - x, p.y - y) - p.half - 4) * BANK); });
    for (const l of lakes) {
      if (x < l.b.x0 - 200 || x > l.b.x1 + 200 || y < l.b.y0 - 200 || y > l.b.y1 + 200) continue;
      if (inside({ x, y }, l.poly)) { h = 0; continue; }
      let d = Infinity;
      l.edge.near(x, y, 120, (p) => { d = Math.min(d, Math.hypot(p.x - x, p.y - y)); });
      h = Math.min(h, d * BANK);
    }
    // a cutting beside open track; it stops at the tunnel mouth, where the portal takes over
    let cut = h, dOpen = Infinity, dTunnel = Infinity;
    samples.near(x, y, REACH, (s) => {
      const d = Math.hypot(s.x - x, s.y - y);
      if (d > REACH) return;
      if (s.tunnel) dTunnel = Math.min(dTunnel, d);
      else { dOpen = Math.min(dOpen, d); cut = Math.min(cut, s.z + Math.max(0, d - 34) * CUT); }
    });
    if (dOpen < dTunnel + MOUTH) h = cut;
    // in front of a portal the ground stays down, as a flat apron that narrows towards the track cutting
    for (const g of gates) {
      const dx = x - g.x, dy = y - g.y, al = dx * g.ix + dy * g.iy, lat = dx * g.nx + dy * g.ny;
      const taper = Math.min(g.hi - Math.max(...g.tracks.map((tr) => tr.lat)) - g.clear, Math.max(0, -al) * 0.7);
      const e = Math.max(0, g.lo + taper - lat, lat - g.hi + taper);
      if (e > 220 || al < -90) continue;
      const until = Math.max(0, g.lo - lat, lat - g.hi) > 0 ? 0 : LOW_UNTIL;
      if (al < until) h = Math.min(h, g.z + e * CUT);
    }
    return h;
  };

  const h = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    let x = x0 + i * step, y = y0 + j * step;
    // off the table (or in a hole) a grid point takes the height just inside the nearest edge,
    // so the hill runs straight into the edge, where the fascia closes it off
    if (dist(x, y) < 0) {
      const q = nearestEdge(inp.table, inp.holes, x, y), d = Math.hypot(q.x - x, q.y - y) || 1;
      x = q.x + ((q.x - x) / d) * 0.5; y = q.y + ((q.y - y) / d) * 0.5;
    }
    h[j * cols + i] = shape(x, y);
  }
  const at = (x: number, y: number) => {
    const fx = Math.max(0, Math.min(cols - 1.001, (x - x0) / step)), fy = Math.max(0, Math.min(rows - 1.001, (y - y0) / step));
    const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, k = j * cols + i;
    return h[k] * (1 - u) * (1 - v) + h[k + 1] * u * (1 - v) + h[k + cols] * (1 - u) * v + h[k + cols + 1] * u * v;
  };
  // a road keeps its level where the ground was cut away under it, and climbs where a portal raised the hill
  for (const r of roads) {
    // (not in a tunnel or its mouth, where the ground is the hill above the road)
    r.pts.forEach((p, i) => { if (!r.pts.slice(Math.max(0, i - 7), i + 8).some((q) => q.tunnel)) p.z = Math.max(p.z, at(p.x, p.y)); });
    const z = r.pts.map((p) => p.z);
    r.pts.forEach((p, i) => { p.z = (z[Math.max(0, i - 1)] + 2 * z[i] + z[Math.min(z.length - 1, i + 1)]) / 4; });
  }
  return { x0, y0, step, cols, rows, h, at, gates, roads, junctions: meet, level };
}
