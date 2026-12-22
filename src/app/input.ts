// Mouse and keyboard on the plan: selecting, drawing, dragging, panning and zooming, and typing a length on a side.
import { toggleTurnout } from './control.ts';
import { C_TRACK } from '../c-track.ts';
import { analyse, snapGroup, type WorldConn, worldSamples } from '../layout.ts';
import { type Area, AREAS, kindOf, snapPlatform } from '../scenery.ts';
import { followRoad, joinRoadEnds, snapRoadEnd } from '../roads.ts';
import { holds } from './in-hand.ts';
import { type Pt, resizeEdge, snap } from '../table.ts';
import { fitSurface, fitTerrain } from '../terrain.ts';
import { app, changed, sel, snapshot, station, switches } from './context.ts';
import { signalAddress, turnoutAddress } from './digital-panel.ts';
import { startLoop } from './drive.ts';
import { dragEnd, flip, redo, removeSelected, rotateSel, selChain, selectAll, undo } from './editing.ts';
/** Ctrl/Cmd+Z undoes; Ctrl/Cmd+Shift+Z and Ctrl+Y redo. */
function undoKey(e: KeyboardEvent): boolean {
  if (!(e.metaKey || e.ctrlKey)) return false;
  const k = e.key.toLowerCase();
  if (k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return true; }
  if (k === 'y' && e.ctrlKey) { e.preventDefault(); redo(); return true; }
  return false;
}
import { commitGhost, drawGhost, moveCarry, turnoutInto } from './ghost.ts';
import { drawTowards, releaseDraw } from './closing.ts';
import { finishArea, resizeBrush, setBrush, startStroke, stroke } from './landscape.ts';
import { setPane } from './panels.ts';
import { render, toWorld } from './plan.ts';
import { $, edit, save, state, svg, ui } from './state.ts';
import { renderTableForm } from './table-panel.ts';
import { leaveCab } from './view3d-panel.ts';
import { dragging3d } from './edit3d.ts';
import { drawShape, freeNote, noteKeys, shapedGhost, whileDrawing } from './draw-keys.ts';
import { boxOn, hideBox, selectInBox, setBox, showBox } from './select-box.ts';

// Mouse and keys
export type Drag =
  | { kind: 'pan'; x: number; y: number }
  | { kind: 'vertex'; i: number; moved?: boolean }
  | { kind: 'layout'; x: number; y: number; moved: boolean }
  | { kind: 'hole'; id: number; dx: number; dy: number; moved?: boolean }
  | { kind: 'holeSize'; id: number; moved?: boolean }
  | { kind: 'marquee'; x0: number; y0: number; add: boolean }
  | { kind: 'end'; which: 'A' | 'B'; fixed: { id: number; conn: string } }
  | { kind: 'scenery'; id: number; dx: number; dy: number; moved: boolean }
  | { kind: 'area'; id: number; x: number; y: number; moved: boolean; before: Area }
  | { kind: 'apt'; id: number; i: number; moved: boolean; before: Area }
  | { kind: 'brush' }
  | { kind: 'draw'; from: WorldConn; x: number; y: number; moved: boolean; key: string }
  | null;
let lastClick = { i: -1, t: 0 };
const local = (e: PointerEvent | WheelEvent) => {
  const r = svg.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
};
/** Cancels any drag in progress and removes the preview. */
export function cancelDrag() {
  app.drag = null; app.ghost = null; app.carry = null; app.aim = null; app.landing = null;
  whileDrawing(null);
  document.body.classList.remove('dragging');
  svg.classList.remove('pan');
  hideBox();
  render();
}

// Typing a length on a side
let editing = -1;
function startEdit(i: number) {
  const a = state.table[i], b = state.table[(i + 1) % state.table.length];
  const el = svg.querySelector(`[data-edge="${i}"]`)!.getBoundingClientRect();
  const host = svg.getBoundingClientRect();
  editing = i;
  edit.value = String(Math.round(Math.hypot(b.x - a.x, b.y - a.y) * 10) / 10);
  edit.style.left = `${el.left + el.width / 2 - host.left}px`;
  edit.style.top = `${el.top + el.height / 2 - host.top}px`;
  edit.style.display = 'block';
  setTimeout(() => { edit.focus(); edit.select(); });
}
export function commitEdit() {
  if (editing < 0) return;
  const v = Number(edit.value.replace(',', '.'));
  if (v > 0) { snapshot(true); state.table = resizeEdge(state.table, editing, v); }
  editing = -1; edit.style.display = 'none'; renderTableForm(); changed();
}

