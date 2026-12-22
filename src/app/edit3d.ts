// Editing the track in the 3D view: select, move, lay and replace track, drag A and B, and place and move platforms,
// with the mouse on the 3D layout. The commands are the same as on the plan; only the pointing is different.
import { drawPath } from '../draw.ts';
import { type Placed, snapGroup, type WorldConn, worldConnectors } from '../layout.ts';
import { kindOf, snapPlatform, widthOf } from '../scenery.ts';
import { type Pt } from '../table.ts';
import { type Marks3D } from '../view3d.ts';
import { routeSamples } from '../supports.ts';
import { app, changed, sel, snapshot } from './context.ts';
import { holds } from './in-hand.ts';
import { onRailPointer, railButtons3d } from './rail-buttons.ts';
import { dragEnd, remaining, selChain } from './editing.ts';
import { addTracksBeside, commitGhost, drawCurve, turnoutInto } from './ghost.ts';
import { setPane } from './panels.ts';
import { drawShape, freeNote, noteKeys, shapedGhost, whileDrawing } from './draw-keys.ts';
import { draggingLand3d, landHint3d, landMarks3d, onLandPointer, stopLand3d } from './edit3d-land.ts';
import { boxOn, hideBox, selectInBox, showBox } from './select-box.ts';
import { render, toWorld } from './plan.ts';
import { $, save, state, svg, ui } from './state.ts';

const ACCENT = '#c2553a', INK = '#1d2a35', PAPER = '#fbfaf5';
/** How close (screen pixels) the pointer must be to an open end or to A/B to grab it. */
const GRAB_PX = 16;

type Drag3 =
  | { kind: 'move'; z: number; from: Pt; to: Pt; moved: boolean; x: number; y: number }
  | { kind: 'draw'; from: WorldConn; moved: boolean; key: string; x: number; y: number }
  | { kind: 'end'; which: 'A' | 'B'; fixed: { id: number; conn: string } }
  | { kind: 'box'; x: number; y: number; add: boolean }
  | { kind: 'platform'; id: number; dx: number; dy: number; at: { x: number; y: number; rot: number; w?: number } | null; x: number; y: number };
let drag: Drag3 | null = null;
/** A preview while something is dragged from the list onto the 3D view (a platform, a signal, an area). */
let carry: Marks3D = {};

/** The point on the plan under the pointer, whether the plan or the 3D view is showing; null when not over either. */
export function planPoint(cx: number, cy: number): Pt | null {
  const over = document.elementFromPoint(cx, cy);
  if (app.is3d) {
    if (!app.v3 || !over || over.id !== 'view3d') return null;
    const p = app.v3.planAt(cx, cy);
    return p ? { x: p.x, y: p.y } : null;
  }
  if (!over || !svg.contains(over)) return null;
  const r = svg.getBoundingClientRect();
  return toWorld(cx - r.left, cy - r.top);
}
/** How far (mm) things snap while dragging: a fixed distance in 3D, so many pixels on the plan. */
export const snapReach = (px: number, min = 0) => (app.is3d ? Math.max(min, px * 1.6) : Math.max(min, px / state.view.s));

/** Shows a preview of an object dragged from the list in the 3D view (empty: none). */
export function setCarry3d(m: Marks3D) { carry = m; refresh3d(); }

const zAtConn = (c: { piece: number; conn: string }) => state.pieces.find((p) => p.id === c.piece)?.z?.[c.conn] ?? 0;
/** Outline of a platform (or any rectangular object) as a closed band. */
function outline(x: number, y: number, rot: number, w: number, d: number, z = 0) {
  const r = (rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([u, v]) => ({ x: x + c * u - s * v, y: y + s * u + c * v, z }));
}
/** Where A and B are drawn: beside the ends of the selected run, as on the plan. */
function abSpots(): { name: 'A' | 'B'; id: number; conn: string; x: number; y: number; z: number }[] {
  const chain = selChain();
  if (!chain) return [];
  const spot = (id: number, conn: string, name: 'A' | 'B') => {
    const c = worldConnectors(state.pieces.find((p) => p.id === id)!).find((x) => x.conn === conn);
    if (!c) return [];
    const h = (c.heading * Math.PI) / 180, d = state.system.track === 'lego' ? 70 : 50;
    return [{ name, id, conn, x: c.x + Math.sin(h) * d, y: c.y - Math.cos(h) * d, z: zAtConn({ piece: id, conn }) }];
  };
  const n = chain.length - 1;
  return [...spot(chain[0].id, chain[0].entry, 'A'), ...spot(chain[n].id, chain[n].exit, 'B')];
}

