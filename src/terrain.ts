// Terrain: a height grid over the table that can be sculpted freely. Where the terrain rises well
// above the track the train runs through a tunnel; otherwise the track is cut in.
import { C_TRACK } from './c-track.ts';
import { samplePath } from './render.ts';
import type { Placed } from './layout.ts';
import { bbox, distToSegment, pointInPolygon, type Hole, type Pt } from './table.ts';

export interface Terrain { cell: number; x0: number; y0: number; cols: number; rows: number; h: number[] }
export type Brush = 'raise' | 'lower' | 'smooth';
/** How much one brush step raises or lowers (mm), or how strongly it smooths, at a strength of 1–10 (5 is the default). */
export const brushAmount = (brush: Brush, strength = 5) => (brush === 'smooth' ? 2.4 : 1.4) * Math.max(1, Math.min(10, strength));

// ---- The table edge: terrain stays on the table and runs up to its edges and holes ----
/** Distance from a point to the nearest edge of the table or of a hole; negative when off the table or in a hole. */
export function edgeDistance(table: Pt[], holes: Hole[]): (x: number, y: number) => number {
  return (x, y) => {
    const p = { x, y };
    let d = Infinity;
    for (let i = 0; i < table.length; i++) d = Math.min(d, distToSegment(p, table[i], table[(i + 1) % table.length]));
    if (!pointInPolygon(p, table)) return -d;
    for (const h of holes) {
      if (h.kind === 'circle') {
        const dh = Math.hypot(x - h.x, y - h.y) - h.r;
        if (dh <= 0) return dh;
        d = Math.min(d, dh);
      } else {
        const dx = Math.abs(x - h.x) - h.w / 2, dy = Math.abs(y - h.y) - h.h / 2;
        if (dx <= 0 && dy <= 0) return Math.max(dx, dy);
        d = Math.min(d, Math.hypot(Math.max(dx, 0), Math.max(dy, 0)));
      }
    }
    return d;
  };
}
/**
 * Highest the terrain may be at a point: nothing off the table or in a hole; on the table it may
 * run right up to the edge, where a fascia board closes it off (drawn in 3D).
 */
export function edgeLimit(table: Pt[], holes: Hole[]): (x: number, y: number) => number {
  const dist = edgeDistance(table, holes);
  return (x, y) => (dist(x, y) >= -0.01 ? MAX_HEIGHT : 0);
}
/** Brings every height within the table limit, e.g. after the table or its holes changed. */
export function clampTerrain(t: Terrain, limit: (x: number, y: number) => number): void {
  for (let j = 0; j < t.rows; j++) for (let i = 0; i < t.cols; i++) {
    const k = j * t.cols + i;
    if (t.h[k] > 0) t.h[k] = Math.min(t.h[k], limit(t.x0 + i * t.cell, t.y0 + j * t.cell));
  }
}

// ---- Ground surfaces painted on the table and the terrain ----
export const SURFACES = [
  { id: 1, name: 'Grass', colour: '#7da35a' },
  { id: 2, name: 'Meadow', colour: '#a9c06c' },
  { id: 3, name: 'Sand', colour: '#dcc791' },
  { id: 4, name: 'Dirt', colour: '#8b6b4a' },
  { id: 5, name: 'Gravel', colour: '#a5a097' },
  { id: 6, name: 'Asphalt', colour: '#4b4e53' },
  { id: 7, name: 'Rock', colour: '#8c857e' },
  { id: 8, name: 'Snow', colour: '#f1f2ef' },
] as const;
export const surfaceColour = (code: number) => SURFACES.find((x) => x.id === code)?.colour;
/** Painted ground: one code per cell of 25 mm (0 = the bare table). */
export interface Surface { cell: number; x0: number; y0: number; cols: number; rows: number; s: number[] }
export function makeSurface(table: Pt[], cell = 25): Surface {
  const b = bbox(table), cols = Math.ceil(b.w / cell), rows = Math.ceil(b.h / cell);
  return { cell, x0: b.x, y0: b.y, cols, rows, s: Array(cols * rows).fill(0) };
}
export const surfaceAt = (sf: Surface | null, x: number, y: number) => {
  if (!sf) return 0;
  const i = Math.floor((x - sf.x0) / sf.cell), j = Math.floor((y - sf.y0) / sf.cell);
  return i < 0 || j < 0 || i >= sf.cols || j >= sf.rows ? 0 : sf.s[j * sf.cols + i];
};
/**
 * Painted surface at a point, with smooth borders: the cells within two cells' distance vote,
 * nearer cells weighing more, and the surface with the most weight wins. A round stroke then has
 * a round edge rather than the staircase of its 25 mm cells. Points beyond the grid take the
 * nearest cells, so paint runs right up to the table edge.
 */
