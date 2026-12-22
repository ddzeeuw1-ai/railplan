// Working the turnouts and signals by hand, from the plan, from the list in the Drive tab or from
// the signal box: switch a turnout, set a signal to stop or clear, or set a whole route from one
// signal to the next (entrance–exit: drag from the first signal to the second), as a signaller
// would on an NX panel. Also places a full set of signals at logical places.
import { C_TRACK } from '../c-track.ts';
import { ASPECT_NAMES, aspects, diverging, KIND_NAMES, placeSignals } from '../signalling.ts';
import { buildNetwork, type Network, poseAt } from '../sim.ts';
import { worldSamples } from '../layout.ts';
import { app, runningIds, sims, snapshot, station, switches } from './context.ts';
import { signalAddress, turnoutAddress } from './digital-panel.ts';
import { toWorld } from './plan.ts';
import { renderSignalBox } from './signal-box.ts';
import { aspectOf, signalIcon, signalLabel, signalPose } from './signals.ts';
import { $, labelsOn, save, saveUi, state, ui, type Signal } from './state.ts';

/** A route set from one signal to another: shown on the plan and in the signal box until a train has passed. */
export interface SetRoute { from: number; to: number; routes: number[] }

/** Turnouts, crossings and slips (pieces with more than one way through). */
export const turnouts = () => state.pieces.filter((p) => C_TRACK[p.article].routes.length > 1 && C_TRACK[p.article].category !== 'crossing');
/** Short name of a turnout: P1, P2 … in laying order. */
export const turnoutLabel = (id: number) => `P${turnouts().findIndex((p) => p.id === id) + 1}`;
const net = (): Network => app.net ?? (app.net = buildNetwork(state.pieces));

/** Recomputes what every signal shows. */
export function computeAspects(): void {
  if (!state.signals.length || !state.pieces.length) { app.aspects = new Map(); return; }
  app.aspects = aspects(state.signals, net(), switches);
}

/** Is this turnout on a way reserved for an automatic train? Returns that train's number. */
function lockedBy(id: number): number | null {
  const holder = app.blocks && app.disp ? app.disp.holder(app.blocks.of.get(id) ?? -1) : undefined;
  const spec = holder != null ? state.trains.find((t) => t.id === holder && t.auto) : undefined;
  return spec ? state.trains.indexOf(spec) + 1 : null;
}
function sendTurnout(id: number) {
  station.send({ kind: 'accessory', protocol: 'mm2', address: turnoutAddress(id), position: (switches[id] ?? 0) % 2 === 0 ? 1 : 0 });
}
/** The number of the train standing on a piece, if any. */
function trainOn(id: number): number | null {
  if (!app.net) return null;
  for (const [tid, s] of sims) {
    const end = s.train.trail[s.train.trail.length - 1].cum;
    if (s.train.trail.some((q) => q.cum >= end - s.train.length && app.net!.routes[q.head.route]?.piece === id)) return state.trains.findIndex((x) => x.id === tid) + 1;
  }
  return null;
}
/** Why a turnout cannot be switched now, or null when it can. */
export function turnoutLock(id: number): string | null {
  const t = lockedBy(id);
  if (t != null) return `reserved for train ${t}`;
  const on = trainOn(id);
  return on != null ? `train ${on} is on it` : null;
}
/** Switches a turnout over; refuses (with a note) when an automatic train has it locked. */
export function toggleTurnout(id: number): boolean {
  const t = lockedBy(id);
  if (t != null) { app.note = `${turnoutLabel(id)} is locked: it is on the way reserved for train ${t}.`; return false; }
  // never under a train
  const on = trainOn(id);
  if (on != null) { app.note = `${turnoutLabel(id)} cannot be switched: train ${on} is on it.`; return false; }
  switches[id] = (switches[id] ?? 0) + 1;
  sendTurnout(id);
  app.routes = app.routes.filter((r) => !r.routes.some((ri) => net().routes[ri].piece === id));
  computeAspects();
  return true;
}
/** Sets a signal to stop or clear by hand (not a distant signal: that follows the signal ahead). */
export function toggleSignal(id: number): boolean {
  const sg = state.signals.find((x) => x.id === id);
  if (!sg) return false;
  if (sg.kind === 'distant') { app.note = 'A distant signal shows what the next main signal will show; set that one instead.'; return false; }
  if (state.drive.autoSignals) { app.note = 'The signals are automatic now. Turn off "Automatic block signals" to set them by hand.'; return false; }
  sg.red = !sg.red;
  station.send({ kind: 'accessory', protocol: 'mm2', address: signalAddress(sg), position: sg.red ? 0 : 1 });
  if (sg.red) app.routes = app.routes.filter((r) => r.from !== id);
  computeAspects(); save();
  return true;
}

