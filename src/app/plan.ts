// The 2D plan: table, dimensions, track and everything on it, drawn as SVG.
import { RENDER, useSystem } from '../c-track.ts';
import { analyse } from '../layout.ts';
import { renderMotifs } from './motifs-panel.ts';
import { C_TRACK } from '../c-track.ts';
import { gradeStats, pierSpots } from '../elevation.ts';
import { type Placed, worldConnectors, zOf } from '../layout.ts';
import { centrelines, renderPiece } from '../render.ts';
import { kindOf, onGroundLine, sceneryCounts } from '../scenery.ts';
import { poseAt } from '../sim.ts';
import { BANKS, supportsOf } from '../supports.ts';
import { area, bbox, type Hole, holeArea, isSimple, perimeter, type Pt, signedArea } from '../table.ts';
import { app, future, history, one, sel } from './context.ts';
import { drawTrain, switchMarks } from './drive.ts';
import { selChain } from './editing.ts';
import { drawGhost } from './ghost.ts';
import { syncHeightForm } from './height-panel.ts';
import { grownItems, landLayer, landMarks, roadsNow, sceneryLayer } from './landscape.ts';
import { renderPalette } from './palette.ts';
import { renderObjSel } from './panels.ts';
import { signalPose, signalSvg } from './signals.ts';
import { computeAspects, renderControlList } from './control.ts';
import { renderSignalBox } from './signal-box.ts';
import { $, state, storage, svg, ui } from './state.ts';
import { update3d } from './view3d-panel.ts';
import { fixLabel } from './closing.ts';

const size = () => ({ W: svg.clientWidth, H: svg.clientHeight });
export const toWorld = (px: number, py: number): Pt => {
  const { W, H } = size(), v = state.view;
  return { x: (px - W / 2) / v.s + v.cx, y: v.cy - (py - H / 2) / v.s };
};
let fitLater = false;
export function fit() {
  // the plan has no size while the 3D view is up: fitted when it comes back
  if (app.is3d) { fitLater = true; return; }
  fitLater = false;
  // the table and all track pieces together, so a stray piece also comes into view
  const b = bbox([...state.table, ...state.pieces.flatMap(worldConnectors)]), { W, H } = size();
  const L = ui.left ? 330 : 40, R = ui.right ? 330 : 40; // room for the sidebars
  const s = Math.min((W - L - R - 80) / b.w, (H - 210) / b.h);
  state.view = { cx: b.x + b.w / 2 - (L - R) / 2 / s, cy: b.y + b.h / 2 - 34 / s, s };
}

const pieceSvg = new Map<string, string>();
const lineSvg = new Map<string, string>();
export const xf = (p: Placed) => `transform="translate(${p.x.toFixed(2)} ${(-p.y).toFixed(2)}) rotate(${(-p.rot).toFixed(3)})"`;
export const drawPiece = (p: Placed) => {
  if (!pieceSvg.has(p.article)) pieceSvg.set(p.article, renderPiece(C_TRACK[p.article], { connectors: false }));
  return `<g data-piece="${p.id}" ${xf(p)}>${pieceSvg.get(p.article)}</g>`;
};
export const drawLine = (p: Placed, stroke: string, width: number, opacity: number) => {
  if (!lineSvg.has(p.article)) lineSvg.set(p.article, centrelines(C_TRACK[p.article]));
  return `<g ${xf(p)} stroke="${stroke}" stroke-width="${width}" stroke-opacity="${opacity}" pointer-events="none">${lineSvg.get(p.article)}</g>`;
};

/** Table, dimensions and track as SVG; u = millimetres per pixel. */
const PART_COLORS = ['#c2553a', '#2f6b9a', '#3f8f5f', '#b08a1e', '#7b4fa3', '#1f8a8a', '#c0457b', '#6b7a1f', '#d07a2a', '#4a5fc1', '#8a5a44', '#5d6b77'];
const partColor = (article: string) => PART_COLORS[[...app.ana.counts.keys()].sort().indexOf(article) % PART_COLORS.length];

