// Previews while drawing track, and dragging a piece from the palette onto the table.
import { C_TRACK } from '../c-track.ts';
import { baseCurve, type Drawn, familiesOfSystem, familyOf, snapPlacement, turnoutConnect } from '../draw.ts';
import { analyse, inheritLevel, type Placed, type WorldConn, zOf } from '../layout.ts';
import { type Pt } from '../table.ts';
import { besideDrawn } from '../parallel.ts';
import { app, changed, one, sel, snapshot } from './context.ts';
import { remaining } from './editing.ts';
import { cancelDrag } from './input.ts';
import { planPoint, refresh3d, snapReach } from './edit3d.ts';
import { drawLine, drawPiece } from './plan.ts';
import { $, saveUi, state, ui } from './state.ts';

export function drawCurve(from: WorldConn, left: Record<string, number> | null): string {
  const prev = state.pieces.find((q) => q.id === from.piece);
  const fav = state.favorites.find((a) => familyOf(a) === a);
  let curve = prev && C_TRACK[prev.article].category === 'curve' ? familyOf(prev.article) : fav ?? baseCurve();
  if (left && !(left[curve] > 0)) curve = familiesOfSystem().find((a) => left[a] > 0) ?? curve;
  return curve;
}
export function turnoutInto(over: Placed, from: WorldConn, cursor: Pt): (Drawn & { swap?: Placed }) | null {
  const left = remaining();
  return turnoutConnect(state.pieces, over, from, cursor, state.table, state.holes, drawCurve(from, left), left, state.rules.clearance);
}
export function drawGhost() {
  const g = document.getElementById('ghost');
  if (!g) return;
  if (app.is3d) refresh3d();
  if (!app.ghost) { g.innerHTML = ''; return; }
  const colour = app.ghost.clean ? (app.ghost.connected ? '#2f6b4a' : '#1d2a35') : '#c2553a';
  g.innerHTML = [...(app.ghost.swap ? [app.ghost.swap] : []), ...app.ghost.pieces].map((p) => `<g opacity=".6">${drawPiece(p)}</g>${drawLine(p, colour, 8, 0.9)}`).join('');
}
let lastSide: 1 | -1 = -1;
/**
 * Double, triple or quadruple track: the other tracks follow beside the run being drawn, at the
 * system's spacing, with the inner and outer curves that go with it (the Drawing setting).
 */
export function addTracksBeside(from: WorldConn) {
  const n = ui.tracks ?? 1;
  if (n < 2 || !app.ghost?.pieces.length || app.ghost.swap) return;
  const extra = besideDrawn(state.pieces, app.ghost.pieces, from, n, ui.trackSide ?? 0, state.system.track, 950000, lastSide);
  lastSide = extra.side;
  const all = [...extra.pieces, ...app.ghost.pieces];
  const a = analyse([...state.pieces, ...all], state.table, state.holes, state.rules.clearance);
  app.ghost = { pieces: all, connected: false, clean: !all.some((q) => a.collisions.has(q.id) || a.outside.has(q.id)) };
  const note = extra.problems.length ? `Not every track fits here: ${extra.problems.join('; ')}.` : '';
  if (note !== app.note && (note || /^Not every track fits/.test(app.note))) { app.note = note; $<HTMLElement>('#status').hidden = !note; $('#status-text').textContent = note; }
}
/** Turns the preview into real track pieces. */
export function commitGhost(pieces: Placed[], snapped: { target: WorldConn; via: string } | null, swap?: Placed) {
  snapshot();
  if (swap) state.pieces = state.pieces.map((p) => (p.id === swap.id ? (p.z ? { ...swap, z: Object.fromEntries(C_TRACK[swap.article].connectors.map((c) => [c.id, zOf(p)])) } : swap) : p));
  const fresh = pieces.map((p) => ({ ...p, id: state.nextId++ }));
  state.pieces.push(...fresh);
  state.pieces = inheritLevel(state.pieces, new Set(fresh.map((p) => p.id)));
  sel.clear(); app.note = '';
  const lastOne = fresh[fresh.length - 1];
  app.last = snapped && fresh.length === 1 ? { id: lastOne.id, target: { x: snapped.target.x, y: snapped.target.y, heading: snapped.target.heading }, via: snapped.via } : null;
  app.ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
  const free = app.ana.open.filter((c) => c.piece === lastOne.id);
  const next = free[free.length - 1] ?? app.ana.open[0];
  app.selConn = next ? { piece: next.piece, conn: next.conn } : null;
  changed();
}
export function moveCarry() {
  if (!app.carry?.active) return;
  // over the plan or over the 3D view
  const w = planPoint(app.carry.cx, app.carry.cy);
  if (!w) { app.ghost = null; app.carry.snap = null; return drawGhost(); }
  const hit = snapPlacement(app.carry.article, w, app.carry.rot, app.ana.open, snapReach(60), 900000);
  app.carry.snap = hit.target ? { target: hit.target, via: hit.via } : null;
  const a = analyse([...state.pieces, hit.placed], state.table, state.holes);
  app.ghost = { pieces: [hit.placed], connected: !!hit.target, clean: !a.collisions.has(900000) && !a.outside.has(900000) };
  drawGhost();
}

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  const tracks = $<HTMLSelectElement>('#draw-tracks'), side = $<HTMLSelectElement>('#draw-side');
  tracks.value = String(ui.tracks ?? 1); side.value = String(ui.trackSide ?? 0);
  const showSide = () => { $<HTMLElement>('#draw-side-row').style.display = tracks.value === '1' ? 'none' : ''; };
  showSide();
  tracks.addEventListener('change', () => { ui.tracks = Number(tracks.value); saveUi(); showSide(); });
  side.addEventListener('change', () => { ui.trackSide = Number(side.value) as 0 | 1 | -1; saveUi(); });
  $('#right-body').addEventListener('dragstart', (e) => e.preventDefault());
  $('#palette').addEventListener('pointerdown', (ev) => {
    const e = ev as PointerEvent;
    const row = (e.target as Element).closest('[data-add]');
    if (!row || (e.target as Element).closest('[data-fav]') || one() != null) return;
    e.preventDefault(); // no text selection while carrying it
    app.carry = { article: row.getAttribute('data-add')!, x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, active: false, rot: 0, snap: null };
  });
  window.addEventListener('pointermove', (e) => {
    if (!app.carry) return;
    if (e.buttons === 0) return cancelDrag();
    if (!app.carry.active && Math.hypot(e.clientX - app.carry.x, e.clientY - app.carry.y) < 6) return;
    app.carry.active = true; app.carry.cx = e.clientX; app.carry.cy = e.clientY;
    document.body.classList.add('dragging'); window.getSelection()?.removeAllRanges();
    moveCarry();
  });
  window.addEventListener('pointerup', () => {
    if (!app.carry) return;
    const c = app.carry, done = app.ghost;
    app.carry = null; app.ghost = null;
    document.body.classList.remove('dragging');
    if (!c.active) return;
    app.skipClick = true;
    setTimeout(() => (app.skipClick = false));
    if (done?.pieces.length) {
      if (c.snap && C_TRACK[c.article].category === 'curve') app.turnLeft = c.snap.via === 'a';
      commitGhost(done.pieces, c.snap);
    } else drawGhost();
  });
}
