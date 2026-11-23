// The tabs, side panels, tool wheels and the properties of the selected object.
import { AREAS, kindOf } from '../scenery.ts';
import { presets } from '../table.ts';
import { app, changed, runningIds, sel, snapshot } from './context.ts';
import { tellSpeed } from './digital-panel.ts';
import { renderTrains } from './drive.ts';
import { flip, loadOval, mirrorSel, removeSelected, rotateSel, selectAll, undo } from './editing.ts';
import { cancelDrag, commitEdit } from './input.ts';
import { BRUSH_NOTE, setBrush, syncBrush3d } from './landscape.ts';
import { fit, render } from './plan.ts';
import { $, Mode, MODES, save, saveUi, state, ui } from './state.ts';
import { renderTableForm } from './table-panel.ts';
import { leaveCab } from './view3d-panel.ts';
import { renderMotifs } from './motifs-panel.ts';

// Panels
const num = (id: string) => Math.max(100, Number($<HTMLInputElement>(id).value) || 0);
const gridSel = $<HTMLSelectElement>('#grid-size');
export function setMode(m: Mode) {
  commitEdit(); cancelDrag();
  if (state.mode === 'drive' && m !== 'drive') { runningIds.clear(); state.trains.forEach(tellSpeed); if (app.cabId != null) leaveCab(); }
  state.mode = m; sel.clear(); app.selConn = null; app.selScenery = null; app.selArea = null; app.selSignal = null;
  app.areaTool = null; setBrush(null); app.note = '';
  save(); render();
  if (m === 'drive') renderTrains();
}
// each wheel names the button under the cursor in its caption
const brushSize = $<HTMLInputElement>('#brush-r');
const capText = (b: HTMLButtonElement) => (b.id === 'tw-bigger' || b.id === 'tw-smaller' ? `${b.dataset.label} · now ${brushSize.value} mm` : b.dataset.label!);
export function setPane(p: 'parts' | 'proposals' | 'motifs') {
  ui.pane = p; saveUi();
  $<HTMLElement>('#palette').hidden = p !== 'parts';
  $<HTMLElement>('#proposals').hidden = p !== 'proposals';
  $<HTMLElement>('#motifs').hidden = p !== 'motifs';
  if (p === 'motifs') renderMotifs();
  document.body.dataset.pane = p;
}
/** The selected object or area in the Table tab, with its properties. */
export function renderObjSel() {
  // in the Track tab: the selected platform
  const pbox = $<HTMLElement>('#plat-sel'), pit = state.mode === 'track' ? state.scenery.find((x) => x.id === app.selScenery) : undefined;
  if (pbox) {
    pbox.hidden = !pit;
    const pkey = pit ? `p${pit.id}` : '';
    if (pbox.dataset.key !== pkey) { pbox.dataset.key = pkey; pbox.innerHTML = pit ? `<b>${kindOf(pit.kind)!.name}</b> selected. Drag it along the track (it snaps beside straight pieces); turn it with Q and E.<div class="row wrap"><button data-o="del">Delete</button></div>` : ''; }
  }
  const box = $<HTMLElement>('#obj-sel');
  const it = state.mode === 'table' ? state.scenery.find((x) => x.id === app.selScenery) : undefined;
  const ar = state.mode === 'table' ? state.areas.find((x) => x.id === app.selArea) : undefined;
  box.hidden = !it && !ar;
  if (!it && !ar) { box.dataset.key = ''; return; }
  const key = it ? `s${it.id}` : `a${ar!.id}`;
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  if (it) {
    box.innerHTML = `<b>${kindOf(it.kind)!.name}</b> selected. Drag it to move it; rotate it with the wheel or Q and E.<div class="row wrap"><button data-o="del">Delete</button></div>`;
    return;
  }
  const def = AREAS[ar!.kind], w = ar!.width ?? def.width;
  box.innerHTML = `<b>${def.name}</b> selected. Drag a point to reshape; click a small circle to add a point; double-click a point to remove it.` +
    (def.line ? `<div class="row"><label for="ar-w">Width</label><input id="ar-w" type="range" min="20" max="300" step="5" value="${w}"><input id="ar-wn" type="number" min="20" max="300" step="5" value="${w}"><span class="mm">mm</span></div>` : '') +
    `<label class="check" style="font-weight:400;margin:6px 0 0"><input type="checkbox" id="ar-round" ${ar!.round ? 'checked' : ''}> Round corners</label>` +
    `<div class="row wrap"><button data-o="del">Delete</button></div>`;
}

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  for (const key of ['rect', 'l', 'u'] as const)
    $(`#shape-${key}`).addEventListener('click', () => {
      state.table = presets[key](num('#table-w'), num('#table-d'));
      fit(); renderTableForm(); changed();
    });
  $('#fit').addEventListener('click', () => { if (app.is3d) app.v3?.resetView(); else { fit(); render(); } });
  gridSel.value = String(state.grid);
  gridSel.addEventListener('change', () => { state.grid = Number(gridSel.value); save(); });
  for (const m of MODES) $(`#mode-${m}`).addEventListener('click', () => setMode(m));
  // sidebars fold away with the handle on their inner edge
  for (const side of ['left', 'right'] as const)
    $(`#toggle-${side}`).addEventListener('click', () => {
      ui[side] = !ui[side]; saveUi();
      const b = $<HTMLButtonElement>(`#toggle-${side}`);
      b.textContent = (side === 'left') === ui[side] ? '‹' : '›';
      b.title = ui[side] ? 'Hide panel' : 'Show panel';
      render();
      setTimeout(() => { if (app.is3d) app.v3?.resize(); }, 260);
    });
  for (const side of ['left', 'right'] as const) {
    const b = $<HTMLButtonElement>(`#toggle-${side}`);
    b.textContent = (side === 'left') === ui[side] ? '‹' : '›';
    b.title = ui[side] ? 'Hide panel' : 'Show panel';
  }
  // sections remember whether they are open
  for (const d of document.querySelectorAll<HTMLDetailsElement>('details.sec')) {
    if (d.id in ui.open) d.open = ui.open[d.id];
    d.addEventListener('toggle', () => { ui.open[d.id] = d.open; saveUi(); });
  }
  for (const wheel of document.querySelectorAll<HTMLElement>('.wheel')) {
    const cap = wheel.querySelector<HTMLElement>('.cap')!;
    for (const b of wheel.querySelectorAll<HTMLButtonElement>('button')) {
      b.setAttribute('aria-label', b.dataset.label!);
      b.title = b.dataset.label!;
      const show = () => { cap.textContent = capText(b); };
      b.addEventListener('pointerenter', show); b.addEventListener('focus', show);
      b.addEventListener('pointerleave', () => { cap.textContent = cap.dataset.default!; });
      b.addEventListener('blur', () => { cap.textContent = cap.dataset.default!; });
    }
  }
  $('#tw-select').addEventListener('click', () => { setBrush(null); app.areaTool = null; app.note = ''; render(); });
  for (const [id, k] of [['tw-raise', 'raise'], ['tw-lower', 'lower'], ['tw-smooth', 'smooth']] as const)
    $(`#${id}`).addEventListener('click', () => { setBrush(app.brush === k ? null : k); app.note = app.brush ? BRUSH_NOTE : ''; render(); });
  $('#tw-delete').addEventListener('click', () => { if (app.selScenery != null || app.selArea != null) removeSelected(); else { app.note = 'Select an object or area first.'; render(); } });
  $('#tw-rotate').addEventListener('click', () => { if (app.selScenery != null) rotateSel(-15); else { app.note = 'Select a tree, building or platform to rotate it.'; render(); } });
  for (const [id, d] of [['tw-bigger', 40], ['tw-smaller', -40]] as const)
    $(`#${id}`).addEventListener('click', (e) => {
      brushSize.value = String(Math.max(80, Math.min(450, Number(brushSize.value) + d))); syncBrush3d();
      $<HTMLElement>('#twheel .cap').textContent = capText(e.currentTarget as HTMLButtonElement);
    });
  $('#tw-undo').addEventListener('click', undo);
  $('#status-x').addEventListener('click', () => { app.note = ''; render(); });
  $('#pane-parts').addEventListener('click', () => setPane('parts'));
  $('#pane-props').addEventListener('click', () => setPane('proposals'));
  $('#pane-motifs').addEventListener('click', () => setPane('motifs'));
  $('#plat-sel').addEventListener('click', (e) => {
    if ((e.target as HTMLElement).dataset.o === 'del') { removeSelected(); $<HTMLElement>('#plat-sel').dataset.key = ''; }
  });
  $('#obj-sel').addEventListener('click', (e) => {
    if ((e.target as HTMLElement).dataset.o === 'del') { removeSelected(); $<HTMLElement>('#obj-sel').dataset.key = ''; }
  });
  $('#obj-sel').addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement, a = state.areas.find((x) => x.id === app.selArea);
    if (!a) return;
    if (el.id === 'ar-w' || el.id === 'ar-wn') {
      a.width = Math.max(20, Math.min(300, Number(el.value) || 20));
      const other = $<HTMLInputElement>(el.id === 'ar-w' ? '#ar-wn' : '#ar-w');
      if (other) other.value = String(a.width);
    }
    if (el.id === 'ar-round') a.round = el.checked;
    save(); render();
  });
  $('#flip').addEventListener('click', flip);
  $('#selall').addEventListener('click', selectAll);
  $('#rotl').addEventListener('click', () => rotateSel(15));
  $('#rotr').addEventListener('click', () => rotateSel(-15));
  $('#mirror').addEventListener('click', mirrorSel);
  $('#del').addEventListener('click', removeSelected);
  $('#undo').addEventListener('click', undo);
  $('#oval').addEventListener('click', loadOval);
  $('#clear').addEventListener('click', () => { app.ghost = null; app.drag = null; app.carry = null; if (!state.pieces.length) return render(); snapshot(); state.pieces = []; app.selConn = null; app.last = null; sel.clear(); changed(); });
}
