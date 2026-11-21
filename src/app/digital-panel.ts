// Drive tab: digital control through the Central Station bridge, with addresses and a command log.
import { C_TRACK } from '../c-track.ts';
import { toCsSpeed } from '../digital.ts';
import { locoName, type TrainSpec } from '../trains.ts';
import { runningIds, station } from './context.ts';
import { renderTrains } from './drive.ts';
import { $, save, Signal, state } from './state.ts';

// Digital: every command goes through the station (log, and with a bridge to the Central Station)
const turnoutIds = () => state.pieces.filter((p) => C_TRACK[p.article].category === 'turnout').map((p) => p.id);
export const turnoutAddress = (id: number) => state.digital.turnouts[id] ?? turnoutIds().indexOf(id) + 1;
export const signalAddress = (sg: Signal) => sg.address ?? 100 + sg.id;
const locoAddress = (spec: TrainSpec) => ({ protocol: spec.protocol ?? 'mm2', address: spec.address ?? spec.id });
export function tellSpeed(spec: TrainSpec) {
  station.send({ kind: 'speed', loco: locoAddress(spec), speed: runningIds.has(spec.id) ? toCsSpeed(spec.speed) : 0 });
}
export function renderDigital() {
  $('#dig-status').textContent = { simulation: 'simulation only', connecting: 'connecting…', connected: 'connected to the bridge', error: 'no connection to the bridge' }[station.state];
  $('#dig-connect').textContent = station.state === 'connected' || station.state === 'connecting' ? 'Disconnect' : 'Connect';
  const num = (kind: string, id: number, value: number) => `<input type="number" min="1" max="9999" data-adr="${kind}" data-id="${id}" value="${value}">`;
  const locs = state.trains.map((t, i) => `<div class="row"><span>Train ${i + 1} · ${locoName(t)}</span><select data-proto="${t.id}">${(['mm2', 'dcc', 'mfx'] as const).map((pr) => `<option value="${pr}"${(t.protocol ?? 'mm2') === pr ? ' selected' : ''}>${pr.toUpperCase()}</option>`).join('')}</select>${num('loc', t.id, locoAddress(t).address)}</div>`).join('');
  const turnoutRows = turnoutIds().map((id, i) => `<div class="row"><span>Turnout ${i + 1} · ${state.pieces.find((p) => p.id === id)!.article}</span>${num('turnout', id, turnoutAddress(id))}</div>`).join('');
  const signalRows = state.signals.map((sg, i) => `<div class="row"><span>Signal ${i + 1}</span>${num('signal', sg.id, signalAddress(sg))}</div>`).join('');
  const key = locs + turnoutRows + signalRows;
  const box = $<HTMLElement>('#dig-addresses');
  if (box.dataset.key !== key && !box.contains(document.activeElement)) { box.dataset.key = key; box.innerHTML = `${locs}${turnoutRows || ''}${signalRows || ''}`; }
  $('#dig-log').innerHTML = station.log.slice(0, 12).map((l) => `<div${l.sent ? ' class="sent"' : ''}><b>${l.text}</b><code>${l.hex}</code></div>`).join('') || '<div class="empty">No commands yet.</div>';
}

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  station.onChange = () => { if (state.mode === 'drive') renderDigital(); };
  station.onEvent((e) => { if (e.kind === 'power' && !e.on) { runningIds.clear(); renderTrains(); } });
  $<HTMLInputElement>('#dig-url').value = state.digital.url;
  $('#dig-connect').addEventListener('click', () => {
    if (station.state === 'connected' || station.state === 'connecting') return station.disconnect();
    state.digital.url = $<HTMLInputElement>('#dig-url').value.trim(); save();
    station.connect(state.digital.url);
  });
  $('#dig-stop').addEventListener('click', () => { runningIds.clear(); station.send({ kind: 'power', on: false }); renderTrains(); });
  $('#dig-go').addEventListener('click', () => station.send({ kind: 'power', on: true }));
  $('#dig-addresses').addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    if (el.dataset.proto) { const t = state.trains.find((x) => x.id === Number(el.dataset.proto)); if (t) t.protocol = el.value as TrainSpec['protocol']; }
    const id = Number(el.dataset.id), v = Math.max(1, Math.round(Number(el.value) || 1));
    if (el.dataset.adr === 'loc') { const t = state.trains.find((x) => x.id === id); if (t) t.address = v; }
    if (el.dataset.adr === 'turnout') state.digital.turnouts[id] = v;
    if (el.dataset.adr === 'signal') { const sg = state.signals.find((x) => x.id === id); if (sg) sg.address = v; }
    save();
  });
}
