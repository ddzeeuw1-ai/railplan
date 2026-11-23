// The signal box: a window with the layout as a signaller sees it on an electronic panel (a
// schematic on a dark ground, each track piece drawn straight from joint to joint). It shows
// where trains are (occupied track red, with the train's number as a train describer would),
// the routes set and reserved, how every turnout lies and what every signal shows. Click a
// turnout to switch it or a signal to set it; drag from one signal to another to set the route.
import { C_TRACK } from '../c-track.ts';
import { underTrain } from '../blocks.ts';
import { worldConnectors } from '../layout.ts';
import { lamps } from '../signalling.ts';
import { poseAt } from '../sim.ts';
import { app, sims, switches } from './context.ts';
import { routesFrom, turnoutLabel, turnoutLock, turnouts, turnoutState } from './control.ts';
import { colorOf } from './drive.ts';
import { aspectOf, signalLabel, signalPose } from './signals.ts';
import { $, saveUi, state, ui } from './state.ts';

let lastDraw = 0, lastHtml = '';
/** Puts the markup in only when it changed: replacing the buttons under the pointer every tenth of a
 *  second made the levers flicker and swallowed clicks (the press and the release landed on
 *  different copies of the lever, so the turnout never switched). */
function paint(html: string) {
  if (html === lastHtml && $('#signal-box-svg').innerHTML) return;
  lastHtml = html;
  $('#signal-box-svg').innerHTML = html;
}
/** Shows or hides the window. */
export function toggleSignalBox(on = !ui.signalBox) {
  ui.signalBox = on; saveUi();
  renderSignalBox(true);
}
/** Draws the panel (at most ten times a second unless forced). */
export function renderSignalBox(force = false) {
  const box = document.getElementById('signal-box');
  if (!box) return;
  const show = !!ui.signalBox && (state.mode === 'track' || state.mode === 'drive') && state.pieces.length > 0;
  box.hidden = !show;
  document.getElementById('signal-box-toggle')?.classList.toggle('on', !!ui.signalBox);
  if (!show) return;
  if (force) { // a window moved off screen (or a smaller browser window since) comes back into sight
    const r = box.getBoundingClientRect();
    if (r.left > window.innerWidth - 80) box.style.left = `${Math.max(0, window.innerWidth - r.width - 8)}px`;
    if (r.top > window.innerHeight - 32) box.style.top = `${Math.max(0, window.innerHeight - r.height - 8)}px`;
  }
  const now = performance.now();
  if (!force && now - lastDraw < 100) return;
  lastDraw = now;
  const style = ui.signalBoxStyle ?? 'display';
  for (const b of document.querySelectorAll<HTMLElement>('[data-sbstyle]')) b.classList.toggle('on', b.dataset.sbstyle === style);
  $('#signal-box-foot').textContent = style === 'levers'
    ? 'Click a lever to pull it; click again to put it back. Black: turnouts (pulled = diverging). Red: stop signals (pulled = clear). Yellow: distant signals, which follow the signal ahead. Dimmed: locked (a train is on it or has reserved it, or the signals are automatic); hover to see why.'
    : style === 'buttons'
      ? 'A route is the way from one signal to the next. Press one: every turnout on that way is switched for you and the first signal clears, so a train can run through. It stays set (white in Display) until a train has passed, then it is released. Cancel all routes puts it all back.'
      : 'Click a turnout to switch it, a signal to set it. To set a route, drag from a signal to the next signal ahead: the turnouts between them switch and the first signal clears. Set routes show white until a train has passed.';
  $('#signal-box-status').textContent = state.mode === 'drive'
    ? `${state.signals.length} signals · ${app.routes.length} routes set · ${[...sims.keys()].length} trains`
    : 'Start the trains in the Drive tab to see them here.';
  if (style === 'levers') return paint(leverFrame());
  if (style === 'buttons') return paint(routeButtons());
  const net = app.net;
  const f = (n: number) => n.toFixed(0);
  // bounds of the track
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of state.pieces) for (const c of worldConnectors(p)) { x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x); y0 = Math.min(y0, c.y); y1 = Math.max(y1, c.y); }
  // sizes follow the layout, so the panel reads the same for a small or a large layout
  const U = Math.max(x1 - x0, y1 - y0, 600) / 100, pad = 7 * U;
  // which pieces are occupied, and which reserved (by whom)
  const occupied = new Set<number>(), reserved = new Map<number, string>();
  if (net && app.blocks) {
    for (const s of sims.values()) for (const sec of underTrain(net, app.blocks, s.train)) for (const p of app.blocks.sections[sec].pieces) occupied.add(p);
    if (app.disp) for (const [sec, tid] of app.disp.reserved) {
      const spec = state.trains.find((t) => t.id === tid);
      if (spec?.auto) for (const p of app.blocks.sections[sec].pieces) reserved.set(p, colorOf(spec));
    }
  }
  const routeSet = new Set<number>();
  if (net) for (const r of app.routes) for (const ri of r.routes) routeSet.add(net.routes[ri].piece);
  // track: every route drawn straight from end to end; turnouts show the leg that is set, the other cut short
  let track = '';
  for (const p of state.pieces) {
    const def = C_TRACK[p.article], cons = worldConnectors(p), at = (c: string) => cons.find((x) => x.conn === c);
    const many = def.routes.length > 1 && def.category !== 'crossing';
    const colour = occupied.has(p.id) ? '#ff4b3e' : reserved.get(p.id) ?? (routeSet.has(p.id) ? '#f4f1e8' : '#7d8a93');
    def.routes.forEach((r, i) => {
      const a = at(r.from), b = r.to ? at(r.to) : null;
      if (!a) return;
      let end = b;
      if (!end) { // a buffer stop: a short stub with a bar
        const h = ((a.heading + 180) * Math.PI) / 180;
        end = { ...a, x: a.x + Math.cos(h) * 2 * U, y: a.y + Math.sin(h) * 2 * U };
        track += `<line x1="${f(end.x - Math.sin(h) * U)}" y1="${f(-(end.y + Math.cos(h) * U))}" x2="${f(end.x + Math.sin(h) * U)}" y2="${f(-(end.y - Math.cos(h) * U))}" stroke="${colour}" stroke-width="${f(0.5 * U)}"/>`;
      }
      let set = true;
      if (many && net) {
        const key = `${p.id}:${r.from}`, cands = net.byConn.get(key) ?? [];
        const mine = net.routes.findIndex((x) => x.piece === p.id && x.route === def.routes[i] as unknown);
        const pick = cands[(switches[p.id] ?? 0) % Math.max(1, cands.length)];
        set = cands.length < 2 || pick === mine || mine < 0;
      }
      if (many && !set) {
        // the leg not set: drawn dim, and not quite reaching the frog
        const mx = a.x + (end.x - a.x) * 0.35, my = a.y + (end.y - a.y) * 0.35;
        track += `<line x1="${f(mx)}" y1="${f(-my)}" x2="${f(end.x)}" y2="${f(-end.y)}" stroke="#4a545b" stroke-width="${f(0.5 * U)}" stroke-linecap="round"/>`;
      } else track += `<line x1="${f(a.x)}" y1="${f(-a.y)}" x2="${f(end.x)}" y2="${f(-end.y)}" stroke="${colour}" stroke-width="${f(0.65 * U)}" stroke-linecap="round"/>`;
    });
    if (many) {
      const a = cons[0], mid = poseAt({ piece: p.id, from: def.routes[0].from, to: def.routes[0].to, length: def.routes[0].length, placed: p, route: def.routes[0] }, Math.min(80, def.routes[0].length / 2));
      track += `<g data-turnout="${p.id}" style="cursor:pointer"><circle cx="${f(mid.x)}" cy="${f(-mid.y)}" r="${f(2.2 * U)}" fill="transparent"/><text x="${f(mid.x)}" y="${f(-mid.y - 1.6 * U)}" font-size="${f(2.6 * U)}" fill="#c9d1d6" text-anchor="middle">${turnoutLabel(p.id)}</text></g>`;
      void a;
    }
  }
  // signals: a stem from the track with the aspect's lamps, and the signal's name
  let sigs = '';
  for (const sg of state.signals) {
    const q = signalPose(sg);
    if (!q) continue;
    const a = aspectOf(sg), ls = lamps(sg.kind, a), h = (q.heading * Math.PI) / 180;
    const L = Math.hypot(q.x - q.cx, q.y - q.cy) || 1, ox = q.cx + ((q.x - q.cx) / L) * 2.6 * U, oy = q.cy + ((q.y - q.cy) / L) * 2.6 * U;
    const chosen = app.nxFrom === sg.id;
    sigs += `<g data-signal="${sg.id}" style="cursor:pointer"><circle cx="${f(ox)}" cy="${f(-oy)}" r="${f(2.4 * U)}" fill="transparent"/>` +
      `<line x1="${f(q.cx)}" y1="${f(-q.cy)}" x2="${f(ox)}" y2="${f(-oy)}" stroke="#c9d1d6" stroke-width="${f(0.25 * U)}"/>` +
      ls.map((c, i) => `<circle cx="${f(ox + Math.cos(h) * (i - (ls.length - 1) / 2) * 1.8 * U)}" cy="${f(-(oy + Math.sin(h) * (i - (ls.length - 1) / 2) * 1.8 * U))}" r="${f(0.9 * U)}" fill="${c}" stroke="${chosen ? '#ffd24a' : '#0f1214'}" stroke-width="${f((chosen ? 0.4 : 0.2) * U)}"/>`).join('') +
      `<text x="${f(q.cx + ((q.x - q.cx) / L) * 6 * U)}" y="${f(-(q.cy + ((q.y - q.cy) / L) * 6 * U))}" font-size="${f(2.6 * U)}" fill="#c9d1d6" text-anchor="middle" dominant-baseline="middle">${signalLabel(sg)}</text></g>`;
  }
  // train describer: each train's number in a box at its head
  let trains = '';
  for (const spec of state.trains) {
    const s = sims.get(spec.id);
    if (!s) continue;
    const t = s.train.trail[s.train.trail.length - 1];
    const n = state.trains.indexOf(spec) + 1;
    trains += `<g><rect x="${f(t.x - 2.2 * U)}" y="${f(-t.y - 1.4 * U)}" width="${f(4.4 * U)}" height="${f(2.8 * U)}" rx="${f(0.4 * U)}" fill="#0f1214" stroke="${colorOf(spec)}" stroke-width="${f(0.3 * U)}"/><text x="${f(t.x)}" y="${f(-t.y)}" font-size="${f(2 * U)}" font-weight="600" fill="#f4f1e8" text-anchor="middle" dominant-baseline="middle">${spec.auto ? 'A' : ''}${n}</text></g>`;
  }
  paint(`<svg viewBox="${f(x0 - pad)} ${f(-y1 - pad)} ${f(x1 - x0 + 2 * pad)} ${f(y1 - y0 + 2 * pad)}" preserveAspectRatio="xMidYMid meet" width="100%" height="100%">${track}${sigs}${trains}</svg>`);
}

