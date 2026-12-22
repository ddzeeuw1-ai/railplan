// Scenery: loose objects beside the track (trees, buildings). Generic H0-sized models, built
// procedurally in 3D (scenery3d.ts); not copies of any brand's kits.
import { worldSamples, type Placed } from './layout.ts';
import { C_TRACK } from './c-track.ts';
import { trackSamples } from './terrain.ts';
import { bbox, clearOf, distToSegment, pointInPolygon, type Hole, type Pt } from './table.ts';

export interface SceneryKind { id: string; name: string; group: 'tree' | 'building' | 'platform'; shape: 'round' | 'rect'; w: number; d: number; height: number; colour: string }
export const SCENERY: SceneryKind[] = [
  { id: 'deciduous', name: 'Deciduous tree', group: 'tree', shape: 'round', w: 70, d: 70, height: 110, colour: '#5f9a4e' },
  { id: 'conifer', name: 'Conifer', group: 'tree', shape: 'round', w: 46, d: 46, height: 130, colour: '#2f6b47' },
  { id: 'birch', name: 'Birch', group: 'tree', shape: 'round', w: 50, d: 50, height: 125, colour: '#8fb05a' },
  { id: 'poplar', name: 'Poplar', group: 'tree', shape: 'round', w: 36, d: 36, height: 175, colour: '#4f7f3c' },
  { id: 'shrub', name: 'Shrub', group: 'tree', shape: 'round', w: 34, d: 34, height: 30, colour: '#7fae5a' },
  { id: 'house', name: 'House', group: 'building', shape: 'rect', w: 110, d: 80, height: 70, colour: '#c9a27a' },
  { id: 'shed', name: 'Shed', group: 'building', shape: 'rect', w: 70, d: 50, height: 40, colour: '#a8825f' },
  { id: 'station', name: 'Station building', group: 'building', shape: 'rect', w: 240, d: 90, height: 80, colour: '#c2553a' },
  { id: 'platform', name: 'Platform', group: 'platform', shape: 'rect', w: 188.3, d: 50, height: 12, colour: '#b9b4a6' },
  { id: 'platform-canopy', name: 'Platform with canopy', group: 'platform', shape: 'rect', w: 188.3, d: 50, height: 75, colour: '#b9b4a6' },
  { id: 'platform-end', name: 'Platform end (ramp)', group: 'platform', shape: 'rect', w: 94.2, d: 50, height: 12, colour: '#a39d8d' },
  { id: 'warehouse', name: 'Warehouse', group: 'building', shape: 'rect', w: 200, d: 120, height: 75, colour: '#8f9aa3' },
];
export const kindOf = (id: string) => SCENERY.find((k) => k.id === id);

export interface SceneryItem { id: number; kind: string; x: number; y: number; rot: number; /** a different length, for a platform snapped beside a track piece */ w?: number; /** laid with a generated layout, so replaced when another proposal is chosen */ fromProposal?: boolean }
/** Length of the object along its own axis. */
export const widthOf = (item: { kind: string; w?: number }) => item.w ?? kindOf(item.kind)?.w ?? 0;

/** Clearance needed beside the track centre line (half the roadbed plus room for the train). */
export const TRACK_CLEARANCE = 28;

/** Points on the object's outline, in table coordinates. */
export function outline(item: SceneryItem): Pt[] {
  const k = kindOf(item.kind);
  if (!k) return [];
  if (k.shape === 'round') return Array.from({ length: 12 }, (_, i) => ({ x: item.x + (k.w / 2) * Math.cos((i * Math.PI) / 6), y: item.y + (k.w / 2) * Math.sin((i * Math.PI) / 6) }));
  const r = (item.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), out: Pt[] = [];
  const n = 5, w = widthOf(item);
  for (let i = 0; i < n; i++) {
    const t = i / n - 0.5;
    for (const [u, v] of [[t * w, -k.d / 2], [w / 2, t * k.d], [-t * w, k.d / 2], [-w / 2, -t * k.d]]) out.push({ x: item.x + c * u - s * v, y: item.y + s * u + c * v });
  }
  return out;
}

