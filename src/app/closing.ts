// Closing a loop while drawing: a ring on the open end you aim at (green: fits, amber: fits but
// hits something, red: does not fit) with the reason in the status line, a fix offered when you
// let go on a red end, and landing arrows: the spots where your track can arrive and still close.
import { angDiff, suggestClosures } from '../close.ts';
import { drawPath } from '../draw.ts';
import { describeGap, drawVia, gapBetween, landingSpots, runEnd, type Spot } from '../landing.ts';
import { inheritLevel, type Placed, type WorldConn } from '../layout.ts';
import { type Pt } from '../table.ts';
import { app, changed, sel, snapshot } from './context.ts';
import { remaining } from './editing.ts';
import { addTracksBeside, drawCurve } from './ghost.ts';
import { $, state, ui } from './state.ts';

export type FitStatus = 'fits' | 'tight' | 'no';
/** The open end (or landing spot) being aimed at while drawing, and whether the track fits. */
export interface Aim { to: WorldConn; spot: Spot | null; status: FitStatus }
/** Landing spots for the open end nearest the cursor; `shown` are the ones drawn now. */
export interface Landing { key: string; to: WorldConn; spots: Spot[]; shown: (Spot & { bold: boolean })[] }
/** A closing proposal waiting for the button in the status line. */
export interface Fix { pieces: Placed[]; removed: number; added: number; key: string; note: string }

/** At most this many arrows; those that match the track's heading closely are drawn bold. */
const MAX_SHOWN = 80, BOLD = 8, FAINT = 31;
const endKey = (c: WorldConn) => `${c.piece}:${c.conn}`;
const piecesKey = () => `${state.pieces.length}|${state.nextId}`;
const statusOf = (g: { connected: boolean; clean: boolean }): FitStatus => (g.connected ? (g.clean ? 'fits' : 'tight') : 'no');

// the note this module put in the status line, so that it only clears its own
let ownNote = '';
function setNote(note: string) {
  if (note === app.note || (!note && app.note !== ownNote)) return;
  app.note = note; ownNote = note;
  $<HTMLElement>('#status').hidden = !note; $('#status-text').textContent = note;
  $<HTMLElement>('#status-act').hidden = true;
}
let gapMemo: { key: string; text: string } | null = null;
function gapText(from: WorldConn, to: WorldConn) {
  const key = `${endKey(from)}>${endKey(to)}|${piecesKey()}`;
  if (gapMemo?.key !== key) gapMemo = { key, text: describeGap(gapBetween(from, to)) };
  return gapMemo.text;
}

/** The open end the landing arrows lead to: the one nearest the cursor, not on the piece drawn from. */
function landingFor(from: WorldConn, cursor: Pt): Landing | null {
  if ((ui.tracks ?? 1) > 1) return null;
  const to = app.ana.open.filter((c) => c.piece !== from.piece && Math.hypot(c.x - cursor.x, c.y - cursor.y) < 2500)
    .sort((a, b) => Math.hypot(a.x - cursor.x, a.y - cursor.y) - Math.hypot(b.x - cursor.x, b.y - cursor.y))[0];
  if (!to) return null;
  const left = remaining();
  const key = `${endKey(to)}|${piecesKey()}|${left ? Object.values(left).join() : ''}`;
  if (app.landing?.key === key) return app.landing;
  return { key, to, spots: landingSpots(to, state.pieces, state.table, state.holes, left), shown: [] };
}
/** Picks the arrows to draw: those heading roughly the way the drawn track ends, nearest first. */
function showFor(l: Landing, from: WorldConn, drawn: Placed[]) {
  const end = runEnd(from, drawn);
  l.shown = l.spots.map((s) => ({ s, off: Math.abs(angDiff(s.heading, end.heading)) }))
    .filter((x) => x.off <= FAINT)
    .sort((a, b) => Math.hypot(a.s.x - end.x, a.s.y - end.y) - Math.hypot(b.s.x - end.x, b.s.y - end.y))
    .slice(0, MAX_SHOWN).map((x) => ({ ...x.s, bold: x.off <= BOLD }));
}

/**
 * The preview while drawing from `from` with the cursor at `w`: onto the open end `to`, onto a
 * landing arrow under the cursor, or freely. `key` says what is under the cursor; the preview is
 * only worked out again when it changes (or always, when drawing freely).
 */