/**
 * Sets a route from the entrance signal to the exit signal: finds the way (without reversing),
 * switches the turnouts on it and clears the entrance signal (and any signal in between).
 */
export function setRoute(fromId: number, toId: number): boolean {
  const from = state.signals.find((x) => x.id === fromId), to = state.signals.find((x) => x.id === toId);
  if (!from || !to || fromId === toId) return false;
  const n = net(), m = n.mate.get(`${from.piece}:${from.conn}`);
  if (!m) { app.note = 'There is no track beyond that signal.'; return false; }
  // breadth first over (route, direction), from just beyond the entrance signal; facing turnouts note their setting
  const [mp, mc] = m.split(':');
  type Node = { r: number; fwd: boolean };
  const key = (x: Node) => `${x.r}:${x.fwd ? 1 : 0}`;
  const prev = new Map<string, { from: string | null; set?: [number, number, number] }>();
  const todo: Node[] = [];
  const first = n.byConn.get(m)!;
  first.forEach((r, i) => { const s = { r, fwd: n.routes[r].from === mc }; prev.set(key(s), { from: null, set: first.length > 1 ? [Number(mp), i, first.length] : undefined }); todo.push(s); });
  let found: string | null = null;
  while (todo.length) {
    const cur = todo.shift()!, r = n.routes[cur.r], exit = cur.fwd ? r.to : r.from;
    if (r.piece === to.piece && exit === to.conn) { found = key(cur); break; }
    const nm = exit ? n.mate.get(`${r.piece}:${exit}`) : undefined;
    if (!nm || prev.size > 4000) continue;
    const [np, nc] = nm.split(':'), cands = n.byConn.get(nm)!;
    cands.forEach((ci, i) => {
      const nx = { r: ci, fwd: n.routes[ci].from === nc }, k = key(nx);
      if (prev.has(k)) return;
      prev.set(k, { from: key(cur), set: cands.length > 1 ? [Number(np), i, cands.length] : undefined }); todo.push(nx);
    });
  }
  if (!found) { app.note = 'No way from that signal to the other one without reversing. Drag from a signal to the next signal in the running direction.'; return false; }
  const chain: number[] = [], sets: [number, number, number][] = [];
  for (let k: string | null = found; k; k = prev.get(k)?.from ?? null) {
    chain.unshift(Number(k.split(':')[0]));
    const st = prev.get(k)?.set;
    if (st) sets.unshift(st);
  }
  for (const [p] of sets) { const t = lockedBy(p); if (t != null) { app.note = `${turnoutLabel(p)} is locked by train ${t}; the route cannot be set now.`; return false; } }
  for (const [p, i, len] of sets) { const t = trainOn(p); if (t != null && (switches[p] ?? 0) % len !== i) { app.note = `${turnoutLabel(p)} has train ${t} on it; the route cannot be set now.`; return false; } }
  for (const [p, i, len] of sets) if ((switches[p] ?? 0) % len !== i) { switches[p] = i; sendTurnout(p); }
  // clear the entrance signal and those in between (by hand; automatic signals clear by themselves)
  if (!state.drive.autoSignals) for (const sg of state.signals) {
    if (sg.kind === 'distant' || !sg.red) continue;
    if (sg.id === fromId || chain.some((ri) => { const r = n.routes[ri]; return r.piece === sg.piece && (r.to === sg.conn || r.from === sg.conn) && sg.id !== toId; })) {
      sg.red = false; station.send({ kind: 'accessory', protocol: 'mm2', address: signalAddress(sg), position: 1 });
    }
  }
  app.routes = [...app.routes.filter((r) => r.from !== fromId), { from: fromId, to: toId, routes: chain }];
  computeAspects(); save();
  app.note = `Route set from ${labelOf(from)} to ${labelOf(to)}${sets.length ? `, over ${sets.map(([p]) => turnoutLabel(p)).join(', ')}` : ''}.`;
  return true;

}
const labelOf = (sg: Signal) => {
  const k = sg.kind ?? 'block', letter = { block: 'B', entry: 'E', exit: 'X', distant: 'D', shunt: 'S' }[k];
  return letter + state.signals.filter((x) => (x.kind ?? 'block') === k && x.id <= sg.id).length;
};