/** Everything drawn over the 3D layout while editing the track. */
export function marks3d(): Marks3D {
  if (app.is3d && state.mode === 'table' && app.cabId == null) {
    const m = landMarks3d();
    return { bands: [...(carry.bands ?? []), ...(m.bands ?? [])], dots: [...(carry.dots ?? []), ...(m.dots ?? [])] };
  }
  if (app.is3d && state.mode === 'drive') return railButtons3d();
  if (!app.is3d || state.mode !== 'track' || app.cabId != null) return carry;
  const bands: NonNullable<Marks3D['bands']> = [...(carry.bands ?? [])], dots: NonNullable<Marks3D['dots']> = [...(carry.dots ?? [])];
  const wide = state.system.track === 'lego' ? 70 : 46;
  const band = (p: Placed, colour: string, opacity: number, dx = 0, dy = 0) => {
    for (const r of routeSamples(p)) bands.push({ pts: r.map((q) => ({ x: q.x + dx, y: q.y + dy, z: q.z })), colour, width: wide, opacity });
  };
  for (const p of state.pieces) {
    if (app.ana.collisions.has(p.id) || app.ana.outside.has(p.id)) band(p, ACCENT, 0.3);
    if (sel.has(p.id) && !(drag?.kind === 'move' && drag.moved)) band(p, ACCENT, 0.5);
  }
  // the selection being moved, where it would go
  if (drag?.kind === 'move' && drag.moved) {
    const dx = drag.to.x - drag.from.x, dy = drag.to.y - drag.from.y;
    for (const p of state.pieces) if (sel.has(p.id)) band(p, INK, 0.55, dx, dy);
  }
  // track being drawn or dragged from the list: green joins, red collides
  if (app.ghost) {
    const colour = app.ghost.clean ? (app.ghost.connected ? '#2f6b4a' : INK) : ACCENT;
    for (const p of [...(app.ghost.swap ? [app.ghost.swap] : []), ...app.ghost.pieces]) band(p, colour, 0.6);
  }
  // the selected platform, or the platform being moved
  const pd = drag?.kind === 'platform' ? drag : null, platId = pd ? pd.id : app.selScenery;
  const plat = state.scenery.find((x) => x.id === platId);
  if (plat && kindOf(plat.kind)?.group === 'platform') {
    const at = pd?.at ? { ...plat, ...pd.at } : plat;
    bands.push({ pts: outline(at.x, at.y, at.rot, widthOf(at), kindOf(plat.kind)!.d, 4), colour: ACCENT, width: 6, opacity: 0.95, closed: true });
  }
  for (const c of app.ana.open) {
    const on = app.selConn?.piece === c.piece && app.selConn.conn === c.conn;
    dots.push({ x: c.x, y: c.y, z: zAtConn(c), colour: ACCENT, fill: on ? ACCENT : PAPER, px: on ? 18 : 15 });
  }
  for (const s of abSpots()) dots.push({ x: s.x, y: s.y, z: s.z, colour: PAPER, fill: ACCENT, px: 24, label: s.name });
  return { bands, dots };
}
/** Redraws the editing marks in the 3D view (cheap: the layout itself is not rebuilt). */
export function refresh3d() { if (app.is3d) app.v3?.setMarks(marks3d()); }

