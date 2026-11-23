// The 3D view and riding along in the cab.
import { computeAspects, pickAt } from './control.ts';
import { startLoop } from './drive.ts';
import { lamps } from '../signalling.ts';
import { advanceHead, poseAt, vehiclePoses, zAt } from '../sim.ts';
import { createView, type TrainView } from '../view3d.ts';
import { app, sel, sims, switches } from './context.ts';
import { colorOf, renderTrains } from './drive.ts';
import { cancelDrag } from './input.ts';
import { hint3d, refresh3d, syncEditor3d } from './edit3d.ts';
import { grownItems, setBrush, syncBrush3d } from './landscape.ts';
import { render } from './plan.ts';
import { signalPose, aspectOf } from './signals.ts';
import { clockText } from '../sky.ts';
import type { WeatherKind } from '../weather.ts';
import { $, saveUi, state, ui } from './state.ts';

// 3D view: the same track at true height, with viaducts, piers and the trains.
const canvas3d = $<HTMLCanvasElement>('#view3d');
/** Folds both side panels away (or brings them back) without saving that as the user's choice. */
function setPanels(left: boolean, right: boolean) {
  ui.left = left; ui.right = right;
  for (const side of ['left', 'right'] as const) { const b = $<HTMLButtonElement>(`#toggle-${side}`); b.textContent = (side === 'left') === ui[side] ? '‹' : '›'; b.title = ui[side] ? 'Hide panel' : 'Show panel'; }
  render();
  setTimeout(() => { if (app.is3d) app.v3?.resize(); }, 260);
}
export function enterCab(id: number) {
  app.cabId = id; app.v3!.follow(id); document.body.classList.add('in-cab'); syncEditor3d(); refresh3d();
  if (!app.panelsBeforeCab) { app.panelsBeforeCab = { left: ui.left, right: ui.right }; setPanels(false, false); }
}
export function leaveCab() {
  app.cabId = null; document.body.classList.remove('in-cab');
  if (app.panelsBeforeCab) { const p = app.panelsBeforeCab; app.panelsBeforeCab = null; setPanels(p.left, p.right); }
  app.v3?.follow(null);
  syncEditor3d(); refresh3d();
  if (state.mode === 'drive') renderTrains();
}
export function trainViews(): TrainView[] {
  if (state.mode !== 'drive') return [];
  return state.trains.flatMap((spec) => {
    const sim = sims.get(spec.id);
    if (!sim) return [];
    const view: TrainView = { id: spec.id, color: colorOf(spec), vehicles: vehiclePoses(sim.train) };
    if (spec.id === app.cabId && app.net) {
      // the driver looks along the track ahead, through the turnouts as they are set
      const at = (h: typeof sim.train.head) => { const r = app.net!.routes[h.route], p = poseAt(r, h.s); return { x: p.x, y: p.y, z: zAt(r, h.s) }; };
      const head = sim.train.head;
      view.path = [0, 60, 140, 260, 400].map((d) => at(d ? advanceHead(app.net!, head, d, switches).head : head));
    }
    return [view];
  });
}
export function update3d() {
  if (!app.v3) return;
  app.v3.setLayout({ table: state.table, holes: state.holes, pieces: state.pieces, scenery: [...state.scenery, ...grownItems()], areas: state.areas, terrain: state.terrain, surface: state.surface, glass: app.glass, signals: state.signals.flatMap((sg) => { const q = signalPose(sg); return q ? [{ x: q.x, y: q.y, z: q.z, red: sg.red, heading: q.heading, kind: sg.kind ?? 'block', lamps: lamps(sg.kind, aspectOf(sg)), scale: state.system.track === 'lego' ? 2.1 : 1 }] : []; }) });
  app.v3.setTrains(trainViews());
  // in the Drive tab, a click on a signal or a turnout in 3D works it, as on the plan
  app.v3.setPicker(state.mode === 'drive' ? (x, y) => { if (pickAt(x, y)) { computeAspects(); startLoop(); } render(); } : null);
  // in the Track tab the track is edited in 3D as on the plan
  syncEditor3d(); refresh3d(); hint3d();
}
export function show3d(on: boolean) {
  if (!on && app.cabId != null) leaveCab();
  if (!on && app.brush) setBrush(null);
  // the track selection stays: the track can be edited in 3D as well
  if (on) { cancelDrag(); app.areaTool = null; if (state.mode !== 'track') { sel.clear(); app.selConn = null; app.selScenery = null; app.selSignal = null; } app.selArea = null; app.note = ''; }
  if (on && !app.v3) {
    document.body.dataset.view = '3d';
    app.v3 = createView(canvas3d);
    if (!app.v3) { document.body.dataset.view = '2d'; app.note = 'The 3D view does not work in this browser (no WebGL).'; return render(); }
  }
  app.is3d = on;
  document.body.dataset.view = on ? '3d' : '2d';
  syncEditor3d();
  if (on) { syncBrush3d(); app.v3!.resize(); app.v3!.setWeather((ui.weather ?? 'clear') as WeatherKind); app.v3!.setTime(ui.hour); update3d(); }
  if (location.hash === '#debug') Object.assign(window, { modelspoor: { ...(window as unknown as { modelspoor?: object }).modelspoor, view: app.v3, tunnels: () => app.tun, state, trains: trainViews, setHour, setWeather } });
  render();
}

// Time of day: a slider, and a clock that runs a whole day in a chosen time (six minutes unless set)
const daySlider = $<HTMLInputElement>('#daytime'), dayText = $<HTMLOutputElement>('#daytime-text'), dayRun = $<HTMLButtonElement>('#daytime-run');
const daySpeed = $<HTMLSelectElement>('#daytime-speed');
/** Minutes for a whole day at the chosen clock speed. */
const dayMinutes = () => (ui.daySpeed && ui.daySpeed > 0 ? ui.daySpeed : 6);
let clock: number | null = null;
export function setHour(h: number, keep = true) {
  ui.hour = ((h % 24) + 24) % 24;
  daySlider.value = String(ui.hour); dayText.value = clockText(ui.hour);
  app.v3?.setTime(ui.hour);
  if (keep) saveUi();
}
function runClock(on: boolean) {
  if (clock != null) { clearInterval(clock); clock = null; }
  dayRun.classList.toggle('on', on); dayRun.textContent = on ? '❚❚' : '▶';
  // ticks ten times a second; each tick moves the clock 24 h / (minutes × 600 ticks)
  if (on) clock = window.setInterval(() => { if (app.is3d) setHour(ui.hour + 24 / (dayMinutes() * 600), false); }, 100);
  else saveUi();
}

const weatherSel = $<HTMLSelectElement>('#weather');
export function setWeather(k: WeatherKind) {
  ui.weather = k; weatherSel.value = k; saveUi();
  app.v3?.setWeather(k);
}

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  setHour(ui.hour ?? 14, false);
  weatherSel.value = ui.weather ?? 'clear';
  weatherSel.addEventListener('change', () => setWeather(weatherSel.value as WeatherKind));
  daySlider.addEventListener('input', () => setHour(Number(daySlider.value)));
  dayRun.addEventListener('click', () => runClock(clock == null));
  daySpeed.value = String(dayMinutes());
  if (!daySpeed.value) daySpeed.value = '6';
  daySpeed.addEventListener('change', () => { ui.daySpeed = Number(daySpeed.value); saveUi(); });
  $('#cab-leave').addEventListener('click', leaveCab);
  $('#v2d').addEventListener('click', () => show3d(false));
  for (const b of document.querySelectorAll('.to2d')) b.addEventListener('click', () => show3d(false));
  $('#v3d').addEventListener('click', () => show3d(true));
}
