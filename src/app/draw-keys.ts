// Keys held while drawing track from an open end: a fixed shape instead of following the cursor freely.
// Shift: straight only · Alt/Option: 90° corner · Shift+Alt: U-turn · Ctrl/Cmd: curves only.
import { drawShaped, type DrawShape } from '../draw.ts';
import { type WorldConn } from '../layout.ts';
import { type Pt } from '../table.ts';
import { app } from './context.ts';
import { remaining } from './editing.ts';
import { addTracksBeside, drawCurve } from './ghost.ts';
import { state } from './state.ts';

const held = { shift: false, alt: false, ctrl: false };
/** Called again when a key changes while track is being drawn, so the preview follows at once. */
let redraw: (() => void) | null = null;

export const SHAPE_NAMES: Record<DrawShape, string> = {
  straight: 'Straight only', corner: '90° corner', uturn: 'U-turn (180°)', curves: 'Curves only',
};

/** Takes the modifier keys from a pointer or key event. */
export function noteKeys(e: { shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }) {
  held.shift = e.shiftKey; held.alt = e.altKey; held.ctrl = e.ctrlKey || e.metaKey;
}
/** The shape the held keys ask for, or null to draw freely. */
export function drawShape(): DrawShape | null {
  if (held.shift && held.alt) return 'uturn';
  if (held.alt) return 'corner';
  if (held.shift) return 'straight';
  if (held.ctrl) return 'curves';
  return null;
}
/** While a drag draws track: `f` redraws the preview when a key changes (null when the drag ends). */
export function whileDrawing(f: (() => void) | null) { redraw = f; document.body.classList.toggle('drawing-track', !!f); }

/** The preview for a shape: from the open end `from` towards `w`. */
export function shapedGhost(from: WorldConn, w: Pt, shape: DrawShape) {
  const left = remaining();
  app.ghost = drawShaped(state.pieces, from, w, shape, state.table, state.holes, drawCurve(from, left), 900000, left, state.rules.clearance);
  addTracksBeside(from);
  app.aim = null; app.landing = null;
  showNote(`${SHAPE_NAMES[shape]}: let go to lay it.`);
}
/** Shows a note at once (drawing does not redraw the whole plan). */
function showNote(note: string) {
  app.note = note;
  const el = document.getElementById('status');
  if (el) el.hidden = !note;
  const t = document.getElementById('status-text');
  if (t) t.textContent = note;
}
/** Clears the shape note when drawing freely again. */
export function freeNote() { if (app.note.endsWith(': let go to lay it.')) showNote(''); }

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  const onKey = (e: KeyboardEvent) => {
    if (!['Shift', 'Alt', 'Control', 'Meta'].includes(e.key)) return;
    noteKeys(e);
    if (!redraw) return;
    e.preventDefault(); // Alt would otherwise open the browser's menu on some systems
    redraw();
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKey, true);
  window.addEventListener('blur', () => { held.shift = held.alt = held.ctrl = false; });
}