/** The track piece under a point of the layout (z: its height there), if any. */
function pieceAt(w: { x: number; y: number; z: number }): Placed | null {
  const reach = state.system.track === 'lego' ? 48 : 34;
  let best: Placed | null = null, bd = reach;
  for (const p of state.pieces) for (const r of routeSamples(p)) for (const q of r) {
    const d = Math.hypot(q.x - w.x, q.y - w.y, (q.z - w.z + 6) * 0.5);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}
/** The platform under a point of the layout, if any. */
function platformAt(w: Pt) {
  return state.scenery.find((it) => {
    const k = kindOf(it.kind);
    if (!k || k.group !== 'platform') return false;
    const r = (-it.rot * Math.PI) / 180, dx = w.x - it.x, dy = w.y - it.y;
    const u = dx * Math.cos(r) - dy * Math.sin(r), v = dx * Math.sin(r) + dy * Math.cos(r);
    return Math.abs(u) <= widthOf(it) / 2 + 4 && Math.abs(v) <= k.d / 2 + 4;
  });
}

/** The preview while drawing from an open end in 3D, with the pointer at (cx, cy). */
let drawLast: { x: number; y: number } | null = null;
function drawAt3d(d: Extract<Drag3, { kind: 'draw' }>, cx: number, cy: number) {
  const w = app.v3?.planAt(cx, cy);
  if (!w) return;
  const from = d.from, reach = snapReach(28, 40);
  const to = app.ana.open.filter((c) => c !== from && Math.hypot(c.x - w.x, c.y - w.y) <= reach)
    .sort((a, b) => Math.hypot(a.x - w.x, a.y - w.y) - Math.hypot(b.x - w.x, b.y - w.y))[0] ?? null;
  // a key held: a fixed shape (straight only, a 90° corner, …) instead of following the cursor
  const shape = to ? null : drawShape();
  if (shape) { d.key = `shape:${shape}`; shapedGhost(from, w, shape); refresh3d(); return; }
  freeNote();
  if (d.key.startsWith('shape:')) d.key = '';
  const over = to ? undefined : state.pieces.find((q) => q.id !== from.piece && routeSamples(q).some((r) => r.some((m) => Math.hypot(m.x - w.x, m.y - w.y) < 24)));
  const key = to ? `${to.piece}:${to.conn}` : over ? `turnout:${over.id}` : '';
  if (over && key !== d.key) app.ghost = turnoutInto(over, from, w);
  if (!(over && app.ghost?.swap) && (!to || key !== d.key)) {
    const left = remaining();
    app.ghost = drawPath(state.pieces, from, w, to, state.table, state.holes, drawCurve(from, left), 900000, left, (ui.tracks ?? 1) > 1);
    if (!to) addTracksBeside(from);
  }
  d.key = key;
  refresh3d();
}

/** Pointer events from the 3D view while the Track tab is open. */
function onPointer(phase: 'down' | 'move' | 'up' | 'click', e: PointerEvent): boolean {
  const v = app.v3;
  if (!v) return false;
  if (phase === 'down') {
    const near = (x: number, y: number, z: number) => { const s = v.screenOf(x, y, z); return Math.hypot(s.x - e.clientX, s.y - e.clientY); };
    // A and B, at the ends of the selected run: drag them along the track
    const ab = abSpots().map((s) => ({ s, d: near(s.x, s.y, s.z) })).filter((q) => q.d < GRAB_PX).sort((a, b) => a.d - b.d)[0];
    if (ab) {
      const chain = selChain()!, n = chain.length - 1;
      app.aEnd = { id: chain[0].id, conn: chain[0].entry };
      drag = { kind: 'end', which: ab.s.name, fixed: ab.s.name === 'B' ? { id: chain[0].id, conn: chain[0].entry } : { id: chain[n].id, conn: chain[n].exit } };
      return true;
    }
    // an open end: select it (the list adds track there), drag from it to lay track
    const end = app.ana.open.map((c) => ({ c, d: near(c.x, c.y, zAtConn(c)) })).filter((q) => q.d < GRAB_PX).sort((a, b) => a.d - b.d)[0];
    if (end) {
      app.selConn = { piece: end.c.piece, conn: end.c.conn }; sel.clear(); app.last = null; app.selScenery = null; app.selSignal = null;
      const dr: Drag3 = { kind: 'draw', from: end.c, moved: false, key: '', x: e.clientX, y: e.clientY };
      drag = dr; drawLast = null;
      whileDrawing(() => { if (drag === dr && dr.moved && drawLast) drawAt3d(dr, drawLast.x, drawLast.y); });
      render();
      return true;
    }
    const hit = v.planAt(e.clientX, e.clientY);
    const box = () => { drag = { kind: 'box', x: e.clientX, y: e.clientY, add: e.shiftKey }; return true; };
    if (!hit) return boxOn() ? box() : false;
    const pl = platformAt(hit);
    if (pl) {
      app.selScenery = pl.id; sel.clear(); app.selConn = null; app.selSignal = null;
      drag = { kind: 'platform', id: pl.id, dx: pl.x - hit.x, dy: pl.y - hit.y, at: null, x: e.clientX, y: e.clientY };
      render();
      return true;
    }
    const p = pieceAt(hit);
    // the ground: a box with the box tool (or Shift), otherwise the camera turns
    if (!p) return boxOn() || e.shiftKey ? box() : false;
    if (ui.pane !== 'parts') setPane('parts');
    app.selScenery = null; app.selSignal = null;
    if (e.shiftKey) { if (sel.has(p.id)) sel.delete(p.id); else sel.add(p.id); render(); return true; }
    if (!sel.has(p.id)) { sel.clear(); sel.add(p.id); }
    drag = { kind: 'move', z: hit.z, from: hit, to: hit, moved: false, x: e.clientX, y: e.clientY };
    render();
    return true;
  }
  if (phase === 'click') {
    // a click on the bare ground clears the selection
    if (sel.size || app.selScenery != null || app.selSignal != null) { sel.clear(); app.selScenery = null; app.selSignal = null; app.note = ''; render(); }
    return false;
  }
  const d = drag;
  if (!d) return false;
  if (phase === 'move') {
    if (d.kind === 'box') { showBox(d.x, d.y, e.clientX, e.clientY); return true; }
    if (d.kind === 'end') { const w = v.planAt(e.clientX, e.clientY); if (w) dragEnd(d.which, d.fixed, w); return true; }
    if (d.kind === 'platform') {
      const it = state.scenery.find((x) => x.id === d.id), w = v.planAt(e.clientX, e.clientY);
      if (!it || !w || Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4 && !d.at) return true;
      d.at = snapPlatform(it.kind, w, state.pieces) ?? { x: Math.round(w.x + d.dx), y: Math.round(w.y + d.dy), rot: it.rot };
      refresh3d();
      return true;
    }
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return true;
    d.moved = true;
    if (d.kind === 'move') {
      const w = v.planAtHeight(e.clientX, e.clientY, d.z);
      if (w) d.to = w;
      refresh3d();
      return true;
    }
    // drawing from an open end: the same as on the plan
    noteKeys(e);
    drawLast = { x: e.clientX, y: e.clientY };
    drawAt3d(d, e.clientX, e.clientY);
    return true;
  }
  // phase === 'up'
  drag = null;
  if (d.kind === 'draw') {
    whileDrawing(null); freeNote();
    const done = d.moved ? app.ghost : null;
    app.ghost = null;
    if (done?.pieces.length) commitGhost(done.pieces, null, done.swap); else render();
  } else if (d.kind === 'move') {
    if (!d.moved) { render(); return true; }
    snapshot();
    const dx = d.to.x - d.from.x, dy = d.to.y - d.from.y;
    state.pieces = state.pieces.map((q) => (sel.has(q.id) ? { ...q, x: q.x + dx, y: q.y + dy } : q));
    // a moved group snaps onto an open end nearby
    if (sel.size < state.pieces.length) state.pieces = snapGroup(state.pieces, sel, 30);
    app.last = null;
    changed();
  } else if (d.kind === 'box') {
    // every piece with a point inside the box on the screen
    const x0 = Math.min(d.x, e.clientX), x1 = Math.max(d.x, e.clientX), y0 = Math.min(d.y, e.clientY), y1 = Math.max(d.y, e.clientY);
    const inside = state.pieces.filter((q) => routeSamples(q).some((r) => r.some((m) => { const s = v.screenOf(m.x, m.y, m.z); return s.x >= x0 && s.x <= x1 && s.y >= y0 && s.y <= y1; })));
    if (ui.pane !== 'parts') setPane('parts');
    selectInBox(inside.map((q) => q.id), d.add);
  } else if (d.kind === 'platform') {
    const it = state.scenery.find((x) => x.id === d.id);
    if (it && d.at) { snapshot(); Object.assign(it, d.at); save(); }
    render();
  } else render();
  return true;
}

// undo during a drag in 3D: nothing has been changed yet, so letting go of it is enough
holds({
  undo: () => {
    const d = drag;
    if (!d) return false;
    drag = null;
    if (d.kind === 'draw') { whileDrawing(null); freeNote(); app.ghost = null; }
    if (d.kind === 'box') hideBox();
    render();
    return d.kind === 'platform' ? !!d.at : d.kind === 'move' || d.kind === 'draw' ? d.moved : true;
  },
});

/** Turns editing in the 3D view on or off, as the tab and the cab allow. */
export function syncEditor3d() {
  if (!app.v3) return;
  const on = app.is3d && state.mode === 'track' && app.cabId == null;
  // in the Table tab: landscaping (areas drawn point by point, objects and areas moved)
  const land = app.is3d && state.mode === 'table' && app.cabId == null;
  app.v3.setEditor(on ? onPointer : land ? onLandPointer : app.is3d && state.mode === 'drive' ? onRailPointer : null);
  if (!land) stopLand3d();
  if (!on && drag) { if (drag.kind === 'draw') whileDrawing(null); if (drag.kind === 'box') hideBox(); drag = null; }
  document.body.classList.toggle('editing3d', on || land);
}
/** True while a drag in the 3D view is under way (keys then wait). */
export const dragging3d = () => drag != null || draggingLand3d();

/** The hint line in the 3D view while editing, kept in step with what can be done. */
export function hint3d() {
  const el = $<HTMLElement>('#edit-hint');
  if (el) el.textContent = state.mode === 'table' ? landHint3d() : state.pieces.length ? `drag track: move · drag a red dot: lay track · ${boxOn() ? 'drag the ground: box select' : 'drag the ground: rotate · Shift+drag: box select'} · right-drag: pan · scroll: zoom` : 'pick a piece on the right to start · right-drag: pan · scroll: zoom';
}