const SMOOTH_R = 2;
const votes: number[] = [], weights: number[] = [];
export function surfaceSmooth(sf: Surface | null, x: number, y: number): number {
  if (!sf) return 0;
  const gx = (x - sf.x0) / sf.cell - 0.5, gy = (y - sf.y0) / sf.cell - 0.5, i0 = Math.round(gx), j0 = Math.round(gy);
  const cols = sf.cols, rows = sf.rows, s = sf.s;
  // most points lie well inside one surface: all nearby cells alike
  const first = s[Math.max(0, Math.min(rows - 1, j0)) * cols + Math.max(0, Math.min(cols - 1, i0))];
  let alike = true;
  for (let j = j0 - SMOOTH_R; j <= j0 + SMOOTH_R && alike; j++) {
    const row = Math.max(0, Math.min(rows - 1, j)) * cols;
    for (let i = i0 - SMOOTH_R; i <= i0 + SMOOTH_R; i++) if (s[row + Math.max(0, Math.min(cols - 1, i))] !== first) { alike = false; break; }
  }
  if (alike) return first;
  votes.length = 0; weights.length = 0;
  for (let j = j0 - SMOOTH_R; j <= j0 + SMOOTH_R; j++) {
    const row = Math.max(0, Math.min(rows - 1, j)) * cols;
    for (let i = i0 - SMOOTH_R; i <= i0 + SMOOTH_R; i++) {
      const d2 = ((i - gx) ** 2 + (j - gy) ** 2) / (SMOOTH_R * SMOOTH_R);
      if (d2 >= 1) continue;
      const w = (1 - d2) ** 2, c = s[row + Math.max(0, Math.min(cols - 1, i))], k = votes.indexOf(c);
      if (k < 0) { votes.push(c); weights.push(w); } else weights[k] += w;
    }
  }
  let best = first, bw = -1;
  for (let k = 0; k < votes.length; k++) if (weights[k] > bw) { bw = weights[k]; best = votes[k]; }
  return best;
}
/**
 * Keeps the paint where it was when the table changed size or shape. Ground that is new to the table
 * (beyond the old grid, or off the old table when `wasOn` tells where that was) takes the table's main
 * surface, so a table filled with meadow stays filled with meadow when it grows.
 */