/**
 * The routes that can be set from a signal: every signal (that stops trains) reached next, running
 * on from it in its direction, over any setting of the turnouts.
 */
export function routesFrom(fromId: number): number[] {
  const from = state.signals.find((x) => x.id === fromId);
  if (!from || from.kind === 'distant') return [];
  const n = net(), m = n.mate.get(`${from.piece}:${from.conn}`);
  if (!m) return [];
  const at = new Map(state.signals.filter((x) => x.kind !== 'distant').map((x) => [`${x.piece}:${x.conn}`, x.id]));
  const [, mc] = m.split(':'), seen = new Set<string>(), out = new Set<number>();
  const todo = (n.byConn.get(m) ?? []).map((r) => ({ r, fwd: n.routes[r].from === mc, d: 0 }));
  while (todo.length) {
    const cur = todo.shift()!, key = `${cur.r}:${cur.fwd}`;
    if (seen.has(key) || cur.d > 12000) continue;
    seen.add(key);
    const r = n.routes[cur.r], exit = cur.fwd ? r.to : r.from;
    const hit = exit ? at.get(`${r.piece}:${exit}`) : undefined;
    if (hit != null && hit !== fromId) { out.add(hit); continue; }
    const nm = exit ? n.mate.get(`${r.piece}:${exit}`) : undefined;
    if (!nm) continue;
    const [, nc] = nm.split(':');
    for (const ci of n.byConn.get(nm) ?? []) todo.push({ r: ci, fwd: n.routes[ci].from === nc, d: cur.d + r.length });
  }
  return [...out];
}
/** Cancels the routes set by hand: their entrance signals go back to stop. */
export function cancelRoutes() {
  for (const rt of app.routes) {
    const sg = state.signals.find((x) => x.id === rt.from);
    if (sg && !state.drive.autoSignals && !sg.red) { sg.red = true; station.send({ kind: 'accessory', protocol: 'mm2', address: signalAddress(sg), position: 0 }); }
  }
  app.routes = []; computeAspects(); save();
}
/** A click on the layout (in 3D): the signal or turnout nearest the point, if one is close. */
export function pickAt(x: number, y: number): boolean {
  const reach = state.system.track === 'lego' ? 110 : 60;
  let best: { d: number; act: () => boolean } | null = null;
  for (const sg of state.signals) {
    const q = signalPose(sg);
    if (!q) continue;
    const d = Math.hypot(q.x - x, q.y - y);
    if (d < reach && (!best || d < best.d)) best = { d, act: () => toggleSignal(sg.id) };
  }
  for (const p of turnouts()) {
    // distance to the turnout's own track; a little less than to a signal, so the signal wins beside it
    const d = Math.min(...worldSamples(p).map((q) => Math.hypot(q.x - x, q.y - y))) + 10;
    if (d < reach && (!best || d < best.d)) best = { d, act: () => toggleTurnout(p.id) };
  }
  return best ? best.act() : false;
}

