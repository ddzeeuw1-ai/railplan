// Scenery and landscape on the plan: objects, areas and lines, terrain sculpting and painted ground.
import { groundCanvas } from '../ground.ts';
import { crossedLines, groundWithRoads, joinRoadEnds, type RoadLine, roadPortals, roadProfiles, roadTunnelRuns } from '../roads.ts';
import { type AreaKind, AREAS, crossings, type GroundLine, kindOf, outlineOf, populate, type SceneryItem, sceneryProblems, widthOf } from '../scenery.ts';
import { type Hole, type Pt } from '../table.ts';
import { type Brush, brushAmount, edgeLimit, paintReach, fillSurface, fitSurface, fitTerrain, isBlank, isFlat, paint, sculpt, type Surface, surfaceColour, surfaceSmooth, SURFACES, tunnels } from '../terrain.ts';
import { app, sel, snapshot } from './context.ts';
import { holds } from './in-hand.ts';
import { render } from './plan.ts';
import { show3d, update3d } from './view3d-panel.ts';
import { $, save, saveUi, state, svg, ui } from './state.ts';

// Decor
/** Plan symbol of an object, around (0,0); `u` is the line width in mm. */
export function sceneryShape(kind: string, u: number, flag = '', width?: number): string {
  const k0 = kindOf(kind);
  if (!k0) return '';
  const k = { ...k0, w: width ?? k0.w };
  const line = flag || '#1d2a35', sw = (flag ? 2.4 : 1.2) * u;
  if (k.shape === 'round') {
    const r = k.w / 2;
    return `<circle r="${r}" fill="${k.colour}" fill-opacity=".55" stroke="${line}" stroke-width="${sw.toFixed(1)}"/><circle r="${Math.max(2.5, r * 0.12).toFixed(1)}" fill="${line}"/>`;
  }
  if (k.group === 'platform') {
    // the platform edge (white line) is on the track side; a canopy is hatched, a ramp slopes down
    const x = -k.w / 2, y = -k.d / 2, extra = kind === 'platform-canopy' ? `<rect x="${x + 6}" y="${y + 9}" width="${k.w - 12}" height="${k.d - 16}" fill="#5a3a32" fill-opacity=".35" stroke="${line}" stroke-width="${(sw * 0.6).toFixed(1)}" stroke-dasharray="${(5 * u).toFixed(1)}"/>` : kind === 'platform-end' ? `<path d="M${x} ${y}L${x + k.w} ${y + k.d}M${x + k.w} ${y}L${x} ${y + k.d}" stroke="${line}" stroke-width="${(sw * 0.5).toFixed(1)}" stroke-opacity=".5"/>` : '';
    return `<rect x="${x}" y="${y}" width="${k.w}" height="${k.d}" fill="${k.colour}" stroke="${line}" stroke-width="${sw.toFixed(1)}"/><path d="M${x} ${-y - 5}H${x + k.w}" stroke="#fbfaf5" stroke-width="3.5"/>${extra}`;
  }
  return `<rect x="${-k.w / 2}" y="${-k.d / 2}" width="${k.w}" height="${k.d}" fill="${k.colour}" fill-opacity=".8" stroke="${line}" stroke-width="${sw.toFixed(1)}"/><path d="M${-k.w / 2} 0H${k.w / 2}" stroke="${line}" stroke-width="${(sw * 0.7).toFixed(1)}" stroke-opacity=".6"/>`;
}
export function sceneryLayer(u: number): string {
  app.sceneryBad = sceneryProblems(state.scenery, state.pieces, state.table, state.holes);
  return state.scenery.map((it) => {
    const bad = app.sceneryBad.track.has(it.id) || app.sceneryBad.outside.has(it.id);
    const ring = it.id === app.selScenery ? `<circle r="${(Math.max(widthOf(it), kindOf(it.kind)!.d) / 2 + 8 * u).toFixed(1)}" fill="none" stroke="#c2553a" stroke-width="${(1.5 * u).toFixed(1)}" stroke-dasharray="${(4 * u).toFixed(1)}"/>` : '';
    return `<g data-scenery="${it.id}"${kindOf(it.kind)?.group === 'platform' ? ' data-platform' : ''} transform="translate(${it.x} ${-it.y}) rotate(${-it.rot})" style="cursor:move">${sceneryShape(it.kind, u, bad ? '#c2553a' : '', it.w)}${ring}</g>`;
  }).join('');
}

