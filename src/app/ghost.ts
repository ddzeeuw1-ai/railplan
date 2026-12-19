// Previews while drawing track, and dragging a piece from the palette onto the table.
import { C_TRACK } from '../c-track.ts';
import { angDiff } from '../close.ts';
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
  if (!app.ghost && !app.landing) { g.innerHTML = ''; return; }
  const colour = app.ghost?.clean ? (app.ghost.connected ? '#2f6b4a' : '#1d2a35') : '#c2553a';
  g.innerHTML = landingMarks() + (app.ghost ? [...(app.ghost.swap ? [app.ghost.swap] : []), ...app.ghost.pieces].map((p) => `<g opacity=".6">${drawPiece(p)}</g>${drawLine(p, colour, 8, 0.9)}`).join('') : '') + aimMarks();
}
const FIT_COLOUR = { fits: '#2f6b4a', tight: '#b08a1e', no: '#c2553a' };
/** Landing arrows: where track heading this way can arrive and still close (sized in screen pixels). */
function landingMarks(): string {
  const l = app.landing;
  if (!l?.shown.length || app.aim) return '';
  const u = 1 / state.view.s, len = 22 * u, head = 7 * u;
  // thin them out on screen: none closer than 16 px to one already drawn with about the same heading
  const kept: typeof l.shown = [];
  for (const s of [...l.shown].sort((a, b) => Number(b.bold) - Number(a.bold)))
    if (!kept.some((k) => Math.hypot(k.x - s.x, k.y - s.y) < 16 * u && Math.abs(angDiff(k.heading, s.heading)) < 12)) kept.push(s);
  return `<g fill="none" stroke-linecap="round" stroke-linejoin="round">${kept.map((s) => {
    const h = (s.heading * Math.PI) / 180, c = Math.cos(h), n = Math.sin(h);
    const tx = s.x + (c * len) / 2, ty = -(s.y + (n * len) / 2), bx = s.x - (c * len) / 2, by = -(s.y - (n * len) / 2);
    const lx = tx - c * head - n * head * 0.75, ly = ty + n * head - c * head * 0.75, rx = tx - c * head + n * head * 0.75, ry = ty + n * head + c * head * 0.75;
    return `<path d="M${bx.toFixed(1)} ${by.toFixed(1)}L${tx.toFixed(1)} ${ty.toFixed(1)}M${lx.toFixed(1)} ${ly.toFixed(1)}L${tx.toFixed(1)} ${ty.toFixed(1)}L${rx.toFixed(1)} ${ry.toFixed(1)}" stroke="#2f6b4a" stroke-width="${((s.bold ? 3 : 1.6) * u).toFixed(2)}" stroke-opacity="${s.bold ? 0.95 : 0.3}"/>`;
  }).join('')}</g>`;
}
/** A ring on the end (and the arrow) being aimed at, coloured by whether the track fits. */
function aimMarks(): string {
  const a = app.aim;
  if (!a) return '';
  const u = 1 / state.view.s, col = FIT_COLOUR[a.status];
  const ring = (x: number, y: number, r: number) => `<circle cx="${x.toFixed(1)}" cy="${(-y).toFixed(1)}" r="${(r * u).toFixed(1)}" fill="${col}" fill-opacity=".12" stroke="${col}" stroke-width="${(3 * u).toFixed(2)}"/>`;
  return ring(a.to.x, a.to.y, 14) + (a.spot ? ring(a.spot.x, a.spot.y, 11) : '');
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