/** Once a train has passed the entrance signal of a route set by hand, the route is released and the signal goes back to stop. */
export function releasePassed(): void {
  if (!app.routes.length || !app.net) return;
  for (const rt of [...app.routes]) {
    const first = app.net.routes[rt.routes[0]];
    const passed = [...sims.values()].some((s) => s.train.trail.slice(-40).some((p) => app.net!.routes[p.head.route]?.piece === first.piece));
    if (!passed) continue;
    app.routes = app.routes.filter((r) => r !== rt);
    const sg = state.signals.find((x) => x.id === rt.from);
    if (sg && !state.drive.autoSignals && !sg.red && runningIds.size) { sg.red = true; station.send({ kind: 'accessory', protocol: 'mm2', address: signalAddress(sg), position: 0 }); }
  }
}

/** Replaces the signals with a full set at logical places (undo brings the old ones back). */
export function placeAllSignals(undoable = true): number {
  if (!state.pieces.length) { app.note = 'Lay some track first.'; return 0; }
  if (undoable) snapshot();
  const lengths = [...sims.values()].map((s) => s.train.length);
  const split = Math.max(700, ...lengths.map((l) => l + 80));
  const placed = placeSignals(state.pieces, buildNetwork(state.pieces), state.scenery, split);
  state.signals = placed.map((s, i) => ({ id: i + 1, ...s, red: false }));
  app.routes = []; app.blocks = null; app.disp = null;
  computeAspects(); save();
  const count = (k: string) => placed.filter((s) => s.kind === k).length;
  app.note = `${placed.length} signals placed: ${count('entry')} entry, ${count('exit')} exit, ${count('block')} block, ${count('distant')} distant and ${count('shunt')} shunting signals. All show clear; set them by hand, or turn on automatic block signals in the Drive tab.`;
  return placed.length;
}
/** The pick of a turnout: which way it lies (index of the route from its facing end), and whether that is the diverging track. */
export function turnoutState(id: number): { diverging: boolean; route: number } | null {
  const n = net(), p = state.pieces.find((q) => q.id === id);
  if (!p) return null;
  const def = C_TRACK[p.article], key = `${id}:${def.routes[0].from}`, cands = n.byConn.get(key) ?? [];
  if (cands.length < 2) return null;
  const route = cands[(switches[id] ?? 0) % cands.length];
  return { route, diverging: diverging(n, route) };
}
/** Clickable levers beside every turnout on the plan (Drive tab): the set leg is drawn, the name beside it. */
export function turnoutLevers(u: number): string {
  const f = (x: number) => x.toFixed(1), k = Math.max(1, 0.8 * u);
  return turnouts().map((p) => {
    const st = turnoutState(p.id);
    if (!st) return '';
    const n = net(), r = n.routes[st.route], a = poseAt(r, 0);
    const legs = (n.byConn.get(`${p.id}:${r.from}`) ?? []).map((ri) => n.routes[ri]);
    const div = legs.find((x) => diverging(n, n.routes.indexOf(x))) ?? legs[1] ?? r;
    // the lever stands beside the frog, on the side away from the diverging track
    const h = (a.heading * Math.PI) / 180, ux = Math.cos(h), uy = Math.sin(h), lx = -uy, ly = ux;
    const dp = poseAt(div, Math.min(div.length, 150));
    const divSide = Math.sign((dp.x - a.x) * lx + (dp.y - a.y) * ly) || 1;
    const cx = a.x + ux * 45 - lx * divSide * 46, cy = a.y + uy * 45 - ly * divSide * 46;
    // the stroke inside points along the track, turned towards the diverging side when set that way
    const ang = h + (st.diverging ? divSide * 0.5 : 0), L = 9 * k;
    const tip = { x: cx + Math.cos(ang) * L, y: cy + Math.sin(ang) * L }, tail = { x: cx - Math.cos(h) * L, y: cy - Math.sin(h) * L };
    return `<g data-turnout="${p.id}" style="cursor:pointer"><title>${turnoutLabel(p.id)}: ${st.diverging ? 'diverging' : 'straight'} — click to switch</title><circle cx="${f(cx)}" cy="${f(-cy)}" r="${f(13 * k)}" fill="${st.diverging ? '#f2b300' : '#fbfaf5'}" stroke="#1d2a35" stroke-width="${f(1.6 * k)}"/>` +
      `<polyline points="${f(tail.x)},${f(-tail.y)} ${f(cx)},${f(-cy)} ${f(tip.x)},${f(-tip.y)}" fill="none" stroke="#1d2a35" stroke-width="${f(2.4 * k)}" stroke-linecap="round" stroke-linejoin="round"/>` +
      (u < 2.2 && labelsOn() ? `<text x="${f(cx)}" y="${f(-cy + 25 * k)}" font-size="${f(10 * k)}" text-anchor="middle" fill="#4a5560">${turnoutLabel(p.id)}</text>` : '') + '</g>';
  }).join('');
}
/** The list of signals and turnouts in the Drive tab. */
export function renderControlList() {
  const box = document.getElementById('control-list');
  if (!box) return;
  const sigs = [...state.signals].sort((a, b) => (a.kind ?? 'block').localeCompare(b.kind ?? 'block') || a.id - b.id);
  const tos = turnouts();
  // one line in the panel; the full list folds away under it (and the signal box shows it all)
  const sum = document.getElementById('control-sum');
  if (sum) {
    const red = sigs.filter((sg) => sg.kind !== 'distant' && aspectOf(sg) === 'stop').length;
    const div = tos.filter((p) => turnoutState(p.id)?.diverging).length;
    const count = [sigs.length === 1 ? '1 signal' : `${sigs.length} signals`, tos.length === 1 ? '1 turnout' : `${tos.length} turnouts`].join(' · ');
    const now = [red ? (red === 1 ? '1 signal at stop' : `${red} signals at stop`) : 'All signals clear', div ? (div === 1 ? '1 turnout diverging' : `${div} turnouts diverging`) : ''].filter(Boolean).join(' · ');
    sum.hidden = !sigs.length && !tos.length;
    sum.dataset.state = red ? 'stop' : 'clear';
    sum.innerHTML = `<span><b>${count}</b><br>${now}</span>`;
  }
  box.innerHTML = (sigs.length ? '<h3>Signals</h3>' + sigs.map((sg) => {
    const a = aspectOf(sg);
    return `<div class="row"><svg viewBox="-14 -22 28 44" width="16" height="26">${signalIcon(sg.kind, a)}</svg><b>${signalLabel(sg)}</b><span>${KIND_NAMES[sg.kind ?? 'block'].replace(' signal', '')}: ${a === 'slow' ? 'slow' : ASPECT_NAMES[a]}</span>${sg.kind === 'distant' ? '' : `<button data-sig-toggle="${sg.id}">${sg.red ? 'Clear' : 'Stop'}</button>`}</div>`;
  }).join('') : '<div class="hint">No signals yet. <i>Place signals</i> puts them at logical places, or drag them from the Track tab.</div>') +
    (tos.length ? '<h3>Turnouts</h3>' + tos.map((p) => {
      const st = turnoutState(p.id);
      return `<div class="row"><b>${turnoutLabel(p.id)}</b><span>${st?.diverging ? 'diverging' : 'straight'}</span><button data-turnout-toggle="${p.id}">Switch</button></div>`;
    }).join('') : '');
}
export function initControl(redraw: () => void, run: () => void) {
  const after = () => { computeAspects(); run(); redraw(); };
  document.addEventListener('click', (e) => {
    const t = e.target as Element;
    if (t.closest('#signals-auto, #signals-auto-drive')) { placeAllSignals(); return after(); }
    if (t.closest('#signal-box-toggle, #signal-box-open')) { ui.signalBox = !ui.signalBox; saveUi(); return redraw(); }
    if (t.closest('#signal-box-close')) { ui.signalBox = false; saveUi(); return redraw(); }
    const sb = t.closest('[data-sig-toggle]');
    if (sb) { toggleSignal(Number(sb.getAttribute('data-sig-toggle'))); return after(); }
    const tb = t.closest('[data-turnout-toggle]');
    if (tb) { toggleTurnout(Number(tb.getAttribute('data-turnout-toggle'))); return after(); }
    const st = t.closest('[data-sbstyle]') as HTMLElement | null;
    if (st) { ui.signalBoxStyle = st.dataset.sbstyle as 'display' | 'levers' | 'buttons'; saveUi(); return renderSignalBox(true); }
  });
  // in the signal box, levers, turnouts and route buttons act on the press, not the click: while
  // trains run the panel is redrawn often, and a click needs the press and release on one element
  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const t = e.target as Element;
    if (!t.closest('#signal-box-svg')) return;
    const sl = t.closest('[data-sig-lever]');
    if (sl) { e.preventDefault(); toggleSignal(Number(sl.getAttribute('data-sig-lever'))); return after(); }
    const rb = t.closest('[data-route]');
    if (rb) { e.preventDefault(); const [a, b] = rb.getAttribute('data-route')!.split('>').map(Number); setRoute(a, b); return after(); }
    if (t.closest('[data-route-cancel]')) { e.preventDefault(); cancelRoutes(); app.note = 'All routes cancelled.'; return after(); }
    const inBox = t.closest('[data-turnout]');
    if (inBox) { e.preventDefault(); toggleTurnout(Number(inBox.getAttribute('data-turnout'))); return after(); }
  });
  // in the signal box: press on a signal, release on the same one (switch it) or on another (set the route)
  document.addEventListener('pointerdown', (e) => {
    const s = (e.target as Element).closest('#signal-box [data-signal]');
    if (s) { app.nxFrom = Number(s.getAttribute('data-signal')); e.preventDefault(); redraw(); }
  });
  window.addEventListener('pointerup', (e) => {
    if (app.nxFrom == null) return;
    const from = app.nxFrom;
    app.nxFrom = null;
    const g = document.getElementById('ghost'); if (g) g.innerHTML = '';
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-signal]');
    const to = el ? Number(el.getAttribute('data-signal')) : null;
    if (to === from) toggleSignal(from);
    else if (to != null) setRoute(from, to);
    else app.note = 'To set a route, drag from a signal and let go on the next signal ahead.';
    after();
  });
  // while dragging a route on the plan: a dashed line from the signal to the pointer
  window.addEventListener('pointermove', (e) => {
    if (app.nxFrom == null) return;
    const g = document.getElementById('ghost'), sg = state.signals.find((x) => x.id === app.nxFrom);
    const q = sg && signalPose(sg), svgEl = document.getElementById('plan') as unknown as SVGSVGElement | null;
    if (!g || !q || !svgEl || !(e.target as Element).closest('#plan')) return;
    const r = svgEl.getBoundingClientRect(), w = toWorld(e.clientX - r.left, e.clientY - r.top);
    g.innerHTML = `<line x1="${q.x}" y1="${-q.y}" x2="${w.x}" y2="${-w.y}" stroke="#c2553a" stroke-width="${(3 / state.view.s).toFixed(1)}" stroke-dasharray="${(8 / state.view.s).toFixed(1)}"/>`;
  });
  // the window can be moved by its title bar
  const box = $<HTMLElement>('#signal-box');
  let grab: { x: number; y: number; l: number; t: number } | null = null;
  box.querySelector('header')!.addEventListener('pointerdown', (e) => {
    if ((e.target as Element).closest('button')) return;
    const r = box.getBoundingClientRect();
    grab = { x: e.clientX, y: e.clientY, l: r.left, t: r.top };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  });
  window.addEventListener('pointermove', (e) => {
    if (!grab) return;
    // keep the title bar on screen, so the window can always be brought back
    box.style.left = `${Math.min(Math.max(0, grab.l + e.clientX - grab.x), window.innerWidth - 80)}px`;
    box.style.top = `${Math.min(Math.max(0, grab.t + e.clientY - grab.y), window.innerHeight - 32)}px`;
    box.style.bottom = 'auto';
  });
  window.addEventListener('pointerup', () => { grab = null; });
  new ResizeObserver(() => renderSignalBox(true)).observe(box);
}