// Landscape: areas, lines and terrain
const grown = new Map<number, { key: string; items: SceneryItem[] }>();
/** The trees and houses that fill the forests and villages. */
export function grownItems(): SceneryItem[] {
  // regrown when the track moves, or a road, river or lake is drawn, moved or reshaped
  const lines = state.areas.filter((a) => a.kind !== 'forest' && a.kind !== 'village');
  const world = JSON.stringify([state.pieces.map((p) => [p.article, Math.round(p.x), Math.round(p.y), Math.round(p.rot)]), state.holes, state.table, lines]);
  return state.areas.flatMap((a) => {
    if (a.kind !== 'forest' && a.kind !== 'village') return [];
    const key = JSON.stringify(a) + '|' + world;
    const hit = grown.get(a.id);
    if (hit?.key === key) return hit.items;
    const items = populate(a, state.pieces, state.holes, lines, state.table);
    grown.set(a.id, { key, items });
    return items;
  });
}
let roadMemo: { key: string; roads: RoadLine[]; crossed: GroundLine[] } | null = null;
/** The roads with their heights and tunnels, and the lines raised track has to cross; worked out again when something they depend on changes. */
export function roadsNow(): { roads: RoadLine[]; crossed: GroundLine[] } {
  const land = state.areas.filter((a) => a.kind !== 'forest' && a.kind !== 'village');
  const key = JSON.stringify([land, land.length ? [state.terrain, state.pieces] : 0]);
  if (roadMemo?.key === key) return roadMemo;
  const roads = roadProfiles(state.areas, state.terrain, state.pieces);
  roadMemo = { key, roads, crossed: crossedLines(state.areas, roads, state.terrain) };
  return roadMemo;
}
export const pathOf = (pts: Pt[], closed: boolean) => `M${pts.map((q) => `${q.x} ${-q.y}`).join('L')}${closed ? 'Z' : ''}`;
// painted ground in plan: a textured picture, made in the background after each change
// (until it is ready, the plain coloured cells are shown, so the ground never disappears)
let paintPic: { key: string; url: string } | null = null, paintBusy = '';
function paintedUrl(sf: Surface): string | null {
  let sum = 0; for (let i = 0; i < sf.s.length; i++) sum = (Math.imul(sum, 31) + sf.s[i] + 1) | 0;
  const key = `${sf.x0},${sf.y0},${sf.cols},${sf.rows},${sf.cell}|${sum}`;
  if (paintPic?.key === key) return paintPic.url;
  if (paintBusy !== key) {
    paintBusy = key;
    setTimeout(() => {
      if (paintBusy !== key) return;
      try {
        const w = sf.cols * sf.cell, h = sf.rows * sf.cell, ppm = Math.min(0.7, 2400 / Math.max(w, h));
        const cv = groundCanvas({ x0: sf.x0, y0: sf.y0, w, h, ppm, code: (x, y) => surfaceSmooth(sf, x, y) || -1 });
        paintPic = { key, url: cv.toDataURL('image/png') };
      } catch { paintPic = null; }
      paintBusy = '';
      render();
    }, 30);
  }
  return null;
}
export function landLayer(u: number): string {
  let out = '';
  const t = state.terrain, sf = state.surface;
  app.tun = tunnels(state.pieces, t);
  // everything on the ground is clipped to the table, holes included
  const f = (x: number) => x.toFixed(1);
  const hole = (h: Hole) => h.kind === 'rect' ? `M${f(h.x - h.w / 2)} ${f(-(h.y - h.h / 2))}h${f(h.w)}v${f(-h.h)}h${f(-h.w)}Z` : `M${f(h.x - h.r)} ${f(-h.y)}a${f(h.r)} ${f(h.r)} 0 1 0 ${f(2 * h.r)} 0a${f(h.r)} ${f(h.r)} 0 1 0 ${f(-2 * h.r)} 0Z`;
  out += `<clipPath id="ground"><path clip-rule="evenodd" d="M${state.table.map((p) => `${f(p.x)} ${f(-p.y)}`).join('L')}Z${state.holes.map(hole).join('')}"/></clipPath><g clip-path="url(#ground)" pointer-events="none">`;
  const pic = sf && !isBlank(sf) && app.drag?.kind !== 'brush' ? paintedUrl(sf) : null;
  if (pic && sf) out += `<image href="${pic}" x="${sf.x0}" y="${-(sf.y0 + sf.rows * sf.cell)}" width="${sf.cols * sf.cell}" height="${sf.rows * sf.cell}" preserveAspectRatio="none"/>`;
  if (sf && !isBlank(sf) && !pic) {
    // while painting: one rectangle per run of equal cells in a row (the textured picture follows when the stroke ends)
    for (let j = 0; j < sf.rows; j++) {
      let i = 0;
      while (i < sf.cols) {
        const code = sf.s[j * sf.cols + i];
        let k = i + 1;
        while (k < sf.cols && sf.s[j * sf.cols + k] === code) k++;
        if (code) out += `<rect x="${sf.x0 + i * sf.cell}" y="${-(sf.y0 + (j + 1) * sf.cell)}" width="${(k - i) * sf.cell + 0.5}" height="${sf.cell + 0.5}" fill="${SURFACES.find((x) => x.id === code)!.colour}"/>`;
        i = k;
      }
    }
  }
  if (t && !isFlat(t)) {
    // height as a brown tint per grid cell: the higher, the darker
    for (let j = 0; j < t.rows; j++) for (let i = 0; i < t.cols; i++) {
      const h = t.h[j * t.cols + i];
      if (h < 3) continue;
      const band = Math.ceil(h / 25);
      out += `<rect x="${t.x0 + (i - 0.5) * t.cell}" y="${-(t.y0 + (j + 0.5) * t.cell)}" width="${t.cell}" height="${t.cell}" fill="#8a6f4d" fill-opacity="${Math.min(0.78, 0.1 + band * 0.055).toFixed(2)}"/>`;
    }
  }
  out += '</g>';
  for (const a of state.areas) {
    const def = AREAS[a.kind], chosen = a.id === app.selArea, edge = chosen ? '#c2553a' : '#1d2a35';
    const shape = outlineOf(a);
    if (def.line) out += `<path data-area="${a.id}" d="${pathOf(shape, false)}" fill="none" stroke="${def.colour}" stroke-width="${a.width ?? def.width}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity=".85" style="cursor:move"/>` + (chosen ? `<path d="${pathOf(shape, false)}" fill="none" stroke="#c2553a" stroke-width="${(1.5 * u).toFixed(1)}" stroke-dasharray="${(5 * u).toFixed(1)}" pointer-events="none"/>` : '');
    else out += `<path data-area="${a.id}" d="${pathOf(shape, true)}" fill="${def.colour}" fill-opacity="${a.kind === 'lake' ? 0.75 : 0.16}" stroke="${edge}" stroke-width="${((chosen ? 1.8 : 0.8) * u).toFixed(1)}" stroke-dasharray="${a.kind === 'lake' ? '' : (5 * u).toFixed(1)}" style="cursor:move"/>`;
  }
  out += `<g pointer-events="none">${grownItems().map((it) => `<g transform="translate(${it.x} ${-it.y}) rotate(${-it.rot})">${sceneryShape(it.kind, u)}</g>`).join('')}</g>`;
  return out;
}
/** Bridges, level crossings, tunnel mouths and the area being drawn: above the track. */
export function landMarks(u: number): string {
  let out = '';
  const { roads } = roadsNow();
  // road tunnels: the covered stretch dashed, with a mouth at each end
  for (const r of roads) for (const run of roadTunnelRuns(r)) out += `<path d="${pathOf(run, false)}" fill="none" stroke="#8a6f4d" stroke-width="${(r.half * 2).toFixed(1)}" stroke-opacity=".55" stroke-dasharray="14 8" pointer-events="none"/>`;
  for (const q of roadPortals(roads)) { const w = q.half + 7; out += `<path transform="translate(${q.x.toFixed(1)} ${(-q.y).toFixed(1)}) rotate(${(-q.heading).toFixed(1)})" d="M0 ${-w}V${w}M-9 ${-w}H9M-9 ${w}H9" fill="none" stroke="#1d2a35" stroke-width="${Math.max(4, 2 * u).toFixed(1)}" stroke-linecap="round" pointer-events="none"/>`; }
  for (const c of crossings(state.areas, state.pieces, groundWithRoads(roads, state.terrain))) {
    const half = c.span / 2;
    out += `<g transform="translate(${c.x.toFixed(1)} ${(-c.y).toFixed(1)}) rotate(${(-c.heading).toFixed(1)})" pointer-events="none" fill="none" stroke="${c.kind === 'bridge' ? '#1d2a35' : '#c2553a'}" stroke-width="${Math.max(3, 1.6 * u).toFixed(1)}" stroke-linecap="round">` +
      (c.kind === 'bridge' ? `<path d="M${-half - 10} -36L${-half} -27H${half}L${half + 10} -36M${-half - 10} 36L${-half} 27H${half}L${half + 10} 36"/>` : `<path d="M-14 -44L14 -30M-14 -30L14 -44M-14 30L14 44M-14 44L14 30"/>`) + `</g>`;
  }
  for (const q of app.tun.portals) out += `<g transform="translate(${q.x.toFixed(1)} ${(-q.y).toFixed(1)}) rotate(${(-q.heading).toFixed(1)})" pointer-events="none"><path d="M0 -30V30" stroke="#1d2a35" stroke-width="${Math.max(5, 2.4 * u).toFixed(1)}" stroke-linecap="round"/><path d="M-9 -30H9M-9 30H9" stroke="#1d2a35" stroke-width="${Math.max(3, 1.5 * u).toFixed(1)}"/></g>`;
  // points of the selected area, with a small circle between each pair to add one
  const ar = state.mode === 'table' ? state.areas.find((x) => x.id === app.selArea) : undefined;
  if (ar) {
    const closed = !AREAS[ar.kind].line, n = ar.pts.length;
    out += `<path d="${pathOf(ar.pts, closed)}" fill="none" stroke="#c2553a" stroke-width="${(0.8 * u).toFixed(1)}" stroke-dasharray="${(3 * u).toFixed(1)}" pointer-events="none"/>`;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = ar.pts[i], b = ar.pts[(i + 1) % n];
      out += `<circle data-amid="${i}" cx="${(a.x + b.x) / 2}" cy="${-(a.y + b.y) / 2}" r="${(4 * u).toFixed(1)}" fill="#fbfaf5" stroke="#c2553a" stroke-width="${u.toFixed(1)}" style="cursor:copy"/>`;
    }
    out += ar.pts.map((q, i) => `<rect data-apt="${i}" x="${q.x - 5 * u}" y="${-q.y - 5 * u}" width="${10 * u}" height="${10 * u}" fill="#c2553a" stroke="#fbfaf5" stroke-width="${u.toFixed(1)}" style="cursor:move"/>`).join('');
  }
  if (app.areaTool?.pts.length) {
    const def = AREAS[app.areaTool.kind];
    out += `<path d="${pathOf(app.areaTool.pts, false)}" fill="none" stroke="#c2553a" stroke-width="${(2 * u).toFixed(1)}" stroke-dasharray="${(6 * u).toFixed(1)}" pointer-events="none"/>` + app.areaTool.pts.map((q, i) => `<circle cx="${q.x}" cy="${-q.y}" r="${((i === 0 && !def.line ? 6 : 4) * u).toFixed(1)}" fill="${i === app.areaTool!.pts.length - 1 || (i === 0 && !def.line) ? '#c2553a' : '#fbfaf5'}" stroke="#c2553a" stroke-width="${u.toFixed(1)}" pointer-events="none"/>`).join('');
  }
  return out;
}
export function finishArea() {
  const t = app.areaTool;
  app.areaTool = null;
  if (t && t.pts.length >= (AREAS[t.kind].line ? 2 : 3)) {
    snapshot();
    const id = Math.max(0, ...state.areas.map((a) => a.id)) + 1;
    state.areas.push({ id, kind: t.kind, pts: t.kind === 'road' ? joinRoadEnds(t.pts, state.areas, id) : t.pts, round: true });
    app.selArea = id;
    app.note = `${AREAS[t.kind].name} placed. Drag to move it, Delete to remove it.`;
    save();
  } else app.note = '';
  render();
}
/** One brush stroke on the terrain or the painted ground, at `w` (plan mm). */
const brushSize = () => Number($<HTMLInputElement>('#brush-r').value);
const brushStrength = () => Number($<HTMLInputElement>('#brush-k').value);
function applyStroke(w: Pt) {
  const r = brushSize();
  if (app.brush === 'paint' && state.surface) {
    // a cell that reaches over the table edge is painted too, so the paint fills the table right up to its edge
    paint(state.surface, w.x, w.y, r / 2, app.paintCode, paintReach(state.table, state.holes, state.surface.cell));
  } else if (app.brush && app.brush !== 'paint' && state.terrain) sculpt(state.terrain, w.x, w.y, r, brushAmount(app.brush, brushStrength()), app.brush, edgeLimit(state.table, state.holes));
  else return false;
  return true;
}
/** Starts a stroke: one undo step, and terrain or paint that covers the whole table. */
export function startStroke() {
  snapshot(true);
  if (app.brush === 'paint') state.surface = fitSurface(state.surface, state.table);
  else state.terrain = fitTerrain(state.terrain, state.table);
}
/** One brush stroke on the plan (2D). */
export function stroke(w: Pt) { if (applyStroke(w)) render(); }

