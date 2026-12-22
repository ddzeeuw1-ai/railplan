// Drive tab in 3D: a round button over every turnout and signal, with its name and how it stands.
// Click one to switch it. The Labels button above the view, or
// the checkbox in the panel, shows or hides them all, together with the names on the plan.
import { poseAt, zAt } from '../sim.ts';
import { type Marks3D } from '../view3d.ts';
import { app } from './context.ts';
import { computeAspects, toggleSignal, toggleTurnout, turnoutLabel, turnouts, turnoutState } from './control.ts';
import { startLoop } from './drive.ts';
import { render } from './plan.ts';
import { aspectOf, signalLabel, signalPose } from './signals.ts';
import { $, labelsOn, saveUi, state, ui } from './state.ts';

const PX = 30, INK = '#1d2a35', PAPER = '#fbfaf5';
interface RailButton { x: number; y: number; z: number; fill: string; ink: string; label: string; press: () => boolean }
const shown = () => app.is3d && state.mode === 'drive' && app.cabId == null && labelsOn();

function buttons(): RailButton[] {
  if (!shown()) return [];
  const size = state.system.track === 'lego' ? 2.1 : 1, out: RailButton[] = [];
  for (const p of turnouts()) {
    const st = turnoutState(p.id), r = st && app.net?.routes[st.route];
    if (!r) continue;
    const s = Math.min(90, r.length / 2), at = poseAt(r, s);
    // yellow when it lies for the diverging track, as on the plan
    out.push({ x: at.x, y: at.y, z: zAt(r, s) + 6, fill: st.diverging ? '#f2b300' : PAPER, ink: INK, label: turnoutLabel(p.id), press: () => toggleTurnout(p.id) });
  }
  for (const sg of state.signals) {
    const q = signalPose(sg);
    if (!q) continue;
    const a = aspectOf(sg), low = sg.kind === 'shunt', stop = a === 'stop', slow = a === 'slow' || sg.kind === 'distant';
    out.push({ x: q.x, y: q.y, z: q.z + (low ? 26 : 96) * size, fill: stop ? '#c8322a' : slow ? '#f2b300' : a === 'shunt' ? PAPER : '#23834a', ink: slow || a === 'shunt' ? INK : '#ffffff', label: signalLabel(sg), press: () => toggleSignal(sg.id) });
  }
  return out;
}
let lastKey = '';
const keyOf = (list: RailButton[]) => list.map((b) => b.label + b.fill).join();
/** The buttons as marks over the 3D layout. */
export function railButtons3d(): Marks3D {
  const list = buttons();
  lastKey = keyOf(list);
  return { dots: list.map((b) => ({ x: b.x, y: b.y, z: b.z, colour: INK, fill: b.fill, ink: b.ink, label: b.label, px: PX })) };
}
/** While trains run: redraws the buttons when a turnout or signal has changed by itself. */
export function followRailButtons() {
  if (shown() && keyOf(buttons()) !== lastKey) app.v3?.setMarks(railButtons3d());
}

let pressed: string | null = null;
/** Pointer events from the 3D view in the Drive tab: a press on a button is taken, anything else turns the view. */
export function onRailPointer(phase: 'down' | 'move' | 'up' | 'click', e: PointerEvent): boolean {
  const v = app.v3;
  if (!v) return false;
  const under = () => buttons().map((b) => { const s = v.screenOf(b.x, b.y, b.z + 11); return { b, d: Math.hypot(s.x - e.clientX, s.y - e.clientY) }; }).filter((q) => q.d <= PX / 2 + 3).sort((p, q) => p.d - q.d)[0]?.b;
  if (phase === 'down') { pressed = under()?.label ?? null; return pressed != null; }
  if (phase !== 'up' || pressed == null) return false;
  const b = under(), was = pressed;
  pressed = null;
  if (b?.label !== was) return true;
  app.note = '';
  if (b.press()) { computeAspects(); startLoop(); }
  render();
  return true;
}

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  const btn = $<HTMLButtonElement>('#rail-buttons');
  const box = $<HTMLInputElement>('#show-labels');
  const show = () => { const on = labelsOn(); box.checked = on; btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', String(on)); };
  show();
  const set = (on: boolean) => { ui.railButtons = on; saveUi(); show(); render(); };
  btn.addEventListener('click', () => set(!labelsOn()));
  box.addEventListener('change', () => set(box.checked));
}
