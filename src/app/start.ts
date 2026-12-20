// The start page: a new project or carrying on with the current one.
import { bbox, presets } from '../table.ts';
import { fillSurface, SURFACES } from '../terrain.ts';
import { legoTrains, ownedTrains } from '../trains.ts';
import { app, changed, clearHistory, runningIds, sel } from './context.ts';
import examples from '../../data/examples.json' with { type: 'json' };
import { designData, esc, keepCurrent, layoutKey, pristine, loadDesign, openFile, readDesigns, renderDesigns, setName, stopViewing } from './designs.ts';
import { loadOval } from './editing.ts';
import { setMode } from './panels.ts';
import { drawLine, fit, render } from './plan.ts';
import { tourOnce } from './tour.ts';
import { type Placed } from '../layout.ts';
import { type Pt } from '../table.ts';
import { $, saveUi, state, ui } from './state.ts';
import { renderTableForm } from './table-panel.ts';
import { renderStock } from './stock-panel.ts';
import { library } from './my-library.ts';

// Start page: a new project (name, scale, track system, control, table), or carry on with what is there
const startBox = $<HTMLElement>('#start');
export function showStart(fresh: boolean) {
  const list = readDesigns();
  $('#start-continue').innerHTML = `Continue: ${esc(state.name || 'Untitled')}<small>${state.pieces.length} track pieces · table ${Math.round(bbox(state.table).w)} × ${Math.round(bbox(state.table).h)} mm</small>`;
  $('#start-designs').innerHTML = list.map((d, i) => `<div class="design"><button data-open="${i}" title="Open">${esc(d.name)}<small>${new Date(d.saved).toLocaleDateString('en-GB')} · ${d.data.pieces.length} pieces</small></button></div>`).join('') || '<div class="hint" style="margin:0">No saved designs yet.</div>';
  $<HTMLInputElement>('#start-show').checked = ui.startup;
  renderShapes();
  startBox.hidden = false;
  setTimeout(() => (fresh ? $<HTMLInputElement>('#np-name') : $<HTMLButtonElement>('#start-continue')).focus());
}
const hideStart = () => { startBox.hidden = true; };
/** The table choices on the new-project page: the three shapes, then your own saved tables. */
function renderShapes() {
  const box = $<HTMLSelectElement>('#np-shape'), was = box.value, mine = library().tables;
  box.innerHTML = '<option value="rect">Rectangle</option><option value="l">L-shape</option><option value="u">U-shape</option>'
    + (mine.length ? `<optgroup label="My tables">${mine.map((t) => `<option value="my:${t.id}">${esc(t.name)}</option>`).join('')}</optgroup>` : '');
  box.value = [...box.options].some((o) => o.value === was) ? was : 'rect';
  shapeChosen();
}
/** A saved table has its own size: show it, and the width and depth boxes are not used. */
function shapeChosen() {
  const v = $<HTMLSelectElement>('#np-shape').value, t = v.startsWith('my:') ? library().tables.find((x) => x.id === v.slice(3)) : null;
  for (const id of ['#np-w', '#np-d']) $<HTMLInputElement>(id).disabled = !!t;
  if (t) { const b = bbox(t.table); $<HTMLInputElement>('#np-w').value = String(Math.round(b.w)); $<HTMLInputElement>('#np-d').value = String(Math.round(b.h)); }
}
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
  const choice = $<HTMLSelectElement>('#np-shape').value;
  // one of your own saved tables, with its holes; else a shape at the size typed
  const mine = choice.startsWith('my:') ? library().tables.find((t) => t.id === choice.slice(3)) : undefined;
  const shape = (choice in presets ? choice : 'rect') as 'rect' | 'l' | 'u';
  const w = Math.max(300, Number($<HTMLInputElement>('#np-w').value) || 2400), h = Math.max(300, Number($<HTMLInputElement>('#np-d').value) || 1200);
  const table: Pt[] = mine ? mine.table.map((q) => ({ ...q })) : presets[shape](w, h);
  clearHistory(); // undo stays within this project
  Object.assign(state, {
    table, holes: mine ? JSON.parse(JSON.stringify(mine.holes)) : [], pieces: [], signals: [], scenery: [], areas: [], terrain: null, nextId: 1,
    // the whole table in one ground surface (meadow, sand…) from the start, if one was picked
    surface: fillSurface(table, Number($<HTMLSelectElement>('#np-ground').value) || 0),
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
  $<HTMLInputElement>('#table-w').value = String(Math.round(bbox(table).w)); $<HTMLInputElement>('#table-d').value = String(Math.round(bbox(table).h));
  renderTableForm(); renderStock(); fit();
  hideStart();
  if (val('np-begin') === 'oval') { loadOval(); setMode('track'); } else { setMode('table'); }
  app.note = `Project "${state.name || 'Untitled'}" created.`;
  changed();
  tourOnce();
}

// Example layouts (data/examples.json, made by npm run examples): open one to look round and drive
const EXAMPLES = examples as unknown as ({ example: string; name: string; note: string; table: Pt[]; pieces: Placed[]; system: { track: string } } & Record<string, unknown>)[];
function thumb(d: (typeof EXAMPLES)[number]) {
  const b = bbox(d.table), w = 200, h = Math.round((w * (b.h + 60)) / (b.w + 60));
  return `<svg viewBox="${b.x - 30} ${-(b.y + b.h) - 30} ${b.w + 60} ${b.h + 60}" width="${w}" height="${h}" aria-hidden="true"><polygon points="${d.table.map((q) => `${q.x},${-q.y}`).join(' ')}" fill="#fff" stroke="#1d2a35" stroke-width="10"/>${d.pieces.map((q) => drawLine(q, '#1d2a35', 26, 1)).join('')}</svg>`;
}
function openExample(i: number) {
  const d = EXAMPLES[i];
  if (!d) return;
  const kept = keepCurrent('opening an example');
  stopViewing();
  loadDesign(JSON.parse(JSON.stringify({ ...d, inventory: undefined })), false);
  // LEGO: no limit to owned stock (none of it is LEGO), as for a new LEGO project
  const lego = d.system.track === 'lego';
  if (lego) { Object.assign(state.own, { trains: false, build: false, generate: false }); ui.genStock = 'all'; }
  for (const k of Object.keys(state.own) as (keyof typeof state.own)[]) { const box = document.getElementById(`own-${k}`) as HTMLInputElement | null; if (box) box.checked = !!state.own[k]; }
  const gs = document.getElementById('gen-stock') as HTMLSelectElement | null; if (gs && ui.genStock) gs.value = ui.genStock;
  setName(d.name);
  hideStart();
  setMode('drive');
  app.note = `Example “${d.name}” opened: press Start all to run the trains, or switch to 3D.${kept ? ` Your previous layout is saved under Designs as “${kept}”.` : ''}`;
  changed();
  tourOnce();
}

/** Saves the layout as a .json file: the backup that works on any computer. */
export function saveFile() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ ...designData(), library: library() }, null, 1)], { type: 'application/json' }));
  a.download = `${(state.name.trim() || 'model-railway').replace(/[^\w\- ]+/g, '').trim() || 'model-railway'}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  ui.lastFile = new Date().toISOString(); saveUi();
  app.note = `Saved as “${a.download}” in your downloads.`;
  renderFileHint(); render();
}
/** The line under the file buttons: when the layout was last saved as a file. */
export function renderFileHint() {
  const t = ui.lastFile ? new Date(ui.lastFile) : null;
  $('#file-when').textContent = t ? `Last saved as a file: ${t.toLocaleDateString('en-GB')} ${t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.` : 'Not saved as a file yet.';
}

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  $('#np-ground').insertAdjacentHTML('beforeend', SURFACES.filter((x) => x.name !== 'Asphalt' && x.name !== 'Rock').map((x) => `<option value="${x.id}">${x.name}</option>`).join(''));
  $('#start-continue').addEventListener('click', hideStart);
  $<HTMLInputElement>('#start-show').addEventListener('change', (e) => { ui.startup = (e.target as HTMLInputElement).checked; saveUi(); });
  $('#start-file').addEventListener('click', () => { hideStart(); $<HTMLInputElement>('#design-file').click(); });
  $('#start-designs').addEventListener('click', (e) => {
    const el = (e.target as Element).closest<HTMLButtonElement>('[data-open]');
    if (!el) return;
    const d = readDesigns()[Number(el.dataset.open)];
    keepCurrent('opening a design');
    try { stopViewing(); loadDesign(d.data, false); setName(d.name); app.note = `Design "${d.name}" opened.`; } catch { app.note = 'This saved design is damaged.'; }
    hideStart(); render();
  });
  startBox.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideStart(); });
  $('#np-create').addEventListener('click', createProject);
  $('#np-shape').addEventListener('change', shapeChosen);
  $('#np-name').addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') createProject(); });
  renderDesigns();
  for (const d of EXAMPLES) pristine.add(layoutKey(d.pieces));
  $('#start-examples').innerHTML = EXAMPLES.map((d, i) => `<button class="example" data-example="${i}">${thumb(d)}<span><b>${esc(d.name)}</b><small>${esc(d.note)}</small></span></button>`).join('');
  $('#start-examples').addEventListener('click', (e) => { const el = (e.target as Element).closest<HTMLElement>('[data-example]'); if (el) openExample(Number(el.dataset.example)); });
  // Ctrl/Cmd+S saves a file instead of the browser saving the page
  window.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); e.stopImmediatePropagation(); saveFile(); } }, true);
  // a design file dropped anywhere on the window opens it
  const hasFile = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  let depth = 0;
  window.addEventListener('dragenter', (e) => { if (!hasFile(e)) return; depth++; document.body.dataset.drop = '1'; });
  window.addEventListener('dragleave', (e) => { if (!hasFile(e)) return; if (--depth <= 0) { depth = 0; delete document.body.dataset.drop; } });
  window.addEventListener('dragover', (e) => { if (hasFile(e)) { e.preventDefault(); e.dataTransfer!.dropEffect = 'copy'; } });
  window.addEventListener('drop', (e) => {
    if (!hasFile(e)) return;
    e.preventDefault(); depth = 0; delete document.body.dataset.drop;
    const file = e.dataTransfer!.files[0];
    if (!file) return;
    if (!/\.json$/i.test(file.name) && file.type !== 'application/json') { app.note = `“${file.name}” is not a design file: drop a .json file saved by Railplan.`; render(); return; }
    hideStart(); void openFile(file);
  });
  renderFileHint();
  $('#save-file').addEventListener('click', saveFile);
  $('#save-warn-file').addEventListener('click', saveFile);
  $('#open-file').addEventListener('click', () => $<HTMLInputElement>('#design-file').click());
  $<HTMLInputElement>('#design-file').addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (file) await openFile(file);
    (e.target as HTMLInputElement).value = '';
  });
}
