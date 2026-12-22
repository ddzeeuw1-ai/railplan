// Drive tab: running one or more trains in the simulation.
import { followRailButtons } from './rail-buttons.ts';
import { ACCEL, BRAKE, Dispatcher } from '../auto.ts';
import { type Blocks, buildBlocks, plainRuns, underTrain } from '../blocks.ts';
import { worldConnectors } from '../layout.ts';
import { kindOf } from '../scenery.ts';
import { blockedBy, bodyPoints, buildNetwork, placeTrain, poseAt, recompose, reverse, stepTrain, vehiclePoses } from '../sim.ts';
import { composition, gearUse, locoName, LOCOS as ALL_LOCOS, locosFor, lookOf, newTrain, type TrainSpec, WAGONS as ALL_WAGONS, wagonsFor } from '../trains.ts';
import { app, runningIds, sims, switches, station } from './context.ts';
import { renderDigital, signalAddress, tellSpeed, turnoutAddress } from './digital-panel.ts';
import { render } from './plan.ts';
import { computeAspects, releasePassed, turnoutLevers } from './control.ts';
import { renderSignalBox } from './signal-box.ts';
import { redAhead } from './signals.ts';
import { $, gear, save, state } from './state.ts';
import { enterCab, leaveCab, show3d, trainViews } from './view3d-panel.ts';

// Driving with one or more trains
const TRAIN_COLORS = ['#1d2a35', '#c2553a', '#2f6b9a', '#3f8f5f', '#b08a1e', '#7b4fa3'];
export const colorOf = (spec: TrainSpec) => TRAIN_COLORS[state.trains.indexOf(spec) % TRAIN_COLORS.length];
function ensureSim() {
  if (!app.net) { app.net = buildNetwork(state.pieces); sims.clear(); }
  for (const id of [...sims.keys()]) if (!state.trains.some((t) => t.id === id)) sims.delete(id);
  const routes = app.net.routes.length, n = state.trains.length, placed: number[] = [];
  if (!routes) return;
  state.trains.forEach((spec, i) => {
    const vehicles = composition(spec), key = JSON.stringify(vehicles);
    const cur = sims.get(spec.id);
    if (cur?.key === key) return;
    // a different formation: the train stays where it is
    if (cur) { recompose(app.net!, cur.train, vehicles, switches); cur.key = key; return; }
    // spread the trains over the track, each whole and clear of the others
    const others = [...sims.values()].flatMap((s) => bodyPoints(s.train, 10));
    const t = placeTrain(app.net!, vehicles, others, Math.floor((i * routes) / n) % routes, switches, [...sims.values()].map((s) => s.train));
    sims.set(spec.id, { train: t, key, waiting: false });
    placed.push(spec.id);
  });
  if (placed.length) spreadOverBlocks(placed);
}
/**
 * Trains just put on the track each get blocks of their own: placed only by distance, a train
 * could stand in the block whose far end another train occupies, and it then sat still at the
 * start until that one had pulled away.
 */