/** Objects that stand too close to the track or fall off the table. */
export function sceneryProblems(items: SceneryItem[], pieces: Placed[], table: Pt[], holes: Hole[]): { track: Set<number>; outside: Set<number> } {
  const track = new Set<number>(), outside = new Set<number>();
  const samples = pieces.flatMap(worldSamples);
  for (const item of items) {
    const k = kindOf(item.kind);
    if (!k) continue;
    const pts = [...outline(item), { x: item.x, y: item.y }], reach = Math.max(widthOf(item), k.d) / 2 + TRACK_CLEARANCE;
    const near = samples.filter((q) => Math.abs(q.x - item.x) < reach && Math.abs(q.y - item.y) < reach);
    if (near.some((q) => pts.some((p) => Math.hypot(p.x - q.x, p.y - q.y) < TRACK_CLEARANCE))) track.add(item.id);
    if (pts.some((p) => !clearOf(p, table, holes, 0))) outside.add(item.id);
  }
  return { track, outside };
}

export const sceneryCounts = (items: SceneryItem[]) => {
  const m = new Map<string, number>();
  for (const i of items) m.set(i.kind, (m.get(i.kind) ?? 0) + 1);
  return m;
};

// ---- Platforms: modules that snap beside a straight track piece ----
/** Distance from the track centre line to the platform edge. */
export const PLATFORM_EDGE = TRACK_CLEARANCE + 1;
/** Spot for a platform module beside the nearest straight track piece, on the cursor's side. */
export function snapPlatform(kind: string, at: Pt, pieces: Placed[], reach = 110): { x: number; y: number; rot: number; w: number } | null {
  const k = kindOf(kind);
  if (!k || k.group !== 'platform') return null;
  let best: { x: number; y: number; rot: number; w: number } | null = null, bd = reach;
  for (const p of pieces) {
    const def = C_TRACK[p.article];
    if (def.category !== 'straight') continue;
    const len = def.routes[0].length, r = (p.rot * Math.PI) / 180, ux = Math.cos(r), uy = Math.sin(r);
    const dx = at.x - p.x, dy = at.y - p.y, along = dx * ux + dy * uy, side = -dx * uy + dy * ux;
    if (along < -20 || along > len + 20 || Math.abs(side) > bd) continue;
    bd = Math.abs(side);
    const off = (PLATFORM_EDGE + k.d / 2) * (side >= 0 ? 1 : -1);
    // a platform end keeps its own length and slides to the nearest end
    const w = kind === 'platform-end' ? Math.min(k.w, len) : len, mid = kind === 'platform-end' ? (along < len / 2 ? w / 2 : len - w / 2) : len / 2;
    best = { x: p.x + ux * mid - uy * off, y: p.y + uy * mid + ux * off, rot: (((p.rot + (side >= 0 ? 0 : 180)) % 360) + 360) % 360, w };
  }
  return best;
}

/**
 * Platform modules beside the straight pieces of a run of track, on one side as seen travelling along
 * the run (each link entered at `entry`). Curves, turnouts and other pieces get none.
 */
export function platformsBeside(pieces: Placed[], run: { id: number; entry: string }[], side: 'left' | 'right'): { x: number; y: number; rot: number; w: number }[] {
  const out: { x: number; y: number; rot: number; w: number }[] = [];
  for (const l of run) {
    const p = pieces.find((q) => q.id === l.id), def = p && C_TRACK[p.article];
    if (!p || !def || def.category !== 'straight') continue;
    const route = def.routes[0], k = (side === 'left') === (l.entry === route.from) ? 1 : -1;
    const r = (p.rot * Math.PI) / 180, half = route.length / 2;
    const at = { x: p.x + Math.cos(r) * half - Math.sin(r) * 60 * k, y: p.y + Math.sin(r) * half + Math.cos(r) * 60 * k };
    const sn = snapPlatform('platform', at, [p]);
    if (sn) out.push(sn);
  }
  return out;
}