export function fitSurface(sf: Surface | null, table: Pt[], wasOn?: (x: number, y: number) => boolean): Surface {
  const fresh = makeSurface(table, sf?.cell ?? 25);
  if (!sf) return fresh;
  if (!wasOn && sf.x0 === fresh.x0 && sf.y0 === fresh.y0 && sf.cols === fresh.cols && sf.rows === fresh.rows) return sf;
  const inOld = (x: number, y: number) => x >= sf.x0 && y >= sf.y0 && x < sf.x0 + sf.cols * sf.cell && y < sf.y0 + sf.rows * sf.cell && (!wasOn || wasOn(x, y));
  const base = mainSurface(sf, wasOn);
  for (let j = 0; j < fresh.rows; j++) for (let i = 0; i < fresh.cols; i++) {
    const x = fresh.x0 + (i + 0.5) * fresh.cell, y = fresh.y0 + (j + 0.5) * fresh.cell;
    fresh.s[j * fresh.cols + i] = inOld(x, y) ? surfaceAt(sf, x, y) : base;
  }
  return fresh;
}
/** The surface covering most of the table (0 when most of it is bare); `on` limits the count to the table. */
export function mainSurface(sf: Surface, on?: (x: number, y: number) => boolean): number {
  const count = new Map<number, number>();
  for (let j = 0; j < sf.rows; j++) for (let i = 0; i < sf.cols; i++) {
    if (on && !on(sf.x0 + (i + 0.5) * sf.cell, sf.y0 + (j + 0.5) * sf.cell)) continue;
    const c = sf.s[j * sf.cols + i];
    count.set(c, (count.get(c) ?? 0) + 1);
  }
  let best = 0, n = 0;
  for (const [c, k] of count) if (k > n) { best = c; n = k; }
  return best;
}
/** Whether a cell centred at a point counts as on the table for paint (cells reaching over the edge do). */
export function paintReach(table: Pt[], holes: Hole[], cell = 25): (x: number, y: number) => boolean {
  const dist = edgeDistance(table, holes), reach = -cell * 0.72;
  return (x, y) => dist(x, y) > reach;
}
/** Paints (or with code 0 erases) a round patch, on the table only (cells that reach over the table edge count as on it). */
export function paint(sf: Surface, x: number, y: number, radius: number, code: number, onTable: (x: number, y: number) => boolean): void {
  const i0 = Math.max(0, Math.floor((x - radius - sf.x0) / sf.cell)), i1 = Math.min(sf.cols - 1, Math.floor((x + radius - sf.x0) / sf.cell));
  const j0 = Math.max(0, Math.floor((y - radius - sf.y0) / sf.cell)), j1 = Math.min(sf.rows - 1, Math.floor((y + radius - sf.y0) / sf.cell));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const cx = sf.x0 + (i + 0.5) * sf.cell, cy = sf.y0 + (j + 0.5) * sf.cell;
    if (Math.hypot(cx - x, cy - y) <= radius && onTable(cx, cy)) sf.s[j * sf.cols + i] = code;
  }
}
export const isBlank = (sf: Surface | null) => !sf || sf.s.every((v) => v === 0);
/** The whole table covered in one surface (code 0: the bare table, no paint at all). */
export function fillSurface(table: Pt[], code: number): Surface | null {
  if (!code) return null;
  const sf = makeSurface(table);
  sf.s.fill(code);
  return sf;
}
export const MAX_HEIGHT = 400;

export function makeTerrain(table: Pt[], cell = 50): Terrain {
  const b = bbox(table), cols = Math.ceil(b.w / cell) + 1, rows = Math.ceil(b.h / cell) + 1;
  return { cell, x0: b.x, y0: b.y, cols, rows, h: Array(cols * rows).fill(0) };
}
export const isFlat = (t: Terrain | null) => !t || t.h.every((v) => v < 0.5);

/** Height at any point (bilinear between grid points); 0 outside the grid. */
export function heightAt(t: Terrain | null, x: number, y: number): number {
  if (!t) return 0;
  const gx = (x - t.x0) / t.cell, gy = (y - t.y0) / t.cell;
  if (gx < 0 || gy < 0 || gx > t.cols - 1 || gy > t.rows - 1) return 0;
  const i = Math.min(t.cols - 2, Math.floor(gx)), j = Math.min(t.rows - 2, Math.floor(gy)), fx = gx - i, fy = gy - j;
  const at = (a: number, b: number) => t.h[b * t.cols + a];
  return at(i, j) * (1 - fx) * (1 - fy) + at(i + 1, j) * fx * (1 - fy) + at(i, j + 1) * (1 - fx) * fy + at(i + 1, j + 1) * fx * fy;
}

/** Adapts the grid when the table has changed size; the heights stay where they were. */
export function fitTerrain(t: Terrain | null, table: Pt[]): Terrain {
  const fresh = makeTerrain(table, t?.cell ?? 50);
  if (!t) return fresh;
  if (t.x0 === fresh.x0 && t.y0 === fresh.y0 && t.cols === fresh.cols && t.rows === fresh.rows) return t;
  for (let j = 0; j < fresh.rows; j++) for (let i = 0; i < fresh.cols; i++)
    fresh.h[j * fresh.cols + i] = heightAt(t, fresh.x0 + i * fresh.cell, fresh.y0 + j * fresh.cell);
  return fresh;
}

