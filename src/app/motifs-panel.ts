// Track tab, Motifs pane: ready-made arrangements to drop onto the layout, and your own saved ones.
// Drag a motif onto an open end (Tab: join it by another of its ends; R: turn it while it floats
// free), or click it to attach it at the selected open end.
import { inSystem } from '../c-track.ts';
import { C_TRACK } from '../c-track.ts';
import { analyse, inheritLevel, type Placed, type WorldConn } from '../layout.ts';
import { type Motif, motifCounts, motifFrom, motifs, placeMotif } from '../motifs.ts';
import { kindOf, type SceneryItem, widthOf } from '../scenery.ts';
import { planPoint, setCarry3d, snapReach } from './edit3d.ts';
import { holds } from './in-hand.ts';
import { app, changed, sel, snapshot } from './context.ts';
import { drawGhost } from './ghost.ts';
import { sceneryShape } from './landscape.ts';
import { drawLine, render } from './plan.ts';
import { $, state } from './state.ts';

const KEY = 'modelspoor.motifs.v1';
const CATEGORIES: [string, string][] = [['stations', 'Stations'], ['loops', 'Passing loops'], ['sidings', 'Sidings and yards'], ['junctions', 'Junctions, crossovers and crossings'], ['eights', 'Figure eights and viaducts'], ['mine', 'My motifs']];

// ---- your own motifs, kept in this browser ----
function mine(): Motif[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as { id: string; name: string; pieces: Placed[]; scenery?: SceneryItem[] }[];
    return raw.flatMap((r) => { const m = motifFrom(r.name, r.pieces.filter((p) => C_TRACK[p.article]), r.scenery ?? []); return m ? [{ ...m, id: r.id }] : []; });
  } catch { return []; }
}
function keepMine(list: Motif[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list.map((m) => ({ id: m.id, name: m.name, pieces: m.pieces, scenery: m.scenery })))); }
  catch { app.note = 'Your motifs could not be stored in this browser.'; }
}
const all = () => [...motifs(), ...mine()];

// ---- the list ----
const thumbs = new Map<string, string>();
function thumb(m: Motif) {
  if (thumbs.has(m.id)) return thumbs.get(m.id)!;
  const pts = m.pieces.flatMap((p) => [{ x: p.x, y: p.y }]), xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const pad = 140, x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
  // one scale for all, so motifs compare in size; very long ones are shrunk to fit
  const k = Math.min(0.16, 220 / (x1 - x0)), w = (x1 - x0) * k, h = Math.max(30, Math.min(130, (y1 - y0) * k));
  const sc = m.scenery.map((q) => `<g transform="translate(${q.x} ${-q.y}) rotate(${-q.rot})">${sceneryShape(q.kind, 4, '', q.w)}</g>`).join('');
  const svgText = `<svg viewBox="${x0} ${-y1} ${x1 - x0} ${y1 - y0}" width="${w}" height="${h.toFixed(0)}" preserveAspectRatio="xMidYMid meet">${sc}${m.pieces.map((p) => drawLine(p, '#1d2a35', 22, 1)).join('')}<circle cx="0" cy="0" r="22" fill="#c2553a"/></svg>`;
  thumbs.set(m.id, svgText);
  return svgText;
}
export function renderMotifs() {
  const box = $<HTMLElement>('#motifs');
  if (box.hidden) return;
  const left = state.own.build && state.inventory.enabled ? (a: string) => (state.inventory.stock[a] ?? 0) - (app.ana.counts.get(a) ?? 0) : null;
  const short = (m: Motif) => (left ? [...motifCounts(m)].reduce((n, [a, c]) => n + Math.max(0, c - Math.max(0, left(a))), 0) : 0);
  // only motifs made of the project's track system
  const list = all().filter((m) => m.pieces.every((p) => inSystem(p.article)));
  const row = (m: Motif) => {
    const s = short(m);
    return `<div class="motif" role="button" tabindex="0" data-motif="${m.id}" title="Drag onto an open end of the track, or click to attach at the selected end">${thumb(m)}<span><b>${m.name}</b>${m.note}<em class="rest${s ? ' op' : ''}">${m.pieces.length} pieces${s ? ` · ${s} short` : ''}</em></span>${m.category === 'mine' ? `<button class="x" data-motif-del="${m.id}" title="Delete this motif">×</button>` : ''}</div>`;
  };
  box.innerHTML = `<div class="hint" style="margin:0 0 8px">Drag a motif onto an open end of the track, or select an open end and click a motif. While dragging: <b>Tab</b> joins it by another end, <b>R</b> turns it.</div>` +
    CATEGORIES.map(([cat, title]) => {
      const items = list.filter((m) => m.category === cat);
      if (cat === 'mine') return `<h2>${title}</h2>${items.map(row).join('')}<div class="row" style="margin-top:4px"><input id="motif-name" type="text" placeholder="Name for the selection" style="flex:1;min-width:0"><button id="motif-save">Save selection</button></div><div class="hint">Select some track (and drag over platforms or buildings beside it) and save it here to use it again.</div>`;
      return items.length ? `<h2>${title}</h2>${items.map(row).join('')}` : '';
    }).join('');
}

