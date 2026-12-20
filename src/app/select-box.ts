// Box select in the Track tab: drag a box over part of the track to select it, then move, rotate or
// delete just that part. Works on the plan and in the 3D view. Shift+drag always draws a box.
import { app, sel } from './context.ts';
import { render } from './plan.ts';
import { $ } from './state.ts';

let on = false;
/** True while the box tool is picked: a drag over empty space then draws a box instead of panning. */
export const boxOn = () => on;
/** Picks or puts away the box tool. */
export function setBox(v: boolean) {
  on = v;
  $('#selall').classList.toggle('on', v);
  document.body.classList.toggle('box-select', v);
  if (v) app.note = 'Box select: drag a box over the track you want. Shift+drag adds to it, Ctrl/Cmd+A selects all. Then drag it, rotate it (Q/E) or delete it (Del). Esc stops.';
  else if (app.note.startsWith('Box select:')) app.note = '';
  render();
}
/** Shows the box between two points (client pixels). */
export function showBox(x0: number, y0: number, x1: number, y1: number) {
  Object.assign($<HTMLElement>('#marquee').style, { display: 'block', left: `${Math.min(x0, x1)}px`, top: `${Math.min(y0, y1)}px`, width: `${Math.abs(x1 - x0)}px`, height: `${Math.abs(y1 - y0)}px` });
}
export function hideBox() { $<HTMLElement>('#marquee').style.display = 'none'; }
/**
 * Selects the pieces found inside a box; without `add` (Shift) the box replaces the selection.
 */
export function selectInBox(ids: number[], add: boolean) {
  if (!add) sel.clear();
  for (const id of ids) sel.add(id);
  app.selConn = null; app.selScenery = null; app.selSignal = null;
  hideBox();
  app.note = sel.size ? `${sel.size} piece${sel.size === 1 ? '' : 's'} selected: drag to move, Q/E to rotate, Del to delete.` : '';
  render();
}

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  $('#selall').addEventListener('click', () => setBox(!on));
}