export function drawTowards(from: WorldConn, w: Pt, to: WorldConn | null, reach: number, lastKey: string): string {
  const left = remaining(), curve = drawCurve(from, left);
  if (to) {
    const key = `end:${endKey(to)}`;
    if (key !== lastKey) {
      app.ghost = drawPath(state.pieces, from, w, to, state.table, state.holes, curve, 900000, left, (ui.tracks ?? 1) > 1);
      app.aim = { to, spot: null, status: statusOf(app.ghost) };
      setNote(app.aim.status === 'no' ? `${gapText(from, to)} Let go to see a fix.`
        : app.aim.status === 'tight' ? 'Closes, but the new track runs into other track or off the table (shown red).' : '');
    }
    return key;
  }
  // a landing arrow under the cursor: lay track through it and on into its end
  const l = app.landing;
  const spot = l?.shown.filter((s) => Math.hypot(s.x - w.x, s.y - w.y) <= reach)
    .sort((a, b) => Number(b.bold) - Number(a.bold) || Math.hypot(a.x - w.x, a.y - w.y) - Math.hypot(b.x - w.x, b.y - w.y))[0];
  if (l && spot) {
    const key = `spot:${spot.x.toFixed(0)},${spot.y.toFixed(0)},${spot.heading.toFixed(0)}`;
    if (key !== lastKey) {
      app.ghost = drawVia(state.pieces, from, w, spot, l.to, state.table, state.holes, curve, 900000, left, state.rules.clearance);
      app.aim = { to: l.to, spot, status: statusOf(app.ghost) };
      setNote(app.aim.status === 'no' ? 'No track found from your end to that arrow. Try one that points the way your track runs.'
        : app.aim.status === 'tight' ? 'Closes through that arrow, but runs into other track or off the table (shown red).' : '');
    }
    return key;
  }
  app.ghost = drawPath(state.pieces, from, w, null, state.table, state.holes, curve, 900000, left, (ui.tracks ?? 1) > 1);
  addTracksBeside(from);
  app.aim = null;
  setNote(/^Not every track fits/.test(app.note) ? app.note : '');
  app.landing = landingFor(from, w);
  if (app.landing) showFor(app.landing, from, app.ghost?.pieces ?? []);
  return '';
}

/**
 * Letting go while drawing. Returns true if it was handled here: on a red end nothing is laid
 * and a fix is offered instead; on a red arrow nothing is laid either.
 */
export function releaseDraw(from: WorldConn): boolean {
  const aim = app.aim;
  app.aim = null; app.landing = null;
  if (!aim || aim.status !== 'no') return false;
  app.ghost = null;
  if (aim.spot) { setNote(''); return true; }
  offerFix(from, aim.to);
  return true;
}

/** Looks for a way to close from `from` into `to`, taking back up to 2 pieces, and offers it. */
function offerFix(from: WorldConn, to: WorldConn) {
  const stock = state.own.build ? state.inventory.stock : null;
  const s = suggestClosures(state.pieces, { piece: from.piece, conn: from.conn }, state.table, state.holes, stock, 900000, { piece: to.piece, conn: to.conn }, state.rules.clearance)[0];
  const why = gapText(from, to);
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  if (s) {
    const note = s.removed
      ? `${why} Taking back ${plural(s.removed, 'piece')} lets it close with ${plural(s.added.length, 'piece')}.`
      : `${why} It does close with ${plural(s.added.length, 'piece')} laid another way.`;
    app.fix = { pieces: s.pieces, removed: s.removed, added: s.added.length, key: piecesKey(), note };
    app.note = note; ownNote = note;
  } else {
    app.fix = null;
    app.note = ownNote = `${why} No fix found by taking back up to 2 pieces: take back more, or follow the green arrows that appear while you draw.`;
  }
}

/** The fix button's label, or '' if there is no fix for the layout as it is now. */
export function fixLabel(): string {
  const f = app.fix;
  if (!f || f.key !== piecesKey() || app.note !== f.note) return '';
  return f.removed ? `Take back ${f.removed} and close` : 'Close it';
}
/** Lays the offered fix. */
export function applyFix() {
  const f = app.fix;
  if (!f || !fixLabel()) return;
  snapshot();
  const fresh = new Set<number>();
  state.pieces = f.pieces.map((p) => { if (p.id < 900000) return p; const id = state.nextId++; fresh.add(id); return { ...p, id }; });
  state.pieces = inheritLevel(state.pieces, fresh);
  app.fix = null; app.last = null; app.selConn = null; sel.clear();
  app.note = ownNote = `Closed: ${f.removed ? `took back ${f.removed}, ` : ''}laid ${f.added} piece${f.added === 1 ? '' : 's'}.`;
  changed();
}
