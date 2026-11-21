// Drive tab: running one or more trains in the simulation.
import { blockedBy, bodyPoints, buildNetwork, createTrain, poseAt, recompose, reverse, stepTrain, vehiclePoses } from '../sim.ts';
import { composition, gearUse, locoName, LOCOS, lookOf, newTrain, type TrainSpec, WAGONS } from '../trains.ts';
import { app, runningIds, sims, switches } from './context.ts';
import { renderDigital, tellSpeed } from './digital-panel.ts';
import { redAhead } from './signals.ts';
import { $, gear, save, state } from './state.ts';
import { enterCab, leaveCab, show3d, trainViews } from './view3d-panel.ts';

// Driving with one or more trains
const TRAIN_COLORS = ['#1d2a35', '#c2553a', '#2f6b9a', '#3f8f5f', '#b08a1e', '#7b4fa3'];
export const colorOf = (spec: TrainSpec) => TRAIN_COLORS[state.trains.indexOf(spec) % TRAIN_COLORS.length];
function ensureSim() {
  if (!app.net) { app.net = buildNetwork(state.pieces); sims.clear(); }
  for (const id of [...sims.keys()]) if (!state.trains.some((t) => t.id === id)) sims.delete(id);
  const routes = app.net.routes.length, n = state.trains.length;
  if (!routes) return;
  state.trains.forEach((spec, i) => {
    const vehicles = composition(spec), key = JSON.stringify(vehicles);
    const cur = sims.get(spec.id);
    if (cur?.key === key) return;
    // a different formation: the train stays where it is
    if (cur) { recompose(app.net!, cur.train, vehicles, switches); cur.key = key; return; }
    // spread the trains over the track
    const t = createTrain(app.net!, Math.floor((i * routes) / n) % routes, vehicles);
    stepTrain(app.net!, t, t.length + 5, switches);
    sims.set(spec.id, { train: t, key, waiting: false });
  });
}
export function switchMarks(u: number): string {
  if (state.mode !== 'drive') return '';
  ensureSim();
  const done = new Set<number>();
  let out = '';
  for (const [key, cands] of app.net!.byConn) {
    if (cands.length < 2) continue;
    const pick = cands[(switches[Number(key.split(':')[0])] ?? 0) % cands.length];
    if (done.has(pick)) continue;
    done.add(pick);
    const r = app.net!.routes[pick], pts: string[] = [];
    for (let d = 0; d <= r.length + 0.01; d += 6) { const q = poseAt(r, Math.min(d, r.length)); pts.push(`${q.x.toFixed(1)},${(-q.y).toFixed(1)}`); }
    out += `<polyline points="${pts.join(' ')}" fill="none" stroke="#c2553a" stroke-width="${Math.max(5, 3 * u).toFixed(1)}" stroke-linecap="round" pointer-events="none"/>`;
  }
  return out;
}
export function drawTrain() {
  const g = document.getElementById('dyn');
  if (!g) return;
  let out = '';
  if (state.mode === 'drive') for (const spec of state.trains) {
    const sim = sims.get(spec.id);
    if (!sim) continue;
    const colour = colorOf(spec);
    out += vehiclePoses(sim.train).map((v) => {
      // seen from above: the body in the model's colour, the roof down the middle, the train's colour as outline
      const h = v.len / 2, look = lookOf(v.model, v.loc), roof = look.roof ?? look.body;
      const steam = look.style.startsWith('steam');
      return `<g transform="translate(${v.x.toFixed(2)} ${(-v.y).toFixed(2)}) rotate(${(-v.angle).toFixed(2)})" pointer-events="none"><rect x="${-h}" y="-16.5" width="${v.len}" height="33" rx="6" fill="${look.body}" stroke="${colour}" stroke-width="3"/>` +
        (steam ? `<rect x="${-h + 30}" y="-10" width="${v.len - 42}" height="20" rx="10" fill="#3a3c40"/><circle cx="${h - 16}" r="4" fill="#111"/>` : `<rect x="${-h + 5}" y="-11" width="${v.len - 10}" height="22" rx="5" fill="${roof}" opacity=".85"/>`) +
        (v.loc && !steam ? `<rect x="${h - 9}" y="-11" width="5" height="22" rx="2" fill="#1d2730"/>` : '') + `</g>`;
    }).join('');
    const status = document.querySelector(`[data-status="${spec.id}"]`);
    if (status) status.textContent = !runningIds.has(spec.id) ? 'stopped' : sim.held ? 'waiting at a red signal' : sim.waiting ? 'waiting for the train ahead' : `running ${spec.speed} mm/s`;
  }
  g.innerHTML = out;
  if (app.is3d) app.v3?.setTrains(trainViews());
  $<HTMLElement>('#drive-info').textContent = !state.pieces.length ? 'Lay some track first.' : '';
}
function tick(t: number) {
  if (!runningIds.size || state.mode !== 'drive' || !app.net) { app.looping = false; return drawTrain(); }
  const dt = Math.min(0.05, (t - app.lastT) / 1000);
  app.lastT = t;
  const bodies = new Map([...sims].map(([id, s]) => [id, bodyPoints(s.train)]));
  for (const spec of state.trains) {
    const sim = sims.get(spec.id);
    if (!sim || !runningIds.has(spec.id)) continue;
    const others = [...bodies].filter(([id]) => id !== spec.id).flatMap(([, pts]) => pts);
    sim.held = redAhead(sim.train);
    sim.waiting = sim.held || blockedBy(app.net, sim.train, others, switches);
    if (!sim.waiting) { stepTrain(app.net, sim.train, spec.speed * dt, switches); bodies.set(spec.id, bodyPoints(sim.train)); }
  }
  drawTrain();
  requestAnimationFrame(tick);
}
export function startLoop() {
  if (app.looping || !runningIds.size) return;
  app.looping = true; app.lastT = performance.now();
  requestAnimationFrame(tick);
}
export function renderTrains() {
  ensureSim();
  renderDigital();
  const trackLen = app.ana.length, own = state.own.trains, have = gear(), use = gearUse(state.trains);
  const tag = (m: { article?: string; note?: string }) => (m.article ? ` · ${m.article}` : '');
  $('#trains').innerHTML = `<h2>Trains</h2>` + state.trains.map((spec, i) => {
    const len = sims.get(spec.id)?.train.length ?? 0, on = runningIds.has(spec.id);
    const opt = (l: (typeof LOCOS)[number]) => `<option value="${l.id}"${l.id === spec.loco ? ' selected' : ''}>${l.name} (${l.len} mm)${tag(l)}</option>`;
    // a locomotive already running in another train is no longer free
    const freeLoco = (l: (typeof LOCOS)[number]) => l.id === spec.loco || (have[l.id] ?? 0) - (use.get(l.id) ?? 0) > 0;
    const mine = LOCOS.filter((l) => (have[l.id] ?? 0) > 0);
    const locoOpts = (mine.length ? `<optgroup label="Owned">${mine.filter((l) => !own || freeLoco(l)).map(opt).join('')}</optgroup>` : '') +
      (own ? (LOCOS.some((l) => l.id === spec.loco) && !(have[spec.loco] > 0) ? `<optgroup label="Not owned">${opt(LOCOS.find((l) => l.id === spec.loco)!)}</optgroup>` : '')
        : (['steam', 'diesel', 'electric'] as const).map((kind) => `<optgroup label="${{ steam: 'Steam', diesel: 'Diesel', electric: 'Electric' }[kind]}">${LOCOS.filter((l) => l.kind === kind && !(have[l.id] > 0)).map(opt).join('')}</optgroup>`).join(''));
    const cars = spec.cars.map((id, k) => {
      const w = WAGONS.find((x) => x.id === id) ?? WAGONS[0];
      return `<div class="wagon"><span>${k + 1}. ${w.name}${tag(w)} <i>${w.len} mm</i></span><button data-act="car-del" data-i="${k}" title="Remove wagon">×</button></div>`;
    }).join('') || '<div class="hint" style="margin:0 0 4px">Locomotive only, no wagons.</div>';
    const left = (id: string) => (have[id] ?? 0) - (use.get(id) ?? 0);
    const addable = WAGONS.filter((w) => (own ? left(w.id) > 0 : true));
    const addOpts = addable.map((w) => `<option value="${w.id}">${w.name} (${w.len} mm)${tag(w)}${have[w.id] > 0 ? ` · ${Math.max(0, left(w.id))} left` : ''}</option>`).join('');
    const over = [...new Set([spec.loco, ...spec.cars])].filter((id) => id !== 'custom' && (use.get(id) ?? 0) > (have[id] ?? 0))
      .map((id) => LOCOS.find((l) => l.id === id)?.name ?? WAGONS.find((w) => w.id === id)?.name ?? id);
    const notes = [LOCOS.find((l) => l.id === spec.loco), ...spec.cars.map((id) => WAGONS.find((w) => w.id === id))].filter((m) => m?.note).map((m) => `${m!.article}: ${m!.note}`);
    return `<div class="train" data-train="${spec.id}">
      <div class="head"><i class="chip" style="background:${colorOf(spec)}"></i><b>Train ${i + 1}: ${locoName(spec)}</b><button data-act="del" title="Remove train">×</button></div>
      <label>Locomotive<select data-f="loco">${locoOpts}<option value="custom"${spec.loco === 'custom' ? ' selected' : ''}>Custom model…</option></select></label>
      ${spec.loco === 'custom' ? `<label>Locomotive length (mm)<input type="number" min="40" max="400" data-f="customLen" value="${spec.customLen}"></label>` : ''}
      <label style="margin-bottom:2px">Wagons</label>${cars}
      ${spec.cars.length < 20 ? `<select data-f="addcar" style="margin:2px 0 6px"><option value="">${addable.length ? '+ Add wagon…' : 'No owned wagons left'}</option>${addOpts}</select>` : ''}
      <label>Speed<input type="range" min="50" max="600" step="10" data-f="speed" value="${spec.speed}"></label>
      <div class="row"><button data-act="run">${on ? 'Pause' : 'Start'}</button><button data-act="rev">Reverse</button><button data-act="cab" title="Ride along in the driver's cab (3D)">${app.cabId === spec.id ? 'Leave cab' : 'Cab view'}</button></div>
      <div class="hint" style="margin-top:4px">Length ${Math.round(len)} mm · <span data-status="${spec.id}"></span></div>
      ${over.length ? `<div class="warn" style="font-weight:400">Not owned, or used more often than owned: ${[...new Set(over)].join(', ')}.</div>` : ''}
      ${notes.length ? `<div class="hint" style="margin-top:4px">${[...new Set(notes)].join('; ')}.</div>` : ''}
      ${len > trackLen && trackLen ? '<div class="warn">This train is longer than the track.</div>' : ''}
    </div>`;
  }).join('') + `<div class="row" style="margin-top:10px"><button id="train-add">+ Add train</button></div>`;
  drawTrain();
}
const specOf = (el: Element) => state.trains.find((t) => t.id === Number(el.closest('[data-train]')?.getAttribute('data-train')));

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  $('#trains').addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    if (el.id === 'train-add') {
      const fresh = newTrain(Math.max(0, ...state.trains.map((t) => t.id)) + 1);
      if (state.own.trains) {
        const use = gearUse(state.trains);
        fresh.loco = LOCOS.find((l) => (gear()[l.id] ?? 0) - (use.get(l.id) ?? 0) > 0)?.id ?? 'custom';
        fresh.cars = [];
      }
      state.trains.push(fresh);
      save(); return renderTrains();
    }
    const spec = specOf(el), act = el.dataset.act;
    if (!spec || !act) return;
    if (act === 'del') { state.trains = state.trains.filter((t) => t !== spec); runningIds.delete(spec.id); save(); }
    if (act === 'run') { if (runningIds.has(spec.id)) runningIds.delete(spec.id); else runningIds.add(spec.id); tellSpeed(spec); startLoop(); }
    if (act === 'car-del') { spec.cars.splice(Number(el.dataset.i), 1); save(); }
    if (act === 'rev') { const sim = sims.get(spec.id); if (sim) reverse(sim.train); }
    if (act === 'cab') {
      if (app.cabId === spec.id) leaveCab();
      else {
        // into 3D, in the cab of this train, and off it goes
        if (!app.is3d) show3d(true);
        if (app.v3) { enterCab(spec.id); if (!runningIds.has(spec.id)) { runningIds.add(spec.id); tellSpeed(spec); startLoop(); } }
      }
    }
    renderTrains();
  });
  $('#trains').addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement, spec = specOf(el);
    if (spec && el.dataset.f === 'speed') { spec.speed = Number(el.value); drawTrain(); if (runningIds.has(spec.id)) tellSpeed(spec); }
  });
  $('#trains').addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement, spec = specOf(el), f = el.dataset.f;
    if (!spec || !f) return;
    if (f === 'loco') spec.loco = el.value;
    else if (f === 'addcar') { if (el.value && spec.cars.length < 20) spec.cars.push(el.value); }
    else if (f === 'customLen') spec.customLen = Math.max(40, Math.min(400, Number(el.value) || 200));
    save();
    if (f !== 'speed') renderTrains();
  });
  $('#drive-start').addEventListener('click', () => { ensureSim(); for (const t of state.trains) if (sims.has(t.id)) { runningIds.add(t.id); tellSpeed(t); } startLoop(); renderTrains(); });
  $('#drive-pause').addEventListener('click', () => { runningIds.clear(); state.trains.forEach(tellSpeed); renderTrains(); });
  $('#drive-reset').addEventListener('click', () => { sims.clear(); renderTrains(); });
}