/** A mechanical signal box: a row of levers, turnouts first, then the signals. */
function leverFrame(): string {
  const tos = turnouts(), sigs = [...state.signals].sort((a, b) => (a.kind ?? 'block').localeCompare(b.kind ?? 'block') || a.id - b.id);
  if (!tos.length && !sigs.length) return '<div class="hint" style="padding:12px;color:#8a949c">No turnouts or signals yet.</div>';
  // the lever pivots at the bottom of a wide enough drawing that it stays in sight in either position
  const lever = (attr: string, label: string, colour: string, pulled: boolean, state2: string, locked: string | null = null) =>
    `<button type="button" class="lever${pulled ? ' pulled' : ''}${locked ? ' locked' : ''}" ${attr} title="${label}: ${state2}${locked ? ` (${locked})` : ' (click to pull or put back)'}"><span class="plate">${label}</span>` +
    `<svg viewBox="-34 -70 68 80" width="56" height="66" aria-hidden="true"><rect x="-26" y="-4" width="52" height="10" rx="2" fill="#4a3b2b"/>` +
    `<rect x="-24" y="-3" width="4" height="4" fill="${pulled ? '#3a2e22' : '#8a949c'}"/><rect x="20" y="-3" width="4" height="4" fill="${pulled ? '#8a949c' : '#3a2e22'}"/>` +
    `<g transform="rotate(${pulled ? 24 : -24})"><rect x="-3" y="-60" width="6" height="60" rx="2" fill="${colour}" stroke="#0f1214" stroke-width="1.2"/><rect x="-4.5" y="-64" width="9" height="9" rx="2" fill="#c9cfd3"/></g>` +
    `<circle r="5" fill="#2a2018"/></svg><span class="state">${state2}</span></button>`;
  return `<div class="frame">` +
    tos.map((p) => {
      const st = turnoutState(p.id);
      return lever(`data-turnout="${p.id}"`, turnoutLabel(p.id), '#1b1b1b', !!st?.diverging, st?.diverging ? 'diverging' : 'straight', turnoutLock(p.id));
    }).join('') +
    sigs.map((sg) => {
      const a = aspectOf(sg), dist = sg.kind === 'distant';
      const lock = dist ? 'follows the signal ahead' : state.drive.autoSignals ? 'automatic signals are on' : null;
      return lever(`data-sig-lever="${sg.id}"`, signalLabel(sg), dist ? '#f2b300' : '#c8102e', dist ? a.startsWith('expect') && a !== 'expect-stop' : a !== 'stop', dist ? a.replace('expect-', 'expect ') : a, lock);
    }).join('') + '</div>';
}
/** A route-setting panel: one button per route from each signal to the next. */
function routeButtons(): string {
  const set = new Set(app.routes.map((r) => `${r.from}>${r.to}`));
  const buttons: string[] = [];
  for (const sg of state.signals) {
    if (sg.kind === 'distant') continue;
    for (const to of routesFrom(sg.id)) {
      const t = state.signals.find((x) => x.id === to)!;
      buttons.push(`<button data-route="${sg.id}>${to}" class="${set.has(`${sg.id}>${to}`) ? 'set' : ''}"><i></i>${signalLabel(sg)} → ${signalLabel(t)}</button>`);
    }
  }
  if (!buttons.length) return '<div class="hint" style="padding:12px;color:#8a949c">No routes: place some signals first.</div>';
  return `<div class="nx">${buttons.join('')}<button class="cancel" data-route-cancel>Cancel all routes</button></div>`;
}