/** One brush stroke: raise, lower or smooth around (x, y), with a soft edge. */
export function sculpt(t: Terrain, x: number, y: number, radius: number, amount: number, brush: Brush, limit?: (x: number, y: number) => number): void {
  const i0 = Math.max(0, Math.floor((x - radius - t.x0) / t.cell)), i1 = Math.min(t.cols - 1, Math.ceil((x + radius - t.x0) / t.cell));
  const j0 = Math.max(0, Math.floor((y - radius - t.y0) / t.cell)), j1 = Math.min(t.rows - 1, Math.ceil((y + radius - t.y0) / t.cell));
  const before = brush === 'smooth' ? t.h.slice() : t.h;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const d = Math.hypot(t.x0 + i * t.cell - x, t.y0 + j * t.cell - y) / radius;
    if (d >= 1) continue;
    const w = (1 + Math.cos(Math.PI * d)) / 2, k = j * t.cols + i;
    if (brush === 'smooth') {
      let sum = 0, n = 0;
      for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1], [i, j]]) if (a >= 0 && b >= 0 && a < t.cols && b < t.rows) { sum += before[b * t.cols + a]; n++; }
      t.h[k] += (sum / n - t.h[k]) * w * Math.min(1, amount / 20);
    } else t.h[k] = Math.max(0, Math.min(MAX_HEIGHT, t.h[k] + (brush === 'raise' ? amount : -amount) * w));
    if (limit) t.h[k] = Math.min(t.h[k], limit(t.x0 + i * t.cell, t.y0 + j * t.cell));
  }
}

export interface TrackSample { x: number; y: number; z: number; heading: number; piece: number; tunnel: boolean }
/** Minimum cover above the track for it to count as a tunnel. */
export const TUNNEL_COVER = 60;