// ---- Areas and lines: forest, village, lake, river, road ----
export type AreaKind = 'forest' | 'village' | 'lake' | 'river' | 'road';
export interface Area { id: number; kind: AreaKind; pts: Pt[]; width?: number; /** smooth curves through the points instead of corners */ round?: boolean; /** forest or village: how densely it is filled (1: normal) */ density?: number; /** a road that goes over hills instead of through them */ climb?: boolean }

/** Smooth curve through the points (centripetal Catmull-Rom), as a dense polyline. */
export function smooth(pts: Pt[], closed: boolean, per = 8): Pt[] {
  const n = pts.length;
  if (n < (closed ? 3 : 2)) return pts.slice();
  const at = (i: number) => (closed ? pts[((i % n) + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  const out: Pt[] = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const t01 = Math.pow(Math.hypot(p1.x - p0.x, p1.y - p0.y), 0.5) || 1, t12 = Math.pow(Math.hypot(p2.x - p1.x, p2.y - p1.y), 0.5) || 1, t23 = Math.pow(Math.hypot(p3.x - p2.x, p3.y - p2.y), 0.5) || 1;
    // tangents at p1 and p2 (Barry-Goldman form, scaled to the segment)
    const m1 = { x: (p2.x - p1.x + t12 * ((p1.x - p0.x) / t01 - (p2.x - p0.x) / (t01 + t12))), y: (p2.y - p1.y + t12 * ((p1.y - p0.y) / t01 - (p2.y - p0.y) / (t01 + t12))) };
    const m2 = { x: (p2.x - p1.x + t12 * ((p3.x - p2.x) / t23 - (p3.x - p1.x) / (t12 + t23))), y: (p2.y - p1.y + t12 * ((p3.y - p2.y) / t23 - (p3.y - p1.y) / (t12 + t23))) };
    for (let k = 0; k < per; k++) {
      const u = k / per, u2 = u * u, u3 = u2 * u;
      const a = 2 * u3 - 3 * u2 + 1, b = u3 - 2 * u2 + u, c = -2 * u3 + 3 * u2, d = u3 - u2;
      out.push({ x: a * p1.x + b * m1.x + c * p2.x + d * m2.x, y: a * p1.y + b * m1.y + c * p2.y + d * m2.y });
    }
  }
  if (!closed) out.push(pts[n - 1]);
  return out;
}
/** The outline as drawn: smoothed when the area has round corners. */
export const outlineOf = (a: Area): Pt[] => (a.round ? smooth(a.pts, !AREAS[a.kind].line) : a.pts);
/** A ready-made shape around a point, for dropping an area or line from the list. */
export function defaultArea(kind: AreaKind, at: Pt): Pt[] {
  const r = (dx: number, dy: number) => ({ x: Math.round(at.x + dx), y: Math.round(at.y + dy) });
  if (kind === 'river') return [r(-320, -60), r(-110, 50), r(110, -50), r(320, 60)];
  if (kind === 'road') return [r(-300, 0), r(0, 0), r(300, 0)];
  const [rx, ry] = kind === 'lake' ? [160, 110] : kind === 'village' ? [210, 150] : [240, 170];
  return Array.from({ length: 7 }, (_, i) => { const a = (i / 7) * Math.PI * 2, w = 1 + 0.12 * Math.sin(i * 2.3); return r(Math.cos(a) * rx * w, Math.sin(a) * ry * w); });
}
export const AREAS: Record<AreaKind, { name: string; line: boolean; width: number; colour: string; hint: string }> = {
  forest: { name: 'Forest', line: false, width: 0, colour: '#5f9a4e', hint: 'area with trees' },
  village: { name: 'Village', line: false, width: 0, colour: '#c9a27a', hint: 'area with houses' },
  lake: { name: 'Lake', line: false, width: 0, colour: '#6fa8c9', hint: 'water area' },
  river: { name: 'River', line: true, width: 70, colour: '#6fa8c9', hint: 'line, 70 mm wide' },
  road: { name: 'Road', line: true, width: 45, colour: '#8d8f92', hint: 'line, 45 mm wide' },
};
const rand = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

const EVERYWHERE: Pt[] = [{ x: -1e6, y: -1e6 }, { x: 1e6, y: -1e6 }, { x: 1e6, y: 1e6 }, { x: -1e6, y: 1e6 }];
/** How densely a forest or village can be filled: 1 is normal, 2 twice as many trees or houses. */
export const DENSITY = { min: 0.25, max: 2.5 };

/**
 * The trees or houses that fill a forest or village; they keep clear of the track and of roads,
 * rivers and lakes (`others`, the table's other areas) and stay on the table, and are the same every time.
 */
export function populate(area: Area, pieces: Placed[], holes: Hole[] = [], others: Area[] = [], table: Pt[] = EVERYWHERE): SceneryItem[] {
  if (area.kind !== 'forest' && area.kind !== 'village') return [];
  if (area.pts.length < 3) return [];
  const shape = outlineOf(area);
  const b = bbox(shape), rnd = rand(area.id * 7919 + 13), out: SceneryItem[] = [];
  const samples = pieces.flatMap(worldSamples).filter((q) => q.x > b.x - 150 && q.x < b.x + b.w + 150 && q.y > b.y - 150 && q.y < b.y + b.h + 150);
  const step = (area.kind === 'forest' ? 62 : 170) / Math.sqrt(Math.max(DENSITY.min, Math.min(DENSITY.max, area.density ?? 1)));
  const near = (a: Area) => { const ab = bbox(a.pts), m = (a.width ?? AREAS[a.kind].width) / 2 + 200; return ab.x < b.x + b.w + m && b.x < ab.x + ab.w + m && ab.y < b.y + b.h + m && b.y < ab.y + ab.h + m; };
  const lines = groundLines(others.filter((a) => a.id !== area.id && AREAS[a.kind].line && near(a)));
  const lakes = others.filter((a) => a.id !== area.id && a.kind === 'lake' && a.pts.length > 2 && near(a)).map(outlineOf);
  const wet = (p: Pt) => onGroundLine(lines, p.x, p.y, 6) || lakes.some((l) => pointInPolygon(p, l));
  for (let y = b.y + step / 2; y < b.y + b.h; y += step) for (let x = b.x + step / 2; x < b.x + b.w; x += step) {
    const r1 = rnd(), r2 = rnd(), r3 = rnd(), r4 = rnd();
    const kind = area.kind === 'forest' ? (r3 < 0.42 ? 'deciduous' : r3 < 0.52 ? 'birch' : r3 < 0.86 ? 'conifer' : 'shrub') : r3 < 0.7 ? 'house' : 'shed';
    const item: SceneryItem = { id: -(area.id * 100000 + out.length + 1), kind, x: Math.round(x + (r1 - 0.5) * step * 0.7), y: Math.round(y + (r2 - 0.5) * step * 0.7), rot: area.kind === 'forest' ? 0 : r4 < 0.5 ? 0 : 90 };
    const pts = [...outline(item), { x: item.x, y: item.y }];
    if (!pts.every((p) => pointInPolygon(p, shape) && clearOf(p, table, holes, 0))) continue;
    if (samples.some((q) => pts.some((p) => Math.hypot(p.x - q.x, p.y - q.y) < TRACK_CLEARANCE + 8))) continue;
    if (pts.some(wet)) continue;
    // houses keep a garden's width apart: two jittered neighbours could stand inside each other
    if (area.kind === 'village') {
      const bb = bbox(outline(item)), gap = 12;
      if (out.some((o) => { const ob = bbox(outline(o)); return bb.x < ob.x + ob.w + gap && ob.x < bb.x + bb.w + gap && bb.y < ob.y + ob.h + gap && ob.y < bb.y + bb.h + gap; })) continue;
    }
    out.push(item);
  }
  return out;
}

export interface Crossing { x: number; y: number; z: number; heading: number; kind: 'bridge' | 'level'; span: number }
/** A road or river as points along its middle (every 8 mm), with half its width and the ground height there. */
export interface GroundLine { x: number; y: number; z: number; half: number }
export function groundLines(areas: Area[], ground: (x: number, y: number) => number = () => 0): GroundLine[] {
  const out: GroundLine[] = [];
  for (const a of areas) {
    if (a.kind !== 'road' && a.kind !== 'river') continue;
    const line = outlineOf(a), half = (a.width ?? AREAS[a.kind].width) / 2;
    for (let i = 1; i < line.length; i++) {
      const p = line[i - 1], q = line[i], n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 8));
      for (let k = i === 1 ? 0 : 1; k <= n; k++) { const x = p.x + ((q.x - p.x) * k) / n, y = p.y + ((q.y - p.y) * k) / n; out.push({ x, y, z: ground(x, y), half }); }
    }
  }
  return out;
}
/** Whether a point lies on (or within `pad` of) a road or river. */
export const onGroundLine = (lines: GroundLine[], x: number, y: number, pad = 0) => lines.some((l) => Math.abs(l.x - x) < l.half + pad + 8 && Math.abs(l.y - y) < l.half + pad + 8 && Math.hypot(l.x - x, l.y - y) < l.half + pad);