export function layers(u: number, editTable: boolean) {
  const t = state.table, n = t.length, vs = 1 / u;
  const f = (x: number) => x.toFixed(2);
  const holePath = (h: Hole) => h.kind === 'rect'
    ? `M${f(h.x - h.w / 2)} ${f(-(h.y - h.h / 2))}h${f(h.w)}v${f(-h.h)}h${f(-h.w)}Z`
    : `M${f(h.x - h.r)} ${f(-h.y)}a${f(h.r)} ${f(h.r)} 0 1 0 ${f(2 * h.r)} 0a${f(h.r)} ${f(h.r)} 0 1 0 ${f(-2 * h.r)} 0Z`;
  const table = `<path fill-rule="evenodd" d="M${t.map((p) => `${f(p.x)} ${f(-p.y)}`).join('L')}Z${state.holes.map(holePath).join('')}" fill="#fbfaf5" fill-opacity=".92" stroke="#1d2a35" stroke-width="${f(1.8 * u)}"/>`;

  const out = signedArea(t) > 0 ? 1 : -1;
  let dims = '', handles = '';
  t.forEach((a, i) => {
    const b = t[(i + 1) % n];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-6) return;
    const nx = (out * (b.y - a.y)) / len, ny = (-out * (b.x - a.x)) / len;
    const o = 24 * u, k = 5 * u;
    const P = (p: Pt, d: number) => `${f(p.x + nx * d)} ${f(-(p.y + ny * d))}`;
    dims += `<path d="M${P(a, 6 * u)}L${P(a, o + k)}M${P(b, 6 * u)}L${P(b, o + k)}M${P(a, o)}L${P(b, o)}" stroke="#1d2a35" stroke-width="${f(u)}" fill="none"/>`;
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    if (len * vs > 46)
      dims += `<text ${editTable ? `data-edge="${i}"` : ''} x="${f(mx + nx * (o + 13 * u))}" y="${f(-(my + ny * (o + 13 * u)) + 4 * u)}" font-size="${f(11 * u)}" text-anchor="middle" stroke="#f3f0e8" stroke-width="${f(4 * u)}" paint-order="stroke">${Math.round(len * 10) / 10}</text>`;
    if (editTable && len * vs > 60)
      handles += `<circle data-mid="${i}" cx="${f(mx)}" cy="${f(-my)}" r="${f(4.5 * u)}" fill="#fbfaf5" stroke="#1d2a35" stroke-width="${f(u)}"/>`;
  });
  if (editTable) t.forEach((p, i) => {
    const r = 4.5 * u;
    handles += `<rect data-v="${i}" x="${f(p.x - r)}" y="${f(-p.y - r)}" width="${f(2 * r)}" height="${f(2 * r)}" fill="#c2553a" stroke="#fbfaf5" stroke-width="${f(u)}"/>`;
  });

  for (const h of state.holes) {
    const label = h.kind === 'rect' ? `${Math.round(h.w)} × ${Math.round(h.h)}` : `⌀ ${Math.round(2 * h.r)}`;
    dims += `<text x="${f(h.x)}" y="${f(-h.y + 4 * u)}" font-size="${f(11 * u)}" text-anchor="middle" opacity=".7" pointer-events="none">${label}</text>`;
    if (!editTable) continue;
    handles += `<path data-hole="${h.id}" d="${holePath(h)}" fill="#c2553a" fill-opacity=".08" stroke="#c2553a" stroke-width="${f(1.5 * u)}" stroke-dasharray="${f(5 * u)} ${f(4 * u)}"/>`;
    const hx = h.kind === 'rect' ? h.x + h.w / 2 : h.x + h.r, hy = h.kind === 'rect' ? h.y + h.h / 2 : h.y, r = 4.5 * u;
    handles += `<rect data-hole-size="${h.id}" x="${f(hx - r)}" y="${f(-hy - r)}" width="${f(2 * r)}" height="${f(2 * r)}" fill="#c2553a" stroke="#fbfaf5" stroke-width="${f(u)}"/>`;
  }

  let track = landLayer(u), ends = '';
  // embankments and walls: their footprint, under all track
  const ground = roadsNow().crossed;
  const sup = supportsOf(state.pieces, ground);
  for (const run of sup.banks) {
    const side = (q: (typeof run.pts)[number], lat: number) => `${f(q.x - lat * Math.sin(q.h))} ${f(-(q.y + lat * Math.cos(q.h)))}`;
    const d = 'M' + [...run.pts.map((q) => side(q, q.left)), ...[...run.pts].reverse().map((q) => side(q, -q.right))].join('L') + 'Z';
    track += `<path d="${d}" fill="${BANKS[run.bank].colour}" fill-opacity=".55" stroke="${BANKS[run.bank].colour}" stroke-width="${f(Math.max(1, 0.8 * u))}" pointer-events="none"/>`;
  }
  // higher track lies on top; raised track gets a bridge deck underneath (an embankment has none)
  for (const p of [...state.pieces].sort((a, b) => zOf(a) - zOf(b))) {
    if (p.z && !p.bank) track += drawLine(p, '#1d2a35', 58, 1) + drawLine(p, '#ddd6c4', 53, 1);
    if (sel.has(p.id)) track += drawLine(p, '#1d2a35', 52, 0.3);
    track += drawPiece(p);
    if (app.tun.pieces.has(p.id)) track += drawLine(p, '#8a6f4d', 44, 0.5);
    if (app.ana.collisions.has(p.id) || app.ana.outside.has(p.id)) track += drawLine(p, '#c2553a', 40, 0.45);
  }
  const marked = new Set<string>();
  for (const p of state.pieces) if (p.z) for (const c of worldConnectors(p)) {
    const z = p.z[c.conn] ?? 0, key = `${Math.round(c.x / 4)},${Math.round(c.y / 4)}`;
    if (z < 0.5 || marked.has(key)) continue;
    marked.add(key);
    // height beside the joint
    const h = (c.heading * Math.PI) / 180, nx = -Math.sin(h), ny = Math.cos(h), fs = Math.max(13, 9 * u);
    track += `<text x="${f(c.x + nx * (36 + fs * 0.9))}" y="${f(-(c.y + ny * (36 + fs * 0.9)) + fs * 0.35)}" font-size="${f(fs)}" text-anchor="middle" stroke="#fbfaf5" stroke-width="${f(fs * 0.3)}" paint-order="stroke" pointer-events="none">+${Math.round(z)}</text>`;
  }
  // piers: a cross line; piers moved aside (around lower track) dotted
  for (const pier of pierSpots(state.pieces, (x, y) => onGroundLine(ground, x, y, 8)).piers) {
    const h = (pier.heading * Math.PI) / 180, nx = -Math.sin(h) * 29, ny = Math.cos(h) * 29;
    track += `<line x1="${f(pier.x + nx)}" y1="${f(-(pier.y + ny))}" x2="${f(pier.x - nx)}" y2="${f(-(pier.y - ny))}" stroke="#1d2a35" stroke-width="${f(Math.max(3, 1.5 * u))}"${pier.moved ? ` stroke-dasharray="${f(6)} ${f(4)}"` : ''} pointer-events="none"/>`;
  }
  // bridges over lower track: the parapets, with the ends turned out
  for (const b of sup.bridges) {
    const L = Math.hypot(b.x1 - b.x0, b.y1 - b.y0), h = Math.atan2(b.y1 - b.y0, b.x1 - b.x0) * 180 / Math.PI, w = b.width / 2 + 4;
    track += `<g transform="translate(${f(b.x0)} ${f(-b.y0)}) rotate(${f(-h)})" pointer-events="none" fill="none" stroke="#1d2a35" stroke-width="${f(Math.max(3, 1.6 * u))}" stroke-linecap="round"><path d="M-8 ${f(-w - 8)}L0 ${f(-w)}H${f(L)}L${f(L + 8)} ${f(-w - 8)}M-8 ${f(w + 8)}L0 ${f(w)}H${f(L)}L${f(L + 8)} ${f(w + 8)}"/></g>`;
  }
  // arrows point uphill, with the gradient in percent; red above the chosen limit
  for (const p of state.pieces) if (p.z) {
    const route = C_TRACK[p.article].routes[0];
    if (!route.to) continue;
    const dz = (p.z[route.to] ?? 0) - (p.z[route.from] ?? 0), grade = (Math.abs(dz) / route.length) * 100;
    if (grade < 0.15) continue;
    const mid = poseAt({ piece: p.id, from: route.from, to: route.to, length: route.length, placed: p, route }, route.length / 2);
    const dir = mid.heading + (dz > 0 ? 0 : 180), col = grade > state.rules.grade + 0.05 ? '#c2553a' : '#1d2a35', fs = Math.max(11, 8 * u);
    track += `<g transform="translate(${f(mid.x)} ${f(-mid.y)}) rotate(${f(-dir)})" pointer-events="none"><path d="M-9 -7 L5 0 L-9 7" fill="none" stroke="#fbfaf5" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M-9 -7 L5 0 L-9 7" fill="none" stroke="${col}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></g>`;
    if (route.length / u > 46) {
      const h = (mid.heading * Math.PI) / 180, off = -(30 + fs * 0.8);
      track += `<text x="${f(mid.x - Math.sin(h) * off)}" y="${f(-(mid.y + Math.cos(h) * off) + fs * 0.35)}" font-size="${f(fs)}" text-anchor="middle" fill="${col}" stroke="#fbfaf5" stroke-width="${f(fs * 0.3)}" paint-order="stroke" pointer-events="none">${grade.toFixed(1)}%</text>`;
    }
  }
  // A and B at the ends of the selected run
  const chosen = state.mode === 'track' ? selChain() : null;
  if (chosen) {
    const end = (id: number, conn: string, name: string) => {
      const c = worldConnectors(state.pieces.find((p) => p.id === id)!).find((x) => x.conn === conn);
      if (!c) return;
      const h = (c.heading * Math.PI) / 180, r = 11 * u, d = 34 + r;
      const x = c.x - Math.sin(h) * -d, y = c.y + Math.cos(h) * -d;
      ends += `<g><line x1="${f(c.x)}" y1="${f(-c.y)}" x2="${f(x)}" y2="${f(-y)}" stroke="#c2553a" stroke-width="${f(1.5 * u)}" pointer-events="none"/><circle data-end="${name}" cx="${f(x)}" cy="${f(-y)}" r="${f(r)}" fill="#c2553a" stroke="#fbfaf5" stroke-width="${f(1.5 * u)}" style="cursor:grab"><title>Drag ${name} along the track</title></circle><text pointer-events="none" x="${f(x)}" y="${f(-y + r * 0.42)}" font-size="${f(r * 1.2)}" font-weight="700" fill="#fff" text-anchor="middle">${name}</text></g>`;
    };
    end(chosen[0].id, chosen[0].entry, 'A');
    end(chosen[chosen.length - 1].id, chosen[chosen.length - 1].exit, 'B');
  }
  if (state.showParts) {
    // Loose pieces: a colour per article, a line at every joint and the article number beside it
    const fs = Math.max(15, 9 * u);
    for (const p of state.pieces) track += drawLine(p, partColor(p.article), 30, 0.6);
    for (const p of state.pieces) {
      for (const c of worldConnectors(p)) {
        const h = (c.heading * Math.PI) / 180, nx = -Math.sin(h) * 22, ny = Math.cos(h) * 22;
        track += `<line x1="${f(c.x + nx)}" y1="${f(-(c.y + ny))}" x2="${f(c.x - nx)}" y2="${f(-(c.y - ny))}" stroke="#1d2a35" stroke-width="${f(Math.max(2.5, 1.6 * u))}" pointer-events="none"/>`;
      }
      const route = C_TRACK[p.article].routes[0];
      if (route.length / u < 30) continue;
      const mid = poseAt({ piece: p.id, from: route.from, to: route.to, length: route.length, placed: p, route }, route.length / 2);
      const up = mid.heading > 90 && mid.heading <= 270 ? mid.heading + 180 : mid.heading;
      track += `<text transform="translate(${f(mid.x)} ${f(-mid.y)}) rotate(${f(-up)})" y="${f(fs * 0.36)}" font-size="${f(fs)}" font-weight="700" text-anchor="middle" stroke="#fbfaf5" stroke-width="${f(fs * 0.3)}" paint-order="stroke" pointer-events="none">${p.article.slice(2)}</text>`;
    }
  }
  return { table, dims, handles, track, ends: sceneryLayer(u) + landMarks(u) + ends + state.signals.map((sg) => signalSvg(sg, u, sg.id === app.selSignal)).join('') };
}