/** Wires up this part of the interface; called once at start-up. */
// Moving the view with W A S D or the arrow keys, in 2D and in 3D: smooth while a key is held
const MOVE_KEYS: Record<string, [number, number]> = { w: [0, 1], arrowup: [0, 1], s: [0, -1], arrowdown: [0, -1], a: [-1, 0], arrowleft: [-1, 0], d: [1, 0], arrowright: [1, 0] };
const held = new Set<string>();
let moveFrame = 0, lastMove = 0;
function moveStep(now: number) {
  const dt = Math.min(0.05, lastMove ? (now - lastMove) / 1000 : 0.016); lastMove = now;
  let rx = 0, fy = 0;
  for (const k of held) { rx += MOVE_KEYS[k][0]; fy += MOVE_KEYS[k][1]; }
  if (!held.size) { moveFrame = 0; lastMove = 0; return; }
  const n = Math.hypot(rx, fy) || 1;
  if (app.is3d) app.v3?.move((rx / n) * 0.7 * dt, (fy / n) * 0.7 * dt);
  else {
    // about 700 screen pixels a second, whatever the zoom
    const k = (700 * dt) / state.view.s;
    state.view.cx += (rx / n) * k; state.view.cy += (fy / n) * k;
    render();
  }
  moveFrame = requestAnimationFrame(moveStep);
}
/** Starts or stops moving with a key; true when the key is one of the movement keys. */
function moveKey(e: KeyboardEvent, down: boolean): boolean {
  const k = e.key.toLowerCase();
  if (!(k in MOVE_KEYS)) return false;
  if (down) {
    if (e.metaKey || e.ctrlKey || e.altKey || app.cabId != null || document.body.classList.contains('dragging')) return false;
    // the signal box and other open dialogs keep their own keys
    if ((e.target as Element).closest?.('#signal-box,#start,dialog') || !document.getElementById('start')?.hidden) return false;
    e.preventDefault();
    held.add(k);
    if (!moveFrame) moveFrame = requestAnimationFrame(moveStep);
  } else held.delete(k);
  return true;
}

/** The preview while drawing from an open end with the cursor at `p` (screen pixels on the plan). */
let drawLast: { x: number; y: number } | null = null;
function drawAt(p: { x: number; y: number }) {
  if (app.drag?.kind !== 'draw') return;
  const w = toWorld(p.x, p.y), from = app.drag.from, reach = 28 / state.view.s;
  // if the cursor hovers over another open end, join it exactly
  const to = app.ana.open.filter((c) => c !== from && Math.hypot(c.x - w.x, c.y - w.y) <= reach)
    .sort((a, b) => Math.hypot(a.x - w.x, a.y - w.y) - Math.hypot(b.x - w.x, b.y - w.y))[0] ?? null;
  // a key held: a fixed shape (straight only, a 90° corner, …) instead of following the cursor
  const shape = to ? null : drawShape();
  if (shape) { app.drag.key = `shape:${shape}`; shapedGhost(from, w, shape); return drawGhost(); }
  freeNote();
  if (app.drag.key.startsWith('shape:')) app.drag.key = '';
  // if the cursor hovers over existing track, put a turnout in there and join its branch
  const over = to ? undefined : state.pieces.find((q) => q.id !== from.piece && worldSamples(q).some((m) => Math.hypot(m.x - w.x, m.y - w.y) < 24));
  const turnoutKey = over ? `turnout:${over.id}` : '';
  if (over && turnoutKey !== app.drag.key) app.ghost = turnoutInto(over, from, w);
  if (over && app.ghost?.swap) { app.drag.key = turnoutKey; app.aim = null; return drawGhost(); }
  // onto an open end, onto a landing arrow, or freely
  const key = drawTowards(from, w, to, reach, app.drag.key);
  app.drag.key = over ? turnoutKey : key;
  return drawGhost();
}