function spreadOverBlocks(placed: number[]) {
  ensureBlocks();
  const net = app.net!, blocks = app.blocks;
  if (!blocks) return;
  const under = (id: number) => underTrain(net, blocks, sims.get(id)!.train);
  state.trains.forEach((spec, i) => {
    if (!placed.includes(spec.id)) return;
    const mine = under(spec.id), rest = [...sims.keys()].filter((id) => id !== spec.id);
    const taken = new Set(rest.flatMap((id) => [...under(id)]));
    if (![...mine].some((s) => taken.has(s))) return;
    const cur = sims.get(spec.id)!, others = rest.flatMap((id) => bodyPoints(sims.get(id)!.train, 10));
    const t = placeTrain(net, cur.train.vehicles, others, Math.floor((i * net.routes.length) / state.trains.length) % net.routes.length, switches,
      rest.map((id) => sims.get(id)!.train), (c) => ![...underTrain(net, blocks, c)].some((s) => taken.has(s)));
    if (![...underTrain(net, blocks, t)].some((s) => taken.has(s))) cur.train = t;
  });
}
/** Blocks and dispatcher, rebuilt when the track, the signals, the platforms or the longest train change. */
export function ensureBlocks(): void {
  if (!app.net) return;
  // blocks of about the shortest train: a longer train waits over several of them
  const lengths = [...sims.values()].map((s) => s.train.length + 60), longest = Math.max(600, ...lengths);
  const shortest = lengths.length ? Math.max(600, Math.min(...lengths)) : 600;
  const platforms = state.scenery.filter((q) => kindOf(q.kind)?.group === 'platform').map((q) => [q.x, q.y].map(Math.round).join(','));
  const key = JSON.stringify([state.signals.map((sg) => `${sg.piece}:${sg.conn}`), Math.ceil(shortest / 50), Math.ceil(longest / 50), platforms]);
  if (app.blocks && app.disp?.net === app.net && app.blocksKey === key) return;
  app.blocks = buildBlocks(state.pieces, app.net, { signals: state.signals.filter((sg) => sg.kind !== 'distant'), split: shortest, scenery: state.scenery });
  app.blocksKey = key;
  app.disp = new Dispatcher(app.net, app.blocks);
  app.disp.dwell = state.drive.dwell;
  sectionPaths = new WeakMap();
}
let sectionPaths = new WeakMap<Blocks, string[]>();
/** SVG path of every section, along its track. */
function pathsOf(b: Blocks): string[] {
  let out = sectionPaths.get(b);
  if (out) return out;
  out = b.sections.map((sec) => app.net!.routes.filter((r) => sec.pieces.includes(r.piece)).map((r) => {
    const pts: string[] = [];
    for (let d = 0; d <= r.length + 0.01; d += 10) { const q = poseAt(r, Math.min(d, r.length)); pts.push(`${q.x.toFixed(1)},${(-q.y).toFixed(1)}`); }
    return `M${pts.join('L')}`;
  }).join(''));
  sectionPaths.set(b, out);
  return out;
}
/** Occupied and reserved blocks, under the trains. */
function blockOverlay(): string {
  if (!state.drive.showBlocks || !app.blocks || !app.disp || !app.net) return '';
  const paths = pathsOf(app.blocks), out: string[] = [];
  const occupied = new Set<number>();
  for (const s of sims.values()) for (const b of underTrain(app.net, app.blocks, s.train)) occupied.add(b);
  app.blocks.sections.forEach((sec, i) => {
    const holder = app.disp!.holder(i), spec = holder != null ? state.trains.find((t) => t.id === holder) : undefined;
    if (!spec && !occupied.has(i)) return;
    const colour = spec ? colorOf(spec) : '#e0342c';
    out.push(`<path d="${paths[i]}" fill="none" stroke="${colour}" stroke-opacity="${occupied.has(i) ? 0.38 : 0.2}" stroke-width="40" stroke-linecap="butt" pointer-events="none"/>`);
  });
  return out.join('');
}
/** Short marks across the track where one block ends and the next begins. */
function blockEnds(u: number): string {
  if (!state.drive.showBlocks || !app.blocks || !app.net) return '';
  let out = '';
  const seen = new Set<string>();
  for (const p of state.pieces) for (const c of worldConnectors(p)) {
    const m = app.net.mate.get(`${p.id}:${c.conn}`);
    if (!m || seen.has(m)) continue;
    seen.add(`${p.id}:${c.conn}`);
    const a = app.blocks.of.get(p.id), b = app.blocks.of.get(Number(m.split(':')[0]));
    if (a === b || app.blocks.sections[a!].points || app.blocks.sections[b!].points) continue;
    const h = (c.heading * Math.PI) / 180, nx = -Math.sin(h) * 26, ny = Math.cos(h) * 26;
    out += `<line x1="${(c.x + nx).toFixed(1)}" y1="${(-(c.y + ny)).toFixed(1)}" x2="${(c.x - nx).toFixed(1)}" y2="${(-(c.y - ny)).toFixed(1)}" stroke="#6b7680" stroke-width="${Math.max(3, 1.5 * u).toFixed(1)}" stroke-linecap="round" pointer-events="none"/>`;
  }
  return out;
}
export function switchMarks(u: number): string {
  if (state.mode !== 'drive') return '';
  ensureSim();
  ensureBlocks();
  const done = new Set<number>();
  let out = blockEnds(u);
  for (const [key, cands] of app.net!.byConn) {
    if (cands.length < 2) continue;
    const pick = cands[(switches[Number(key.split(':')[0])] ?? 0) % cands.length];
    if (done.has(pick)) continue;
    done.add(pick);
    const r = app.net!.routes[pick], pts: string[] = [];
    for (let d = 0; d <= r.length + 0.01; d += 6) { const q = poseAt(r, Math.min(d, r.length)); pts.push(`${q.x.toFixed(1)},${(-q.y).toFixed(1)}`); }
    out += `<polyline points="${pts.join(' ')}" fill="none" stroke="#c2553a" stroke-width="${Math.max(5, 3 * u).toFixed(1)}" stroke-linecap="round" pointer-events="none"/>`;
  }
  // routes set by hand: a pale band along them
  for (const rt of app.routes) for (const ri of rt.routes) {
    const r = app.net!.routes[ri], pts: string[] = [];
    for (let d = 0; d <= r.length + 0.01; d += 10) { const q = poseAt(r, Math.min(d, r.length)); pts.push(`${q.x.toFixed(1)},${(-q.y).toFixed(1)}`); }
    out += `<polyline points="${pts.join(' ')}" fill="none" stroke="#2fb35a" stroke-opacity=".35" stroke-width="34" pointer-events="none"/>`;
  }
  return out + turnoutLevers(u);
}
export function drawTrain() {
  const g = document.getElementById('dyn');
  if (!g) return;
  let out = state.mode === 'drive' ? blockOverlay() : '';
  if (state.mode === 'drive') for (const spec of state.trains) {
    const sim = sims.get(spec.id);
    if (!sim) continue;
    const colour = colorOf(spec);
    out += vehiclePoses(sim.train).map((v) => {
      // seen from above: the body in the model's colour, the roof down the middle, the train's colour as outline
      const h = v.len / 2, look = lookOf(v.model, v.loc), roof = look.roof ?? look.body;
      const steam = look.style.startsWith('steam') || look.style === 'lego-steam';
      const W = look.style.startsWith('lego') ? 48 : 33;
      return `<g transform="translate(${v.x.toFixed(2)} ${(-v.y).toFixed(2)}) rotate(${(-v.angle).toFixed(2)})" pointer-events="none"><rect x="${-h}" y="${-W / 2}" width="${v.len}" height="${W}" rx="6" fill="${look.body}" stroke="${colour}" stroke-width="3"/>` +
        (steam ? `<rect x="${-h + 30}" y="-10" width="${v.len - 42}" height="20" rx="10" fill="#3a3c40"/><circle cx="${h - 16}" r="4" fill="#111"/>` : `<rect x="${-h + 5}" y="-11" width="${v.len - 10}" height="22" rx="5" fill="${roof}" opacity=".85"/>`) +
        (v.loc && !steam ? `<rect x="${h - 9}" y="-11" width="5" height="22" rx="2" fill="#1d2730"/>` : '') + `</g>`;
    }).join('');
    const status = document.querySelector(`[data-status="${spec.id}"]`);
    if (status) status.textContent = spec.auto ? (runningIds.has(spec.id) ? app.disp?.states.get(spec.id)?.status || 'automatic' : 'automatic, stopped')
      : !runningIds.has(spec.id) ? ((sim.v ?? 0) > 1 ? 'slowing down' : 'stopped') : sim.held ? 'waiting at a red signal' : sim.waiting ? 'waiting for the train ahead' : `running ${Math.round(sim.v ?? spec.speed)} mm/s`;
  }
  g.innerHTML = out;
  if (app.is3d) app.v3?.setTrains(trainViews());
  $<HTMLElement>('#drive-info').textContent = !state.pieces.length ? 'Lay some track first.' : '';
}
/** Is anything still moving or about to: running trains, or trains still slowing down? */
const busy = () => runningIds.size > 0 || [...sims.values()].some((s) => (s.v ?? 0) > 0.5);
function tick(t: number) {
  if (!busy() || state.mode !== 'drive' || !app.net) { app.looping = false; return drawTrain(); }
  const dt = Math.min(0.05, (t - app.lastT) / 1000);
  app.lastT = t;
  ensureBlocks();
  const disp = app.disp!;
  disp.dwell = state.drive.dwell;
  // trains run by the dispatcher (those driven by hand only count as occupying their blocks)
  const driven = state.trains.filter((spec) => sims.has(spec.id)).map((spec) => ({ id: spec.id, train: sims.get(spec.id)!.train, speed: spec.speed, auto: !!spec.auto, running: runningIds.has(spec.id) }));
  const turned = disp.step(driven, dt, switches);
  for (const id of turned) station.send({ kind: 'accessory', protocol: 'mm2', address: turnoutAddress(id), position: switches[id] % 2 === 0 ? 1 : 0 });
  for (const spec of state.trains) if (spec.auto) { const sim = sims.get(spec.id); if (sim) sim.v = disp.states.get(spec.id)?.v ?? 0; }
  // automatic block signals: red when the block beyond is taken
  let aspects = false;
  if (state.drive.autoSignals && app.blocks) {
    const occ = new Map([...sims].map(([id, s]) => [id, underTrain(app.net!, app.blocks!, s.train)]));
    for (const sg of state.signals) {
      if (sg.kind === 'distant') continue;
      const before = disp.holder(app.blocks.of.get(sg.piece) ?? -1);
      const red = !disp.clear(sg.piece, sg.conn, before, occ);
      if (red !== sg.red) { sg.red = red; aspects = true; station.send({ kind: 'accessory', protocol: 'mm2', address: signalAddress(sg), position: red ? 0 : 1 }); }
    }
  }
  // trains driven by hand: they speed up and slow down gently, and stop at once for a red signal or a train ahead
  const bodies = new Map([...sims].map(([id, s]) => [id, bodyPoints(s.train)]));
  for (const spec of state.trains) {
    const sim = sims.get(spec.id);
    if (!sim || spec.auto) continue;
    const want = runningIds.has(spec.id) ? spec.speed : 0;
    let v = sim.v ?? 0;
    if (!want && v < 0.5) { sim.v = 0; continue; }
    const others = [...bodies].filter(([id]) => id !== spec.id).flatMap(([, pts]) => pts);
    sim.held = redAhead(sim.train);
    sim.waiting = sim.held || blockedBy(app.net, sim.train, others, switches);
    // stuck against another train for a few seconds (not at a signal): this one turns back
    sim.stuck = sim.waiting && !sim.held && want ? (sim.stuck ?? 0) + dt : 0;
    if ((sim.stuck ?? 0) > 3 + (state.trains.indexOf(spec) % 4) * 1.5) {
      reverse(sim.train); sim.stuck = 0; sim.waiting = false; v = 0;
      app.note = `Train ${state.trains.indexOf(spec) + 1} was stuck against another train and turned back.`;
      bodies.set(spec.id, bodyPoints(sim.train));
      turned.push(-1); // draw the plan again, with the note
    }
    v = sim.waiting ? 0 : v < want ? Math.min(want, v + ACCEL * dt) : Math.max(want, v - BRAKE * dt);
    sim.v = v;
    if (v > 0) { stepTrain(app.net, sim.train, v * dt, switches); bodies.set(spec.id, bodyPoints(sim.train)); }
  }
  releasePassed();
  if (turned.length || aspects) { computeAspects(); render(); }
  else { drawTrain(); renderSignalBox(); followRailButtons(); }
  requestAnimationFrame(tick);
}
export function startLoop() {
  if (app.looping || !busy()) return;
  app.looping = true; app.lastT = performance.now();
  requestAnimationFrame(tick);
}
/** The stops and blocks the dispatcher works with, listed on the left. */
function renderStops() {
  const box = document.getElementById('stops');
  if (!box) return;
  ensureBlocks();
  const b = app.blocks;
  if (!b) { box.innerHTML = '<div class="hint">Lay some track first.</div>'; return; }
  const stops = b.sections.filter((s) => s.stop), plain = b.sections.filter((s) => !s.points);
  const longest = Math.max(0, ...state.trains.map((t) => sims.get(t.id)?.train.length ?? 0));
  const fits = (s: { length: number }) => s.length >= longest + 20;
  // how many trains of the average length fit between points, one behind the other
  const autoLens = state.trains.filter((t) => t.auto && sims.has(t.id)).map((t) => sims.get(t.id)!.train.length);
  const autos = autoLens.length, mean = autos ? autoLens.reduce((a, x) => a + x, 0) / autos : longest;
  const waitable = plainRuns(app.net!, b).reduce((n, l) => n + Math.floor(l / (mean + 20)), 0);
  box.innerHTML = (stops.length
    ? stops.map((s) => `<div class="row"><span>${s.name}</span><i${fits(s) ? '' : ' class="short" title="Shorter than the longest train"'}>${(s.length / 1000).toFixed(2)} m</i></div>`).join('')
    : '<div class="hint">No stops yet: put platforms beside a track (Table tab), or lay a siding with a buffer stop.</div>') +
    `<div class="hint">${plain.length} blocks and ${b.sections.length - plain.length} sets of points; between points there is room for ${waitable} trains of ${Math.round(mean)} mm to wait. The longest train is ${Math.round(longest)} mm.</div>` +
    (autos && waitable < autos + 1 ? `<div class="warn" style="font-weight:400">With ${autos} automatic trains and room for ${waitable} to wait, trains can get stuck: each needs a free place ahead to move to. Use fewer or shorter trains, longer platform tracks, or more passing loops.</div>` : '');
}
export function renderTrains() {
  ensureSim();
  renderDigital();
  renderStops();
  const trackLen = app.ana.length, own = state.own.trains, have = gear(), use = gearUse(state.trains);
  const tag = (m: { article?: string; note?: string }) => (m.article ? ` · ${m.article}` : '');
  // only rolling stock for the project's track system (Märklin H0 or LEGO)
  const LOCOS = locosFor(state.system.track), WAGONS = wagonsFor(state.system.track).length ? wagonsFor(state.system.track) : ALL_WAGONS;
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
      const w = ALL_WAGONS.find((x) => x.id === id) ?? WAGONS[0];
      return `<div class="wagon"><span>${k + 1}. ${w.name}${tag(w)} <i>${w.len} mm</i></span><button data-act="car-del" data-i="${k}" title="Remove wagon">×</button></div>`;
    }).join('') || '<div class="hint" style="margin:0 0 4px">Locomotive only, no wagons.</div>';
    const left = (id: string) => (have[id] ?? 0) - (use.get(id) ?? 0);
    const addable = WAGONS.filter((w) => (own ? left(w.id) > 0 : true));
    const addOpts = addable.map((w) => `<option value="${w.id}">${w.name} (${w.len} mm)${tag(w)}${have[w.id] > 0 ? ` · ${Math.max(0, left(w.id))} left` : ''}</option>`).join('');
    const over = [...new Set([spec.loco, ...spec.cars])].filter((id) => id !== 'custom' && (use.get(id) ?? 0) > (have[id] ?? 0))
      .map((id) => ALL_LOCOS.find((l) => l.id === id)?.name ?? ALL_WAGONS.find((w) => w.id === id)?.name ?? id);
    const notes = [ALL_LOCOS.find((l) => l.id === spec.loco), ...spec.cars.map((id) => ALL_WAGONS.find((w) => w.id === id))].filter((m) => m?.note).map((m) => `${m!.article}: ${m!.note}`);
    return `<div class="train" data-train="${spec.id}">
      <div class="head"><i class="chip" style="background:${colorOf(spec)}"></i><b>Train ${i + 1}: ${locoName(spec)}</b><button data-act="del" title="Remove train">×</button></div>
      <div class="row modes"><button data-act="manual" class="${spec.auto ? '' : 'on'}" title="You set speed, turnouts and signals">By hand</button><button data-act="auto" class="${spec.auto ? 'on' : ''}" title="The dispatcher sends the train from block to block, sets the turnouts and stops at platforms and in sidings">Automatic</button></div>
      <label>Locomotive<select data-f="loco">${locoOpts}<option value="custom"${spec.loco === 'custom' ? ' selected' : ''}>Custom model…</option></select></label>
      ${spec.loco === 'custom' ? `<label>Locomotive length (mm)<input type="number" min="40" max="400" data-f="customLen" value="${spec.customLen}"></label>` : ''}
      <label style="margin-bottom:2px">Wagons</label>${cars}
      ${spec.cars.length < 20 ? `<select data-f="addcar" style="margin:2px 0 6px"><option value="">${addable.length ? '+ Add wagon…' : 'No owned wagons left'}</option>${addOpts}</select>` : ''}
      <label>${spec.auto ? 'Top speed' : 'Speed'}<input type="range" min="50" max="600" step="10" data-f="speed" value="${spec.speed}"></label>
      <div class="row"><button data-act="run">${on ? 'Pause' : 'Start'}</button><button data-act="rev">Reverse</button><button data-act="cab" title="Ride along in the driver's cab (3D)">${app.cabId === spec.id ? 'Leave cab' : 'Cab view'}</button></div>
      <div class="hint" style="margin-top:4px">Length ${Math.round(len)} mm · <span data-status="${spec.id}"></span></div>
      ${over.length && own ? `<div class="warn" style="font-weight:400">Not owned, or used more often than owned: ${[...new Set(over)].join(', ')}.</div>` : ''}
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
      if (state.system.track === 'lego') { fresh.loco = 'lego-60337'; fresh.cars = ['lego-60337-c', 'lego-60337-c']; fresh.speed = 300; }
      if (state.own.trains) {
        const use = gearUse(state.trains);
        fresh.loco = locosFor(state.system.track).find((l) => (gear()[l.id] ?? 0) - (use.get(l.id) ?? 0) > 0)?.id ?? 'custom';
        fresh.cars = [];
      }
      state.trains.push(fresh);
      save(); return renderTrains();
    }
    const spec = specOf(el), act = el.dataset.act;
    if (!spec || !act) return;
    if (act === 'del') { state.trains = state.trains.filter((t) => t !== spec); runningIds.delete(spec.id); save(); }
    if (act === 'run') { if (runningIds.has(spec.id)) runningIds.delete(spec.id); else runningIds.add(spec.id); tellSpeed(spec); startLoop(); }
    if (act === 'auto' || act === 'manual') {
      spec.auto = act === 'auto';
      if (!spec.auto) app.disp?.release(spec.id);
      save();
    }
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
  $('#drive-reset').addEventListener('click', () => { sims.clear(); app.disp = null; app.blocks = null; for (const sg of state.signals) if (state.drive.autoSignals) sg.red = false; renderTrains(); render(); });
  const auto = state.drive;
  $<HTMLInputElement>('#auto-signals').checked = auto.autoSignals;
  $<HTMLInputElement>('#show-blocks').checked = auto.showBlocks;
  $<HTMLSelectElement>('#dwell').value = String(auto.dwell);
  $('#auto-signals').addEventListener('change', (e) => { auto.autoSignals = (e.target as HTMLInputElement).checked; save(); startLoop(); render(); });
  $('#show-blocks').addEventListener('change', (e) => { auto.showBlocks = (e.target as HTMLInputElement).checked; save(); render(); });
  $('#dwell').addEventListener('change', (e) => { auto.dwell = Number((e.target as HTMLSelectElement).value); save(); });
  $('#drive-auto-all').addEventListener('click', () => {
    ensureSim();
    for (const t of state.trains) if (sims.has(t.id)) { t.auto = true; runningIds.add(t.id); tellSpeed(t); }
    save(); startLoop(); renderTrains();
  });
}
