// Landscaping in the 3D view (Table tab): draw forests, villages, lakes, rivers and roads point by
// point on the ground, and select, move, rotate and delete objects and areas, as on the plan.
import { type Area, AREAS, kindOf, outlineOf, snapPlatform, widthOf } from '../scenery.ts';
import { type Pt } from '../table.ts';
import { heightAt } from '../terrain.ts';
import { type Marks3D } from '../view3d.ts';
import { app, snapshot } from './context.ts';
import { followRoad, joinRoadEnds, snapRoadEnd } from '../roads.ts';
import { holds } from './in-hand.ts';
import { finishArea } from './landscape.ts';
import { render } from './plan.ts';
import { save, state } from './state.ts';

const ACCENT = '#c2553a', PAPER = '#fbfaf5';
/** How close (screen pixels) the pointer must be to a point to grab it or close the shape. */
const GRAB_PX = 14;

type Drag =
  | { kind: 'object'; id: number; dx: number; dy: number; at: { x: number; y: number; rot: number; w?: number } | null; x: number; y: number }
  | { kind: 'area'; id: number; from: Pt; to: Pt; x: number; y: number; moved: boolean }
  /** a point being dragged; `add`: a new one, going in at place i */
  | { kind: 'point'; id: number; i: number; to: Pt | null; add?: Pt };
/** The point pressed last, for a double click. */
let lastPoint = { id: -1, i: -1, t: 0 };
let drag: Drag | null = null;
export const draggingLand3d = () => drag != null;
export function stopLand3d() { drag = null; }
holds({
  undo: () => {
    const d = drag;
    if (!d) return false;
    drag = null;
    app.v3?.setMarks(landMarks3d());
    return d.kind === 'point' ? !!d.to || !!d.add : d.kind === 'area' ? d.moved : !!d.at;
  },
});

const ground = (x: number, y: number) => heightAt(state.terrain ?? null, x, y) + 2;
const lift = (pts: Pt[]) => pts.map((q) => ({ x: q.x, y: q.y, z: ground(q.x, q.y) }));
/** A ring around an object: its rectangle, or a circle for a round one. */
function ring(it: { kind: string; x: number; y: number; rot: number; w?: number }): Pt[] {
  const k = kindOf(it.kind);
  if (!k) return [];
  if (k.shape === 'round') return Array.from({ length: 24 }, (_, i) => ({ x: it.x + (k.w / 2 + 6) * Math.cos((i * Math.PI) / 12), y: it.y + (k.w / 2 + 6) * Math.sin((i * Math.PI) / 12) }));
  const r = (it.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), w = widthOf(it) / 2 + 6, d = k.d / 2 + 6;
  return [[-w, -d], [w, -d], [w, d], [-w, d]].map(([u, v]) => ({ x: it.x + c * u - s * v, y: it.y + s * u + c * v }));
}
/** The points of an area as they are being dragged. */
function areaPts(a: Area): Pt[] {
  if (drag?.kind === 'area' && drag.id === a.id && drag.moved) { const dx = drag.to.x - drag.from.x, dy = drag.to.y - drag.from.y; return a.pts.map((q) => ({ x: q.x + dx, y: q.y + dy })); }
  if (drag?.kind === 'point' && drag.id === a.id && drag.add) return [...a.pts.slice(0, drag.i), drag.to ?? drag.add, ...a.pts.slice(drag.i)];
  if (drag?.kind === 'point' && drag.id === a.id && drag.to) { const { i: at, to } = drag; return a.pts.map((q, i) => (i === at ? to : q)); }
  return a.pts;
}

/** Halfway between each pair of points, on the shape itself: drag one to add a point there. */
function middles(a: Area, pts = a.pts): Pt[] {
  const closed = !AREAS[a.kind].line, n = pts.length, shape = outlineOf({ ...a, pts });
  return Array.from({ length: closed ? n : n - 1 }, (_, i) => (a.round && shape[i * 8 + 4]) || { x: (pts[i].x + pts[(i + 1) % n].x) / 2, y: (pts[i].y + pts[(i + 1) % n].y) / 2 });
}