// ---- carrying a motif onto the plan ----
interface Carry { m: Motif; end: number; turn: number; x: number; y: number; cx: number; cy: number; active: boolean; result: { pieces: Placed[]; scenery: SceneryItem[]; joined: boolean; clean: boolean } | null }
let carry: Carry | null = null;
const SNAP_PX = 70;

function layAt(m: Motif, end: number, target: { x: number; y: number; heading: number }, turn = 0) {
  const placed = placeMotif(m, end, target, 800000, turn);
  const a = analyse([...state.pieces, ...placed.pieces], state.table, state.holes, state.rules.clearance);
  const clean = placed.pieces.every((p) => !a.collisions.has(p.id) && !a.outside.has(p.id));
  return { ...placed, clean };
}
function follow() {
  if (!carry?.active) return;
  // over the plan or over the 3D view
  const w = planPoint(carry.cx, carry.cy);
  if (!w) { carry.result = null; app.ghost = null; return paint(); }
  // the nearest open end of the layout within reach takes the motif
  let best: WorldConn | null = null, bd = snapReach(SNAP_PX);
  if (!carry.m.closed) for (const o of app.ana.open) { const d = Math.hypot(o.x - w.x, o.y - w.y); if (d < bd) { bd = d; best = o; } }
  const laid = best ? layAt(carry.m, carry.end, best) : layAt(carry.m, carry.end, { x: w.x, y: w.y, heading: carry.turn }, 0);
  carry.result = { ...laid, joined: !!best };
  paint();
}
function paint() {
  const res = carry?.result;
  app.ghost = res ? { pieces: res.pieces, connected: res.joined, clean: res.clean } : null;
  if (app.is3d) {
    // the platforms and buildings that come with it, as outlines on the ground
    setCarry3d({ bands: (res?.scenery ?? []).map((q) => ({ pts: footprint(q), colour: '#2f6b4a', width: 8, opacity: 0.8, closed: true })) });
    return;
  }
  drawGhost();
  const g = document.getElementById('ghost');
  if (g && res?.scenery.length) g.insertAdjacentHTML('afterbegin', res.scenery.map((q) => `<g transform="translate(${q.x} ${-q.y}) rotate(${-q.rot})" opacity=".6">${sceneryShape(q.kind, 1 / state.view.s, '', q.w)}</g>`).join(''));
}
function footprint(q: SceneryItem) {
  const k = kindOf(q.kind)!, r = (q.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), w = widthOf(q) / 2, d = k.d / 2;
  return [[-w, -d], [w, -d], [w, d], [-w, d]].map(([u, v]) => ({ x: q.x + c * u - s * v, y: q.y + s * u + c * v, z: 4 }));
}
/** Puts the motif in hand away without laying it. */
function drop() {
  carry = null; app.ghost = null;
  document.body.classList.remove('dragging');
  setCarry3d({}); drawGhost();
}
/** Lays the motif's pieces and scenery on the layout for real. */
function commit(pieces: Placed[], scenery: SceneryItem[], name: string) {
  snapshot();
  const ids = new Map(pieces.map((p) => [p.id, state.nextId++]));
  const fresh = pieces.map((p) => ({ ...p, id: ids.get(p.id)! }));
  state.pieces.push(...fresh);
  state.pieces = inheritLevel(state.pieces, new Set(fresh.map((p) => p.id)));
  let sid = Math.max(0, ...state.scenery.map((x) => x.id));
  state.scenery.push(...scenery.map((q) => ({ ...q, id: ++sid })));
  sel.clear(); for (const p of fresh) sel.add(p.id);
  app.selConn = null; app.last = null;
  app.ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
  const plat = scenery.filter((q) => kindOf(q.kind)?.group === 'platform').length, bld = scenery.length - plat;
  const extra = [plat ? `${plat} platform${plat > 1 ? 's' : ''}` : '', bld ? `${bld} building${bld > 1 ? 's' : ''}` : ''].filter(Boolean).join(' and ');
  app.note = `${name} laid${extra ? `, with ${extra}` : ''}. It is selected: drag to move it, or Del to remove it.`;
  changed();
}

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  holds({ undo: () => { if (!carry?.active) return false; drop(); return true; } });
  const box = $<HTMLElement>('#motifs');
  box.addEventListener('pointerdown', (ev) => {
    const e = ev as PointerEvent, el = e.target as Element;
    if (el.closest('[data-motif-del]') || el.closest('input,button')) return;
    const row = el.closest<HTMLElement>('[data-motif]');
    const m = row && all().find((x) => x.id === row.dataset.motif);
    if (m) e.preventDefault();
    if (m) carry = { m, end: 0, turn: 0, x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, active: false, result: null };
  });
  window.addEventListener('pointermove', (e) => {
    if (!carry) return;
    if (e.buttons === 0) return drop();
    if (!carry.active && Math.hypot(e.clientX - carry.x, e.clientY - carry.y) < 6) return;
    carry.active = true; carry.cx = e.clientX; carry.cy = e.clientY;
    document.body.classList.add('dragging'); window.getSelection()?.removeAllRanges();
    follow();
  });
  window.addEventListener('pointerup', () => {
    if (!carry) return;
    const c = carry;
    drop();
    if (!c.active) {
      // a click: attach at the selected open end, if there is one
      const at = app.selConn && app.ana.open.find((o) => o.piece === app.selConn!.piece && o.conn === app.selConn!.conn);
      if (!at) { app.note = `Drag "${c.m.name}" onto the table or an open end, or select an open end first and click it.`; return render(); }
      const laid = layAt(c.m, 0, at);
      if (!laid.clean) { app.note = `"${c.m.name}" does not fit at this end: it would hit other track or run off the table. Drag it, and press Tab to try another of its ends.`; return render(); }
      return commit(laid.pieces, laid.scenery, c.m.name);
    }
    if (c.result) commit(c.result.pieces, c.result.scenery, c.m.name);
  });
  window.addEventListener('keydown', (e) => {
    if (!carry?.active) return;
    if (e.key === 'Tab') { e.preventDefault(); carry.end = (carry.end + 1) % Math.max(1, carry.m.ends.length); follow(); }
    if (e.key === 'r' || e.key === 'R') { e.preventDefault(); e.stopImmediatePropagation(); carry.turn = (carry.turn + 30) % 360; follow(); }
    if (e.key === 'Escape') { e.stopImmediatePropagation(); drop(); }
  }, true);
  box.addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    const del = el.closest<HTMLElement>('[data-motif-del]');
    if (del) { keepMine(mine().filter((m) => m.id !== del.dataset.motifDel)); thumbs.delete(del.dataset.motifDel!); return renderMotifs(); }
    if (el.id === 'motif-save') {
      const name = ($<HTMLInputElement>('#motif-name').value || '').trim() || `My motif ${mine().length + 1}`;
      const pieces = state.pieces.filter((p) => sel.has(p.id));
      if (!pieces.length) { app.note = 'Select the track you want to keep as a motif first (drag a box around it, or Shift-click pieces).'; return render(); }
      // platforms and buildings standing beside the selected track come along
      const near = state.scenery.filter((q) => pieces.some((p) => Math.hypot(p.x - q.x, p.y - q.y) < 260) && (kindOf(q.kind)?.group === 'platform' || kindOf(q.kind)?.group === 'building'));
      const m = motifFrom(name, pieces, near);
      if (!m) return;
      keepMine([...mine(), m]);
      app.note = `"${name}" saved under My motifs.`;
      renderMotifs(); render();
    }
  });
}
