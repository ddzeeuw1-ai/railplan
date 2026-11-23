// The start page: a new project or carrying on with the current one.
import { bbox, presets } from '../table.ts';
import { legoTrains, ownedTrains } from '../trains.ts';
import { app, changed, history, runningIds, sel } from './context.ts';
import { designData, esc, loadDesign, readDesigns, renderDesigns, setName } from './designs.ts';
import { loadOval } from './editing.ts';
import { setMode } from './panels.ts';
import { fit, render } from './plan.ts';
import { $, saveUi, state, ui } from './state.ts';
import { renderTableForm } from './table-panel.ts';

// Start page: a new project (name, scale, track system, control, table), or carry on with what is there
const startBox = $<HTMLElement>('#start');
export function showStart(fresh: boolean) {
  const list = readDesigns();
  $('#start-continue').innerHTML = `Continue: ${esc(state.name || 'Untitled')}<small>${state.pieces.length} track pieces · table ${Math.round(bbox(state.table).w)} × ${Math.round(bbox(state.table).h)} mm</small>`;
  $('#start-designs').innerHTML = list.map((d, i) => `<div class="design"><button data-open="${i}" title="Open">${esc(d.name)}<small>${new Date(d.saved).toLocaleDateString('en-GB')} · ${d.data.pieces.length} pieces</small></button></div>`).join('') || '<div class="hint" style="margin:0">No saved designs yet.</div>';
  $<HTMLInputElement>('#start-show').checked = ui.startup;
  startBox.hidden = false;
  setTimeout(() => (fresh ? $<HTMLInputElement>('#np-name') : $<HTMLButtonElement>('#start-continue')).focus());
}
const hideStart = () => { startBox.hidden = true; };
document.addEventListener('change', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.name === 'np-sys') $<HTMLSelectElement>('#np-scale').value = t.value === 'lego' ? 'L' : 'H0';
  if (t.id === 'np-scale') {
    // keep an H0 system that is already chosen; otherwise the first of the scale
    const cur = (document.querySelector('input[name="np-sys"]:checked') as HTMLInputElement | null)?.value;
    const want = t.value === 'L' ? 'lego' : cur && cur !== 'lego' ? cur : 'marklin-c';
    const r = document.querySelector<HTMLInputElement>(`input[name="np-sys"][value="${want}"]`); if (r) r.checked = true;
  }
});
function createProject() {
  const val = (name: string) => (document.querySelector(`input[name="${name}"]:checked`) as HTMLInputElement).value;
  const shape = $<HTMLSelectElement>('#np-shape').value as 'rect' | 'l' | 'u';
  const w = Math.max(300, Number($<HTMLInputElement>('#np-w').value) || 2400), h = Math.max(300, Number($<HTMLInputElement>('#np-d').value) || 1200);
  history.length = 0; // undo stays within this project
  Object.assign(state, {
    table: presets[shape](w, h), holes: [], pieces: [], signals: [], scenery: [], areas: [], terrain: null, surface: null, nextId: 1,
    system: { scale: val('np-sys') === 'lego' ? 'L' : $<HTMLSelectElement>('#np-scale').value, track: val('np-sys'), control: val('np-ctl') as 'digital' | 'analog' },
  });
  sel.clear(); app.selConn = null; app.last = null; runningIds.clear(); app.net = null;
  // LEGO: LEGO trains to start with, and no limit to owned stock (none of it is LEGO)
  // a system other than Märklin C: the example stock of owned track is Märklin C, so no limit to it
  if (state.system.track !== 'marklin-c' && state.system.track !== 'lego') { state.own.build = false; state.own.generate = false; ui.genStock = 'all'; }
  // nor a count of pieces short against it (fill in your own pieces in the Track tab to count again)
  if (state.system.track !== 'marklin-c') state.inventory.enabled = false;
  if (state.system.track === 'lego') { state.trains = legoTrains(); state.own.trains = false; state.own.build = false; state.own.generate = false; ui.genStock = 'all'; }
  // the controls follow
  for (const k of Object.keys(state.own) as (keyof typeof state.own)[]) { const box = document.getElementById(`own-${k}`) as HTMLInputElement | null; if (box) box.checked = !!state.own[k]; }
  const gs = document.getElementById('gen-stock') as HTMLSelectElement | null; if (gs && ui.genStock) gs.value = ui.genStock;
  else if (state.trains.some((t) => t.loco.startsWith('lego-'))) state.trains = ownedTrains();
  setName($<HTMLInputElement>('#np-name').value.trim());
  $<HTMLInputElement>('#table-w').value = String(w); $<HTMLInputElement>('#table-d').value = String(h);
  renderTableForm(); fit();
  hideStart();
  if (val('np-begin') === 'oval') { loadOval(); setMode('track'); } else { setMode('table'); }
  app.note = `Project "${state.name || 'Untitled'}" created.`;
  changed();
}

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  $('#start-continue').addEventListener('click', hideStart);
  $<HTMLInputElement>('#start-show').addEventListener('change', (e) => { ui.startup = (e.target as HTMLInputElement).checked; saveUi(); });
  $('#start-file').addEventListener('click', () => { hideStart(); $<HTMLInputElement>('#design-file').click(); });
  $('#start-designs').addEventListener('click', (e) => {
    const el = (e.target as Element).closest<HTMLButtonElement>('[data-open]');
    if (!el) return;
    const d = readDesigns()[Number(el.dataset.open)];
    try { loadDesign(d.data, false); setName(d.name); app.note = `Design "${d.name}" opened.`; } catch { app.note = 'This saved design is damaged.'; }
    hideStart(); render();
  });
  startBox.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideStart(); });
  $('#np-create').addEventListener('click', createProject);
  $('#np-name').addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') createProject(); });
  renderDesigns();
  $('#save-file').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(designData(), null, 1)], { type: 'application/json' }));
    a.download = `${(state.name.trim() || 'model-railway').replace(/[^\w\- ]+/g, '').trim() || 'model-railway'}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $('#open-file').addEventListener('click', () => $<HTMLInputElement>('#design-file').click());
  $<HTMLInputElement>('#design-file').addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try { const d = JSON.parse(await file.text()); loadDesign(d, true); setName(typeof d.name === 'string' && d.name ? d.name : file.name.replace(/\.json$/i, '')); }
    catch { app.note = 'This file is not a model railway design.'; render(); }
    (e.target as HTMLInputElement).value = '';
  });
}