/** Everything drawn over the 3D layout while landscaping. */
export function landMarks3d(): Marks3D {
  const bands: NonNullable<Marks3D['bands']> = [], dots: NonNullable<Marks3D['dots']> = [];
  // the shape being drawn, point by point
  const t = app.areaTool;
  if (t?.pts.length) {
    const def = AREAS[t.kind];
    if (t.pts.length > 1) bands.push({ pts: lift(t.pts), colour: def.line ? def.colour : ACCENT, width: def.line ? def.width : 10, opacity: 0.75 });
    t.pts.forEach((q, i) => dots.push({ x: q.x, y: q.y, z: ground(q.x, q.y), colour: ACCENT, fill: i === t.pts.length - 1 || (i === 0 && !def.line) ? ACCENT : PAPER, px: i === 0 && !def.line ? 18 : 14 }));
  }
  // the selected area, with its points to drag
  const a = state.areas.find((x) => x.id === app.selArea);
  if (a) {
    const def = AREAS[a.kind], pts = areaPts(a), shape = outlineOf({ ...a, pts });
    bands.push({ pts: lift(shape), colour: ACCENT, width: def.line ? (a.width ?? def.width) + 12 : 10, opacity: def.line ? 0.35 : 0.85, closed: !def.line });
    if (!drag) for (const q of middles(a)) dots.push({ x: q.x, y: q.y, z: ground(q.x, q.y), colour: ACCENT, fill: PAPER, px: 11 });
    for (const q of pts) dots.push({ x: q.x, y: q.y, z: ground(q.x, q.y), colour: PAPER, fill: ACCENT, px: 14 });
  }
  // the selected object, or the object being moved
  const od = drag?.kind === 'object' ? drag : null, it = state.scenery.find((x) => x.id === (od ? od.id : app.selScenery));
  if (it) bands.push({ pts: lift(ring(od?.at ? { ...it, ...od.at } : it)), colour: ACCENT, width: 6, opacity: 0.95, closed: true });
  return { bands, dots };
}

const inPoly = (p: Pt, poly: Pt[]) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
};
const toSegment = (p: Pt, a: Pt, b: Pt) => {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
};
/** The object under a point of the ground, if any (the smallest, when they overlap). */
function objectAt(w: Pt) {
  return state.scenery.filter((it) => {
    const k = kindOf(it.kind);
    if (!k) return false;
    if (k.shape === 'round') return Math.hypot(w.x - it.x, w.y - it.y) <= k.w / 2 + 6;
    const r = (-it.rot * Math.PI) / 180, dx = w.x - it.x, dy = w.y - it.y;
    const u = dx * Math.cos(r) - dy * Math.sin(r), v = dx * Math.sin(r) + dy * Math.cos(r);
    return Math.abs(u) <= widthOf(it) / 2 + 6 && Math.abs(v) <= k.d / 2 + 6;
  }).sort((a, b) => widthOf(a) - widthOf(b))[0];
}
/** The area or line under a point: roads and rivers first, then the smallest area. */
function areaAt(w: Pt) {
  const size = (a: Area) => { const xs = a.pts.map((q) => q.x), ys = a.pts.map((q) => q.y); return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)); };
  return state.areas.filter((a) => {
    const def = AREAS[a.kind], shape = outlineOf(a);
    if (def.line) return shape.some((q, i) => i > 0 && toSegment(w, shape[i - 1], q) <= (a.width ?? def.width) / 2 + 8);
    return inPoly(w, shape);
  }).sort((a, b) => Number(AREAS[b.kind].line) - Number(AREAS[a.kind].line) || size(a) - size(b))[0];
}