/** Points along all track, with whether they pass under the terrain. */
export function trackSamples(pieces: Placed[], t: Terrain | null, step = 20): TrackSample[] {
  const out: TrackSample[] = [];
  for (const p of pieces) {
    const r = (p.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    for (const route of C_TRACK[p.article].routes) {
      if (!route.to) continue;
      const pts = samplePath(route.start, route.segments, step), z0 = p.z?.[route.from] ?? 0, z1 = p.z?.[route.to] ?? z0, n = pts.length - 1 || 1;
      pts.forEach((q, i) => {
        const x = p.x + c * q.x - s * q.y, y = p.y + s * q.x + c * q.y, z = z0 + ((z1 - z0) * i) / n;
        out.push({ x, y, z, heading: q.heading + p.rot, piece: p.id, tunnel: heightAt(t, x, y) >= z + TUNNEL_COVER });
      });
    }
  }
  // Where the hill dips over a tunnel (a saddle between two peaks) the track stays inside:
  // a stretch with some cover counts as tunnel when there is deep cover both ahead and behind on the same line.
  if (t && out.some((s) => s.tunnel)) {
    const deep = out.filter((s) => s.tunnel);
    for (const s of out) {
      if (s.tunnel || heightAt(t, s.x, s.y) < s.z + DIP_COVER) continue;
      const h = (s.heading * Math.PI) / 180, ux = Math.cos(h), uy = Math.sin(h);
      let ahead = false, behind = false;
      for (const q of deep) {
        const dx = q.x - s.x, dy = q.y - s.y, along = dx * ux + dy * uy, across = Math.abs(-dx * uy + dy * ux);
        if (across > 30 || Math.abs(along) > DIP_SPAN) continue;
        if (along > 0) ahead = true; else behind = true;
        if (ahead && behind) break;
      }
      if (ahead && behind) s.tunnel = true;
    }
  }
  return out;
}
/**
 * Stretches of track inside a tunnel, each as a list of points along one route, running one
 * point out of the tunnel at each end so the lining reaches the portals.
 */
export function tunnelRuns(pieces: Placed[], t: Terrain | null, step = 20): TrackSample[][] {
  if (!t) return [];
  const all = trackSamples(pieces, t, step), runs: TrackSample[][] = [];
  // trackSamples lists each route's points in order; split them back into routes
  let route: TrackSample[] = [];
  const flush = () => {
    let cur: TrackSample[] | null = null;
    route.forEach((s, i) => {
      if (s.tunnel) {
        if (!cur) { cur = i > 0 ? [route[i - 1]] : []; runs.push(cur); }
        cur.push(s);
      } else if (cur) { cur.push(s); cur = null; }
    });
    route = [];
  };
  for (const s of all) {
    const last = route[route.length - 1];
    if (last && (last.piece !== s.piece || Math.hypot(last.x - s.x, last.y - s.y) > step * 1.6)) flush();
    route.push(s);
  }
  flush();
  return runs.filter((r) => r.length >= 2);
}
/** Cover that still counts as inside the hill, and how far a dip may stretch. */
const DIP_COVER = 12, DIP_SPAN = 400;
/** How far the cutting continues into a tunnel mouth (mm). */
const MOUTH_DEPTH = 32;

/** A tunnel mouth: on the boundary between open and covered track. `inward` points into the tunnel (degrees). */
export interface Portal { x: number; y: number; z: number; heading: number; inward: number }
export interface Tunnels { pieces: Set<number>; portals: Portal[]; length: number }
const portalAt = (out: TrackSample, inn: TrackSample): Portal => ({
  x: (out.x + inn.x) / 2, y: (out.y + inn.y) / 2, z: (out.z + inn.z) / 2, heading: out.heading,
  inward: (Math.atan2(inn.y - out.y, inn.x - out.x) * 180) / Math.PI,
});
/** Tunnels: which pieces lie (partly) under the terrain, where the mouths are and the total length. */
export function tunnels(pieces: Placed[], t: Terrain | null, step = 20): Tunnels {
  const out: Tunnels = { pieces: new Set(), portals: [], length: 0 };
  if (isFlat(t)) return out;
  const samples = trackSamples(pieces, t, step);
  samples.forEach((s, i) => {
    if (s.tunnel) { out.pieces.add(s.piece); out.length += step; }
    const prev = samples[i - 1];
    if (prev && prev.piece === s.piece && prev.tunnel !== s.tunnel && Math.hypot(prev.x - s.x, prev.y - s.y) < step * 1.6) out.portals.push(s.tunnel ? portalAt(prev, s) : portalAt(s, prev));
  });
  // a tunnel starting exactly at a joint: the first point of a piece is inside, the joining piece is outside
  const ends = samples.filter((s, i) => s.tunnel && (samples[i - 1]?.piece !== s.piece || samples[i + 1]?.piece !== s.piece));
  for (const e of ends) {
    const outside = samples.find((q) => q.piece !== e.piece && !q.tunnel && Math.hypot(q.x - e.x, q.y - e.y) < step * 1.2);
    const inside = samples.some((q) => q.piece !== e.piece && q.tunnel && Math.hypot(q.x - e.x, q.y - e.y) < 3);
    if (outside && !inside && !out.portals.some((q) => Math.hypot(q.x - e.x, q.y - e.y) < step * 1.5)) out.portals.push(portalAt(outside, e));
  }
  return out;
}

/**
 * Terrain height as shown: beside open track it is cut down to track level so the train runs
 * clear; above a tunnel it stays.
 */
export function shownHeight(t: Terrain, x: number, y: number, samples: TrackSample[], reach = 62): number {
  const h0 = heightAt(t, x, y);
  if (h0 < 0.5) return 0;
  // the cutting beside open track stops at the tunnel mouth: closer to covered track, the mountain stays whole
  // (it reaches a little way in, so the slope rises behind the dark opening rather than across it)
  let h = h0, dOpen = Infinity, dTunnel = Infinity;
  for (const s of samples) {
    if (Math.abs(s.x - x) > reach || Math.abs(s.y - y) > reach) continue;
    const d = Math.hypot(s.x - x, s.y - y);
    if (s.tunnel) dTunnel = Math.min(dTunnel, d);
    else { dOpen = Math.min(dOpen, d); if (d < reach) h = Math.min(h, s.z + Math.max(0, d - 34) * 2.2); }
  }
  return dOpen < dTunnel + MOUTH_DEPTH ? h : h0;
}