let stroking = false;
/** Strokes coming from the 3D view: shown at once, rebuilt properly when the stroke ends. */
function stroke3d(phase: 'start' | 'move' | 'end', x: number, y: number) {
  if (state.mode !== 'table' || !app.brush) return;
  if (phase === 'end') { stroking = false; save(); update3d(); return; }
  if (phase === 'start') { startStroke(); stroking = true; }
  if (!applyStroke({ x, y })) return;
  const r = brushSize();
  app.v3?.previewStroke(app.brush === 'paint' ? 'paint' : 'sculpt', state.terrain, state.surface, x, y, app.brush === 'paint' ? r / 2 : r);
}
const brushColour = () => (app.brush === 'paint' ? (app.paintCode ? surfaceColour(app.paintCode) ?? '#c2553a' : '#fbfaf5') : app.brush === 'lower' ? '#3f72b8' : app.brush === 'smooth' ? '#5a8f4e' : '#c2553a');
/** Tells the 3D view about the brush (its size and colour), or that there is none. */
export function syncBrush3d() {
  const r = brushSize();
  $('#brush-r-out').textContent = `${r} mm`;
  $('#brush-k-out').textContent = String(brushStrength());
  if (!app.v3) return;
  app.v3.setBrush(app.brush && state.mode === 'table' ? { radius: app.brush === 'paint' ? r / 2 : r, colour: brushColour() } : null, stroke3d);
  document.body.classList.toggle('brushing', !!app.brush && app.is3d);
}
/** Picks a terrain brush or ground paint (null: none). The terrain is shaped in the 3D view, so picking one goes there. */
export function setBrush(b: Brush | 'paint' | null) {
  app.brush = b;
  if (b) app.areaTool = null;
  for (const [id, k] of [['tw-raise', 'raise'], ['tw-lower', 'lower'], ['tw-smooth', 'smooth'], ['tw-paint', 'paint']] as const) $(`#${id}`).classList.toggle('on', b === k);
  $('#tw-select').classList.toggle('on', !b);
  // the brush settings sit next to the wheel while a brush is in hand
  document.body.dataset.brush = b ?? '';
  $('#bp-title').textContent = b === 'paint' ? 'Paint ground' : b ? `${b[0].toUpperCase()}${b.slice(1)} terrain` : '';
  for (const el of document.querySelectorAll<HTMLElement>('[data-surf]')) el.classList.toggle('on', b === 'paint' && Number(el.dataset.surf) === app.paintCode);
  svg.style.cursor = b ? 'crosshair' : '';
  if (b && !app.is3d) show3d(true);
  syncBrush3d();
}
const BRUSH_NOTE = 'Drag over the ground to sculpt. Right-drag turns the view, middle-drag moves it, scroll zooms. Esc stops.';