export function init() {
  // undo during a drag on the plan lets go of what is dragged; the step taken when the drag began puts it back
  holds({
    undo: () => {
      const d = app.drag;
      if (!d || d.kind === 'pan') return false;
      const only = d.kind === 'draw' || d.kind === 'marquee' || d.kind === 'end';
      if (d.kind === 'draw') freeNote();
      cancelDrag();
      return only;
    },
  });
  window.addEventListener('keyup', (e) => { moveKey(e, false); });
  window.addEventListener('blur', () => held.clear());
  svg.addEventListener('pointerdown', (e) => {
    commitEdit();
    const el = e.target as Element;
    const p = local(e);
    const pieceEl = el.closest('[data-piece]');
    if (state.mode === 'table' && app.areaTool) {
      const w = toWorld(p.x, p.y), pts = app.areaTool.pts, lastPt = pts[pts.length - 1], min = AREAS[app.areaTool.kind].line ? 2 : 3;
      const close = (q: Pt | undefined) => !!q && Math.hypot(q.x - w.x, q.y - w.y) * state.view.s < 12;
      if (pts.length >= min && (close(lastPt) || (!AREAS[app.areaTool.kind].line && close(pts[0])))) return finishArea();
      if (!close(lastPt)) { pts.push({ x: Math.round(w.x), y: Math.round(w.y) }); app.areaTool.undone = []; }
      return render();
    }
    if (state.mode === 'table' && app.brush) {
      startStroke();
      app.drag = { kind: 'brush' };
      svg.setPointerCapture(e.pointerId);
      return stroke(toWorld(p.x, p.y));
    }
    if (el.hasAttribute('data-edge')) return startEdit(Number(el.getAttribute('data-edge')));
    const leverEl = el.closest('[data-turnout]');
    if (leverEl && state.mode === 'drive') { toggleTurnout(Number(leverEl.getAttribute('data-turnout'))); return render(); }
    const sigEl = el.closest('[data-signal]');
    if (sigEl) {
      const sg = state.signals.find((x) => x.id === Number(sigEl.getAttribute('data-signal')));
      // a click switches the signal; a drag from it to another signal sets the route between them
      if (sg && state.mode === 'drive') { app.nxFrom = sg.id; return; }
      else if (sg && state.mode === 'track') { app.selSignal = sg.id; sel.clear(); app.selConn = null; }
      return render();
    }
    app.selSignal = null;
    const scEl = el.closest('[data-scenery]');
    // objects are moved in the Table tab; platforms belong to the track, so also in the Track tab
    const scIt = scEl ? state.scenery.find((x) => x.id === Number(scEl.getAttribute('data-scenery'))) : undefined;
    if (scEl && (state.mode === 'table' || (state.mode === 'track' && scIt && kindOf(scIt.kind)?.group === 'platform'))) {
      const it = scIt;
      if (!it) return;
      const w = toWorld(p.x, p.y);
      app.selScenery = it.id; sel.clear(); app.selConn = null;
      app.drag = { kind: 'scenery', id: it.id, dx: it.x - w.x, dy: it.y - w.y, moved: false };
      svg.setPointerCapture(e.pointerId);
      return render();
    }
    app.selScenery = null;
    if (state.mode === 'table' && app.selArea != null && (el.hasAttribute('data-apt') || el.hasAttribute('data-amid'))) {
      const a = state.areas.find((x) => x.id === app.selArea)!;
      const w = toWorld(p.x, p.y), min = AREAS[a.kind].line ? 2 : 3, before = { ...a, pts: a.pts.slice() };
      if (el.hasAttribute('data-amid')) {
        snapshot();
        const i = Number(el.getAttribute('data-amid')) + 1;
        a.pts.splice(i, 0, { x: Math.round(w.x), y: Math.round(w.y) });
        app.drag = { kind: 'apt', id: a.id, i, moved: true, before };
      } else {
        const i = Number(el.getAttribute('data-apt')), now = performance.now();
        // double-click a point to remove it (pointer capture swallows the browser's own dblclick)
        if (lastClick.i === 1000 + i && now - lastClick.t < 400 && a.pts.length > min) {
          snapshot(); a.pts.splice(i, 1); lastClick = { i: -1, t: 0 }; save(); return render();
        }
        lastClick = { i: 1000 + i, t: now };
        app.drag = { kind: 'apt', id: a.id, i, moved: false, before };
      }
      svg.setPointerCapture(e.pointerId);
      return render();
    }
    const arEl = el.closest('[data-area]');
    if (arEl && state.mode === 'table' && !pieceEl) {
      const w = toWorld(p.x, p.y);
      app.selArea = Number(arEl.getAttribute('data-area')); sel.clear(); app.selConn = null;
      const was = state.areas.find((x) => x.id === app.selArea)!;
      app.drag = { kind: 'area', id: was.id, x: w.x, y: w.y, moved: false, before: { ...was, pts: was.pts.slice() } };
      svg.setPointerCapture(e.pointerId);
      return render();
    }
    app.selArea = null;
    if (el.hasAttribute('data-end')) {
      const chain = selChain();
      if (!chain) return;
      const which = el.getAttribute('data-end') as 'A' | 'B', n = chain.length - 1;
      app.aEnd = { id: chain[0].id, conn: chain[0].entry };
      app.drag = { kind: 'end', which, fixed: which === 'B' ? { id: chain[0].id, conn: chain[0].entry } : { id: chain[n].id, conn: chain[n].exit } };
      svg.setPointerCapture(e.pointerId);
      return;
    }
    if (el.hasAttribute('data-conn')) {
      const [piece, conn] = el.getAttribute('data-conn')!.split(':');
      app.selConn = { piece: Number(piece), conn }; sel.clear(); app.last = null;
      const from = app.ana.open.find((c) => c.piece === Number(piece) && c.conn === conn);
      render();
      if (from) {
        app.drag = { kind: 'draw', from, x: p.x, y: p.y, moved: false, key: '' }; svg.setPointerCapture(e.pointerId);
        drawLast = null; whileDrawing(() => { if (drawLast && app.drag?.kind === 'draw' && app.drag.moved) drawAt(drawLast); });
      }
      return;
    }
    if (el.hasAttribute('data-hole-size')) app.drag = { kind: 'holeSize', id: Number(el.getAttribute('data-hole-size')) };
    else if (el.hasAttribute('data-hole')) {
      const h = state.holes.find((x) => x.id === Number(el.getAttribute('data-hole')))!, w = toWorld(p.x, p.y);
      app.drag = { kind: 'hole', id: h.id, dx: h.x - w.x, dy: h.y - w.y };
    } else if (el.hasAttribute('data-v')) {
      // Detect a double click ourselves: with pointer capture no dblclick reaches the corner.
      const i = Number(el.getAttribute('data-v')), now = performance.now();
      if (lastClick.i === i && now - lastClick.t < 400 && state.table.length > 3) {
        snapshot(true); state.table.splice(i, 1); lastClick = { i: -1, t: 0 }; return changed();
      }
      lastClick = { i, t: now };
      app.drag = { kind: 'vertex', i };
    } else if (el.hasAttribute('data-mid')) {
      const i = Number(el.getAttribute('data-mid'));
      const w = toWorld(p.x, p.y);
      snapshot(true);
      state.table.splice(i + 1, 0, { x: snap(w.x, state.grid), y: snap(w.y, state.grid) });
      app.drag = { kind: 'vertex', i: i + 1, moved: true };
      render();
    } else if (pieceEl && state.mode === 'drive') {
      const id = Number(pieceEl.getAttribute('data-piece'));
      if (C_TRACK[state.pieces.find((q) => q.id === id)!.article].routes.length > 1) { toggleTurnout(id); render(); }
      return;
    } else if (pieceEl && state.mode === 'track') {
      const id = Number(pieceEl.getAttribute('data-piece'));
      if (ui.pane !== 'parts') setPane('parts');
      if (e.shiftKey) { if (sel.has(id)) sel.delete(id); else sel.add(id); return render(); }
      if (!sel.has(id)) { sel.clear(); sel.add(id); }
      app.drag = { kind: 'layout', x: p.x, y: p.y, moved: false };
      render();
    } else {
      if (state.mode === 'track' && (e.shiftKey || boxOn())) app.drag = { kind: 'marquee', x0: p.x, y0: p.y, add: e.shiftKey };
      else {
        if (sel.size || app.selScenery != null || app.selArea != null) { sel.clear(); render(); }
        app.drag = { kind: 'pan', x: p.x, y: p.y }; svg.classList.add('pan');
      }
    }
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', (e) => {
    if (!app.drag) return;
    if (e.buttons === 0) return cancelDrag(); // the button was released without us noticing
    const p = local(e);
    if (app.drag.kind === 'end') return dragEnd(app.drag.which, app.drag.fixed, toWorld(p.x, p.y));
    if (app.drag.kind === 'brush') return stroke(toWorld(p.x, p.y));
    if (app.drag.kind === 'apt') {
      const d = app.drag, a = state.areas.find((x) => x.id === d.id), w = toWorld(p.x, p.y);
      if (!a) return;
      if (!d.moved) { snapshot(); d.moved = true; }
      const at = { x: Math.round(w.x), y: Math.round(w.y) };
      // the end of a road takes hold of another road close by
      a.pts[d.i] = a.kind === 'road' && (d.i === 0 || d.i === a.pts.length - 1) ? snapRoadEnd(at, state.areas, a.id) : at;
      return render();
    }
    if (app.drag.kind === 'area') {
      const d = app.drag, a = state.areas.find((x) => x.id === d.id), w = toWorld(p.x, p.y);
      if (a && Math.hypot(w.x - d.x, w.y - d.y) * state.view.s > 3) {
        if (!d.moved) snapshot();
        d.moved = true;
        a.pts = a.pts.map((q) => ({ x: Math.round(q.x + w.x - d.x), y: Math.round(q.y + w.y - d.y) }));
        d.x = w.x; d.y = w.y; render();
      }
      return;
    }
    if (app.drag.kind === 'scenery') {
      const d = app.drag, it = state.scenery.find((x) => x.id === d.id), w = toWorld(p.x, p.y);
      if (it) {
        if (!d.moved) snapshot();
        d.moved = true;
        const sn = snapPlatform(it.kind, w, state.pieces);
        if (sn) Object.assign(it, sn); else { it.x = Math.round(w.x + d.dx); it.y = Math.round(w.y + d.dy); }
        render();
      }
      return;
    }
    if (app.drag.kind === 'draw') {
      if (!app.drag.moved && Math.hypot(p.x - app.drag.x, p.y - app.drag.y) < 5) return;
      app.drag.moved = true;
      noteKeys(e);
      drawLast = p;
      return drawAt(p);
    }
    if (app.drag.kind === 'pan') {
      state.view.cx -= (p.x - app.drag.x) / state.view.s;
      state.view.cy += (p.y - app.drag.y) / state.view.s;
      app.drag.x = p.x; app.drag.y = p.y;
      render();
    } else if (app.drag.kind === 'vertex') {
      const w = toWorld(p.x, p.y);
      if (!app.drag.moved) { snapshot(true); app.drag.moved = true; }
      state.table[app.drag.i] = { x: snap(w.x, state.grid), y: snap(w.y, state.grid) };
      app.ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
      render();
    } else if (app.drag.kind === 'hole' || app.drag.kind === 'holeSize') {
      const w = toWorld(p.x, p.y), id = app.drag.id, g = state.grid;
      if (!app.drag.moved) { snapshot(true); app.drag.moved = true; }
      const h = state.holes.find((x) => x.id === id)!;
      if (app.drag.kind === 'hole') { h.x = snap(w.x + app.drag.dx, g); h.y = snap(w.y + app.drag.dy, g); }
      else if (h.kind === 'rect') { h.w = Math.max(100, snap(2 * (w.x - h.x), g)); h.h = Math.max(100, snap(2 * (w.y - h.y), g)); }
      else h.r = Math.max(50, snap(Math.hypot(w.x - h.x, w.y - h.y), g));
      app.ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
      render();
    } else if (app.drag.kind === 'marquee') {
      showBox(app.drag.x0, app.drag.y0, p.x, p.y);
    } else {
      if (!app.drag.moved && Math.hypot(p.x - app.drag.x, p.y - app.drag.y) < 4) return;
      if (!app.drag.moved) { snapshot(); app.drag.moved = true; app.last = null; }
      const dx = (p.x - app.drag.x) / state.view.s, dy = -(p.y - app.drag.y) / state.view.s;
      state.pieces = state.pieces.map((q) => (sel.has(q.id) ? { ...q, x: q.x + dx, y: q.y + dy } : q));
      app.drag.x = p.x; app.drag.y = p.y;
      app.ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
      render();
    }
  });
  svg.addEventListener('pointercancel', cancelDrag);
  window.addEventListener('pointercancel', () => { if (app.carry) cancelDrag(); });
  window.addEventListener('blur', () => { if (app.drag || app.carry || app.ghost) cancelDrag(); });
  svg.addEventListener('pointerup', (e) => {
    if (app.drag?.kind === 'draw') {
      whileDrawing(null); freeNote();
      const done = app.drag.moved ? app.ghost : null, from = app.drag.from;
      app.drag = null;
      // a red end: nothing is laid, a fix is offered instead
      if (releaseDraw(from)) { app.ghost = null; return render(); }
      app.ghost = null;
      if (done?.pieces.length) commitGhost(done.pieces, null, done.swap);
      else drawGhost();
      return;
    }
    if (app.drag?.kind === 'end') { app.drag = null; return render(); }
    if ((app.drag?.kind === 'area' || app.drag?.kind === 'apt') && app.drag.moved) {
      const d = app.drag, a = state.areas.find((x) => x.id === d.id);
      if (a?.kind === 'road') { if (d.kind === 'area') a.pts = joinRoadEnds(a.pts, state.areas, a.id); followRoad(d.before, state.areas); }
    }
    if (app.drag?.kind === 'scenery' || app.drag?.kind === 'area' || app.drag?.kind === 'brush' || app.drag?.kind === 'apt') { app.drag = null; save(); return render(); }
    if (app.drag?.kind === 'marquee') {
      const p = local(e), a = toWorld(Math.min(p.x, app.drag.x0), Math.max(p.y, app.drag.y0)), b = toWorld(Math.max(p.x, app.drag.x0), Math.min(p.y, app.drag.y0));
      const add = app.drag.add;
      app.drag = null;
      if (ui.pane !== 'parts') setPane('parts');
      return selectInBox(state.pieces.filter((q) => worldSamples(q).some((w) => w.x >= a.x && w.x <= b.x && w.y >= a.y && w.y <= b.y)).map((q) => q.id), add);
    }
    if (app.drag?.kind === 'layout' && app.drag.moved) {
      // a moved group snaps onto an open end nearby
      if (sel.size < state.pieces.length) state.pieces = snapGroup(state.pieces, sel, Math.max(25, 14 / state.view.s));
      app.drag = null;
      return changed();
    }
    if (app.drag && app.drag.kind !== 'pan' && app.drag.kind !== 'layout') { save(); renderTableForm(); }
    app.drag = null; svg.classList.remove('pan');
  });
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = local(e), before = toWorld(p.x, p.y);
    state.view.s = Math.min(6, Math.max(0.05, state.view.s * Math.exp(-e.deltaY * 0.0015)));
    const after = toWorld(p.x, p.y);
    state.view.cx += before.x - after.x; state.view.cy += before.y - after.y;
    render();
  }, { passive: false });
  window.addEventListener('keydown', (e) => {
    const field = e.target as Element;
    if (field.matches('input,select,textarea')) {
      // a slider, checkbox or menu keeps the focus after a click; undo still works there, but not while typing
      if (field.matches('input[type=range],input[type=checkbox],input[type=radio],select')) undoKey(e);
      return;
    }
    if (moveKey(e, true)) return;
    // [ and ] make the brush smaller and bigger
    if (state.mode === 'table' && (e.key === '[' || e.key === ']')) { resizeBrush(e.key === ']' ? 20 : -20); return; }
    if (app.is3d) {
      // in 3D: Esc leaves the cab or puts the brush away; undo works; in the Track tab the track keys work as on the plan
      if (e.key === 'Escape' && (app.cabId != null || app.brush)) { if (app.cabId != null) leaveCab(); if (app.brush) { setBrush(null); app.note = ''; render(); } return; }
      if (undoKey(e)) return;
      if ((state.mode !== 'track' && state.mode !== 'table') || app.cabId != null || dragging3d()) return;
    }
    if (undoKey(e)) return;
    const key = e.key.toLowerCase();
    if (state.mode === 'table') {
      if (key === 'q' && app.selScenery != null) rotateSel(15);
      if (key === 'e' && app.selScenery != null) rotateSel(-15);
      if ((e.key === 'Delete' || e.key === 'Backspace') && (app.selScenery != null || app.selArea != null)) { e.preventDefault(); removeSelected(); }
      if (e.key === 'Enter' && app.areaTool) finishArea();
      if (e.key === 'Escape') { cancelDrag(); app.areaTool = null; setBrush(null); app.selScenery = null; app.selArea = null; app.note = ''; render(); }
      return;
    }
    if (state.mode !== 'track') return;
    if ((e.metaKey || e.ctrlKey) && key === 'a') { e.preventDefault(); return selectAll(); }
    if (key === 'r') { if (app.carry) { app.carry.rot = (app.carry.rot + 30) % 360; return moveCarry(); } flip(); }
    if (key === 'q') rotateSel(15);
    if (key === 'e') rotateSel(-15);
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSelected(); }
    if (e.key === 'Escape') { sel.clear(); app.selScenery = null; app.selSignal = null; cancelDrag(); app.note = ''; if (boxOn()) setBox(false); render(); }
  });
  edit.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') commitEdit();
    if (e.key === 'Escape') { editing = -1; edit.style.display = 'none'; }
  });
  edit.addEventListener('blur', commitEdit);
}