/** Track higher than this above the ground passes over a road or river on a raised bridge, not at ground level. */
export const RAISED_OVER = 20;
/**
 * Where the track crosses a river, lake or road at ground level: a low bridge over water, a level
 * crossing over a road. Raised track passes over on its own bridge (see supports.ts), so it is left out.
 */
export function crossings(areas: Area[], pieces: Placed[], ground: (x: number, y: number) => number = () => 0): Crossing[] {
  const low = trackSamples(pieces, null, 10).filter((s) => s.z - ground(s.x, s.y) < RAISED_OVER);
  const out: Crossing[] = [];
  for (const a of areas) {
    if (a.kind === 'forest' || a.kind === 'village') continue;
    const def = AREAS[a.kind], half = (a.width ?? def.width) / 2;
    const shape = outlineOf(a);
    const inside = (p: Pt) => def.line ? shape.some((q, i) => i > 0 && distToSegment(p, shape[i - 1], q) < half) : shape.length > 2 && pointInPolygon(p, shape);
    let run: { x: number; y: number; z: number; heading: number; piece: number }[] = [];
    const flush = () => { if (run.length) { const m = run[Math.floor(run.length / 2)]; out.push({ x: m.x, y: m.y, z: m.z, heading: m.heading, kind: a.kind === 'road' ? 'level' : 'bridge', span: Math.hypot(run[0].x - run[run.length - 1].x, run[0].y - run[run.length - 1].y) + 30 }); run = []; } };
    for (const s of low) {
      const prev = run[run.length - 1];
      if (prev && Math.hypot(prev.x - s.x, prev.y - s.y) > 30) flush();
      if (inside(s)) run.push(s); else flush();
    }
    flush();
  }
  // one mark per crossing, even when it falls over a joint between two pieces
  // (the track beside it, of a double line, is a crossing of its own)
  const across = (c: Crossing, d: Crossing) => { const h = (c.heading * Math.PI) / 180; return Math.abs((d.y - c.y) * Math.cos(h) - (d.x - c.x) * Math.sin(h)); };
  return out.filter((c, i) => !out.some((d, j) => j < i && d.kind === c.kind && Math.hypot(c.x - d.x, c.y - d.y) < 90 && across(c, d) < 25));
}