/** Makes the brush bigger or smaller (mm), within the slider's range. */
export function resizeBrush(d: number) {
  const el = $<HTMLInputElement>('#brush-r');
  el.value = String(Math.max(Number(el.min), Math.min(Number(el.max), brushSize() + d)));
  keepBrush(); syncBrush3d();
}
function keepBrush() { ui.brushR = brushSize(); ui.brushK = brushStrength(); saveUi(); }

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  // undo while drawing an area takes back its last point, redo puts it back; during a brush stroke it ends the stroke
  holds({
    undo: () => {
      const t = app.areaTool;
      if (t) {
        const p = t.pts.pop();
        if (p) (t.undone ??= []).push(p); else { app.areaTool = null; app.note = ''; }
        render();
        return true;
      }
      if (stroking) { stroking = false; app.v3?.dropStroke(); }
      return false;
    },
    redo: () => {
      const t = app.areaTool, p = t?.undone?.pop();
      if (p) { t!.pts.push(p); render(); }
      return !!t;
    },
  });
  if (ui.brushR) $<HTMLInputElement>('#brush-r').value = String(ui.brushR);
  if (ui.brushK) $<HTMLInputElement>('#brush-k').value = String(ui.brushK);
  $('#assets').addEventListener('click', (e) => {
    const row = (e.target as Element).closest('[data-area-tool]');
    if (!row || app.skipAreaClick) return;
    // an area is drawn point by point, on the plan or on the ground in 3D (or dragged onto the table whole)
    setBrush(null);
    const kind = row.getAttribute('data-area-tool') as AreaKind;
    app.areaTool = { kind, pts: [] };
    sel.clear(); app.selConn = null; app.selArea = null; app.selScenery = null;
    app.note = `Drawing a ${AREAS[kind].name.toLowerCase()}: click the ${AREAS[kind].line ? 'points of the line' : 'corners'} on the ${app.is3d ? 'ground' : 'table'}. Click the last point again${AREAS[kind].line ? '' : ' or the first one'}, or press Enter, to finish. Esc cancels.`;
    render();
  });
  // ground surfaces: pick one and paint; Erase paints the bare table back
  $('#swatches').innerHTML = SURFACES.map((x) => `<button data-surf="${x.id}" title="Paint ${x.name.toLowerCase()}"><i style="background:${x.colour}"></i>${x.name}</button>`).join('') +
    `<button data-surf="0" title="Erase the paint"><i style="background:#fbfaf5"></i>Erase</button>`;
  $('#swatches').addEventListener('click', (e) => {
    const el = (e.target as Element).closest<HTMLElement>('[data-surf]');
    if (!el) return;
    const code = Number(el.dataset.surf);
    app.paintCode = code; setBrush('paint');
    app.note = code ? `Painting ${SURFACES.find((x) => x.id === code)!.name.toLowerCase()}: drag over the ground. Esc stops.` : 'Erasing paint: drag over the ground. Esc stops.';
    render();
  });
  // clearing the terrain takes the painted ground with it; the paint can also be cleared on its own
  $('#terrain-clear').addEventListener('click', () => {
    if (isFlat(state.terrain) && (!state.surface || isBlank(state.surface))) return;
    snapshot(true); state.terrain = null; state.surface = null;
    app.note = 'Terrain and painted ground cleared. Undo brings them back.'; save(); render();
  });
  // one surface over the whole table at once (what is painted already is covered too)
  $('#ground-fill').addEventListener('click', () => {
    const code = app.paintCode;
    if (!code) { $<HTMLButtonElement>('#ground-clear').click(); return; }
    snapshot(true); state.surface = fillSurface(state.table, code);
    app.note = `The whole table is now ${SURFACES.find((x) => x.id === code)!.name.toLowerCase()}. Paint other ground on top, or Undo.`; save(); render();
  });
  $('#ground-clear').addEventListener('click', () => {
    if (!state.surface || isBlank(state.surface)) return;
    snapshot(true); state.surface = null;
    app.note = 'Painted ground cleared. Undo brings it back.'; save(); render();
  });
  $<HTMLInputElement>('#terrain-glass').addEventListener('change', (e) => { app.glass = (e.target as HTMLInputElement).checked; render(); });
  for (const id of ['#brush-r', '#brush-k']) $(id).addEventListener('input', () => { keepBrush(); syncBrush3d(); });
  syncBrush3d();
}
export { BRUSH_NOTE };