export function render() {
  // the project's track system decides the parts, the drawing and the trains on offer
  if (RENDER.system !== state.system.track) { useSystem(state.system.track); app.net = null; app.blocks = null; app.disp = null; app.paletteKey = ''; app.ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance); }
  if (fitLater && !app.is3d) fit();
  syncHeightForm();
  for (const b of document.querySelectorAll<HTMLButtonElement>('#undo')) b.disabled = !history.length && !app.areaTool?.pts.length;
  for (const b of document.querySelectorAll<HTMLButtonElement>('#redo')) b.disabled = !future.length && !app.areaTool?.undone?.length;
  if (state.signals.some((sg) => !signalPose(sg))) state.signals = state.signals.filter((sg) => signalPose(sg));
  const { W, H } = size(), v = state.view, u = 1 / v.s; // u = millimeters per pixel
  const t = state.table, n = t.length, editTable = state.mode === 'table';
  const f = (x: number) => x.toFixed(2);
  const tl = toWorld(0, 0), br = toWorld(W, H);
  const minor = v.s >= 0.25;
  const grid = `<defs>
    <pattern id="g10" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="#1d2a35" stroke-opacity=".09" stroke-width="${f(u)}"/></pattern>
    <pattern id="g100" width="100" height="100" patternUnits="userSpaceOnUse">${minor ? '<rect width="100" height="100" fill="url(#g10)"/>' : ''}<path d="M100 0H0V100" fill="none" stroke="#1d2a35" stroke-opacity=".2" stroke-width="${f(u)}"/></pattern>
  </defs><rect x="${f(tl.x)}" y="${f(-tl.y)}" width="${f(br.x - tl.x)}" height="${f(tl.y - br.y)}" fill="url(#g100)"/>`;
  if (state.mode === 'drive') computeAspects(); else app.aspects = new Map();
  const { table, dims, handles, track, ends } = layers(u, editTable);
  let marks = '';
  if (state.mode === 'track') for (const c of app.ana.open) {
    const on = app.selConn?.piece === c.piece && app.selConn.conn === c.conn;
    const h = (c.heading * Math.PI) / 180, r = (on ? 8 : 6) * u;
    marks += `<line x1="${f(c.x)}" y1="${f(-c.y)}" x2="${f(c.x + Math.cos(h) * 18 * u)}" y2="${f(-(c.y + Math.sin(h) * 18 * u))}" stroke="#c2553a" stroke-width="${f(1.5 * u)}" pointer-events="none"/>`;
    marks += `<circle data-conn="${c.piece}:${c.conn}" cx="${f(c.x)}" cy="${f(-c.y)}" r="${f(r)}" fill="${on ? '#c2553a' : '#fbfaf5'}" stroke="#c2553a" stroke-width="${f(1.8 * u)}"/>`;
  }
  svg.innerHTML = `<g transform="translate(${f(W / 2 - v.cx * v.s)} ${f(H / 2 + v.cy * v.s)}) scale(${v.s})">${grid}${table}${track}${dims}${handles}${marks}${ends}${switchMarks(u)}<g id="dyn"></g><g id="ghost" pointer-events="none"></g></g>`;
  drawGhost();
  drawTrain();
  renderSignalBox(true);
  if (state.mode === 'drive') renderControlList();

  const b = bbox(t);
  $('#info').innerHTML = `<dt>Size</dt><dd>${Math.round(b.w)} × ${Math.round(b.h)} mm</dd><dt>Area</dt><dd>${((area(t) - state.holes.reduce((s, h) => s + holeArea(h), 0)) / 1e6).toFixed(2)} m²</dd><dt>Perimeter</dt><dd>${(perimeter(t) / 1000).toFixed(2)} m</dd>`;
  const tableMsgs = isSimple(t) ? [] : ['The table outline crosses itself.'];
  const count = state.pieces.length;
  $('#track-info').innerHTML = `<dt>Track pieces</dt><dd>${count}</dd><dt>Track length</dt><dd>${(app.ana.length / 1000).toFixed(2)} m</dd><dt>Open ends</dt><dd>${app.ana.open.length}</dd>` + (state.pieces.some((p) => p.z) ? (() => { const g = gradeStats(state.pieces); return `<dt>Highest point</dt><dd>${Math.round(g.highest)} mm</dd><dt>Steepest grade</dt><dd>${(g.steepest * 100).toFixed(1)}%</dd><dt>Piers</dt><dd>${g.piers}${g.dropped ? ` (${g.dropped} dropped)` : ''}</dd>`; })() : '');
  const msgs: string[] = [];
  if (count && !app.ana.open.length) msgs.push('<span class="ok">Track closed</span>');
  const bumping = [...app.ana.collisions].filter((id) => !app.ana.lowClearance.has(id)).length;
  if (bumping) msgs.push(`${bumping} pieces collide`);
  if (app.ana.lowClearance.size) msgs.push(`${app.ana.lowClearance.size} pieces cross with less than ${state.rules.clearance} mm clearance`);
  if (app.ana.steps.size) msgs.push(`Height jump at a joint on ${app.ana.steps.size} pieces`);
  const gs = gradeStats(state.pieces);
  if (gs.steepest * 100 > state.rules.grade + 0.05) msgs.push(`Steepest grade ${(gs.steepest * 100).toFixed(1)}%, more than the recommended ${state.rules.grade}%`);
  if (app.ana.outside.size) msgs.push(`${app.ana.outside.size} pieces outside the table`);
  const inv = state.inventory;
  let short = 0;
  $('#parts-list').innerHTML = [...app.ana.counts].sort().map(([a, c]) => {
    const have = inv.stock[a] ?? 0, miss = inv.enabled ? Math.max(0, c - have) : 0;
    short += miss;
    return `<dt>${state.showParts ? `<i class="chip" style="background:${partColor(a)}"></i>` : ''}${a} <span>${C_TRACK[a].name}</span></dt><dd>${c}×${inv.enabled ? ` / ${have}${miss ? ` <b class="short">−${miss}</b>` : ''}` : ''}</dd>`;
  }).join('') || '<dt class="empty">No track pieces yet</dt>';
  if (app.tun.portals.length || app.tun.length) $('#track-info').innerHTML += `<dt>Tunnels</dt><dd>${Math.ceil(app.tun.portals.length / 2)} · ${(app.tun.length / 1000).toFixed(2)} m</dd>`;
  $('#parts-list').innerHTML += [...sceneryCounts([...state.scenery, ...grownItems()])].map(([k, n]) => `<dt>${kindOf(k)!.name} <span>scenery</span></dt><dd>${n}×</dd>`).join('');
  const sb = app.sceneryBad.track.size + app.sceneryBad.outside.size;
  if (sb) tableMsgs.push(`${sb} scenery item${sb > 1 ? 's are' : ' is'} too close to the track or off the table`);
  $('#parts-head').textContent = inv.enabled ? 'Parts list (used / owned)' : 'Parts list';
  if (short) msgs.push(`Short: ${short} track pieces`);
  $('#track-warn').innerHTML = msgs.join('<br>');
  $('#warn').innerHTML = tableMsgs.join('<br>');
  // saving in this browser failed: say so once, and keep a warning in the left panel until it works again
  if (!storage.ok && !storage.warned) { storage.warned = true; app.note = 'Your layout could not be saved in this browser: its storage is full or switched off. Save it as a file (Project tab, or Ctrl/Cmd+S) so you do not lose it.'; }
  if (storage.ok) storage.warned = false;
  $<HTMLElement>('#save-warn').hidden = storage.ok;
  $<HTMLElement>('#status').hidden = !app.note;
  $('#status-text').textContent = app.note;
  const fix = fixLabel();
  $<HTMLElement>('#status-act').hidden = !fix;
  $('#status-act').textContent = fix;
  renderObjSel();
  const nice = [10, 20, 50, 100, 200, 500, 1000, 2000].find((m) => m * v.s >= 70) ?? 2000;
  $('#scale').innerHTML = `${nice} mm<i style="width:${(nice * v.s).toFixed(0)}px"></i>`;
  document.body.dataset.mode = state.mode;
  document.body.dataset.pane = ui.pane;
  document.body.dataset.control = state.system.control;
  document.body.classList.toggle('left-closed', !ui.left);
  document.body.classList.toggle('right-closed', !ui.right);
  const t1 = state.pieces.find((p) => p.id === one());
  const key = `${RENDER.system}|${[...sel].join()}|${t1?.article}|${t1?.x.toFixed(0)},${t1?.rot.toFixed(0)}|${state.pieces.length}|${state.favorites.join()}|${state.inventory.enabled}|${[...app.ana.counts].join()}|${Object.entries(state.inventory.stock).join()}`;
  if (key !== app.paletteKey) { app.paletteKey = key; renderPalette(); renderMotifs(); }
  if (app.is3d) update3d();
}