/** Pointer events from the 3D view while the Table tab is open. */
export function onLandPointer(phase: 'down' | 'move' | 'up' | 'click', e: PointerEvent): boolean {
  const v = app.v3;
  if (!v) return false;
  const near = (q: Pt) => { const s = v.screenOf(q.x, q.y, ground(q.x, q.y)); return Math.hypot(s.x - e.clientX, s.y - e.clientY); };
  if (phase === 'click') {
    const t = app.areaTool;
    if (t) {
      // drawing an area: each click on the ground adds a point; the last (or the first) point again finishes it
      const min = AREAS[t.kind].line ? 2 : 3, last = t.pts[t.pts.length - 1];
      if (t.pts.length >= min && ((last && near(last) < GRAB_PX) || (!AREAS[t.kind].line && near(t.pts[0]) < GRAB_PX))) { finishArea(); return true; }
      const w = v.planAt(e.clientX, e.clientY);
      if (!w || (last && near(last) < GRAB_PX)) return true;
      t.pts.push({ x: Math.round(w.x), y: Math.round(w.y) }); t.undone = [];
      render();
      return true;
    }
    // a click on the bare ground clears the selection
    if (app.selScenery != null || app.selArea != null) { app.selScenery = null; app.selArea = null; app.note = ''; render(); }
    return false;
  }
  if (phase === 'down') {
    if (app.areaTool) return false; // clicks add points; a drag turns the camera
    // a point of the selected area: drag it to reshape the area
    const a = state.areas.find((x) => x.id === app.selArea);
    const i = a ? a.pts.map((q, k) => ({ k, d: near(q) })).filter((q) => q.d < GRAB_PX).sort((p, q) => p.d - q.d)[0]?.k : undefined;
    if (a && i != null) {
      // a double click on a point removes it
      const now = performance.now(), again = lastPoint.id === a.id && lastPoint.i === i && now - lastPoint.t < 400;
      lastPoint = again ? { id: -1, i: -1, t: 0 } : { id: a.id, i, t: now };
      if (again && a.pts.length > (AREAS[a.kind].line ? 2 : 3)) { snapshot(); a.pts.splice(i, 1); save(); render(); return true; }
      drag = { kind: 'point', id: a.id, i, to: null };
      return true;
    }
    // a small dot between two points: a new point there
    const mids = a ? middles(a) : [], m = mids.map((q, k) => ({ k, d: near(q) })).filter((q) => q.d < 11).sort((p, q) => p.d - q.d)[0]?.k;
    if (a && m != null) { drag = { kind: 'point', id: a.id, i: m + 1, to: null, add: { x: Math.round(mids[m].x), y: Math.round(mids[m].y) } }; app.v3?.setMarks(landMarks3d()); return true; }
    const hit = v.planAt(e.clientX, e.clientY);
    if (!hit) return false;
    const it = objectAt(hit);
    if (it) {
      app.selScenery = it.id; app.selArea = null; app.note = '';
      drag = { kind: 'object', id: it.id, dx: it.x - hit.x, dy: it.y - hit.y, at: null, x: e.clientX, y: e.clientY };
      render();
      return true;
    }
    const ar = areaAt(hit);
    if (ar) {
      app.selArea = ar.id; app.selScenery = null; app.note = '';
      drag = { kind: 'area', id: ar.id, from: hit, to: hit, x: e.clientX, y: e.clientY, moved: false };
      render();
      return true;
    }
    return false; // the ground: the camera turns
  }
  const d = drag;
  if (!d) return false;
  if (phase === 'move') {
    const w = v.planAt(e.clientX, e.clientY);
    if (!w) return true;
    if (d.kind === 'point') {
      const a = state.areas.find((x) => x.id === d.id);
      d.to = { x: Math.round(w.x), y: Math.round(w.y) };
      // the end of a road takes hold of another road close by
      if (a?.kind === 'road' && !d.add && (d.i === 0 || d.i === a.pts.length - 1)) d.to = snapRoadEnd(d.to, state.areas, a.id);
    }
    else if (d.kind === 'object') {
      const it = state.scenery.find((x) => x.id === d.id);
      if (!it || (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4 && !d.at)) return true;
      d.at = snapPlatform(it.kind, w, state.pieces) ?? { x: Math.round(w.x + d.dx), y: Math.round(w.y + d.dy), rot: it.rot };
    } else {
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return true;
      d.moved = true; d.to = w;
    }
    app.v3?.setMarks(landMarks3d());
    return true;
  }
  // phase === 'up': the change is made only now, so the layout is rebuilt once
  drag = null;
  if (d.kind === 'object') {
    const it = state.scenery.find((x) => x.id === d.id);
    if (it && d.at) { snapshot(); Object.assign(it, d.at); save(); }
  } else if (d.kind === 'area' && d.moved) {
    const a = state.areas.find((x) => x.id === d.id), dx = d.to.x - d.from.x, dy = d.to.y - d.from.y;
    if (a) {
      snapshot();
      const before = { ...a, pts: a.pts };
      a.pts = a.pts.map((q) => ({ x: Math.round(q.x + dx), y: Math.round(q.y + dy) }));
      if (a.kind === 'road') { a.pts = joinRoadEnds(a.pts, state.areas, a.id); followRoad(before, state.areas); }
      save();
    }
  } else if (d.kind === 'point' && (d.to || d.add)) {
    const a = state.areas.find((x) => x.id === d.id);
    if (a) {
      snapshot();
      const before = { ...a, pts: a.pts.slice() };
      if (d.add) a.pts.splice(d.i, 0, d.to ?? d.add); else a.pts[d.i] = d.to!;
      followRoad(before, state.areas);
      save();
    }
  }
  render();
  return true;
}

/** The hint line in the 3D view while landscaping. */
export function landHint3d(): string {
  if (app.areaTool) return `click the ground: add a point · click the ${AREAS[app.areaTool.kind].line ? 'last' : 'first or last'} point or press Enter: finish · Esc: cancel · drag: rotate`;
  if (app.selArea != null) return 'drag a dot: reshape · drag a small dot: add a point · double-click a dot: remove it · drag inside: move · Del: delete · Esc: done';
  return 'drag a house, tree or area: move · Q/E: rotate · Del: delete · drag the ground: rotate · right-drag: pan · scroll: zoom';
}
