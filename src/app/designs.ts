// Project tab: printing to scale, and saving and opening designs.
import { translateNow } from './i18n.ts';
import { C_TRACK, SYSTEMS } from '../c-track.ts';
import { LAYOUT_VERSION, migrateLayout } from '../migrate.ts';
import { type Placed } from '../layout.ts';
import { kindOf, sceneryCounts, type SceneryItem } from '../scenery.ts';
import { bbox } from '../table.ts';
import { app, changed, clearHistory, runningIds, sel } from './context.ts';
import { grownItems } from './landscape.ts';
import { fit, layers, render } from './plan.ts';
import { showStart } from './start.ts';
import { $, OLD_STORE, save, session, state, STORE } from './state.ts';
import { renderStock } from './stock-panel.ts';
import { renderTableForm } from './table-panel.ts';
import { libraryFromFile } from '../library.ts';
import { importLibrary } from './my-library.ts';

// Printing to scale, saving and opening
function printSheet() {
  const b = bbox(state.table);
  const N = [5, 10, 20, 25, 50, 100].find((k) => { const m = 60 * 0.2646 * k; return (b.w + 2 * m) / k <= 273 && (b.h + 2 * m) / k <= 160; }) ?? 100;
  const u = 0.2646 * N, m = 60 * u;
  const L = layers(u, false);
  const inv = state.inventory;
  const rows = [...app.ana.counts].sort().map(([a, c]) => {
    const have = inv.stock[a] ?? 0;
    return `<tr><td>${a}</td><td>${C_TRACK[a].name}</td><td>${c}</td>${inv.enabled ? `<td>${have}</td><td>${Math.max(0, c - have) || ''}</td>` : ''}</tr>`;
  }).join('') + [...sceneryCounts([...state.scenery, ...grownItems()])].map(([k, n]) => `<tr><td>scenery</td><td>${kindOf(k)!.name}</td><td>${n}</td>${inv.enabled ? `<td>0</td><td>${n}</td>` : ''}</tr>`).join('');
  $('#print').innerHTML = `<header><h1>${esc(state.name || 'Model railway')}</h1><div>Märklin H0 · C track · scale 1:${N} · dimensions in mm · ${new Date().toLocaleDateString('en-GB')}</div></header>
    <svg viewBox="${b.x - m} ${-(b.y + b.h) - m} ${b.w + 2 * m} ${b.h + 2 * m}" width="${((b.w + 2 * m) / N).toFixed(1)}mm" height="${((b.h + 2 * m) / N).toFixed(1)}mm">${L.table}${L.track}${L.ends}${L.dims}</svg>
    <h2>Parts list${inv.enabled ? ' and shopping list' : ''}</h2>
    <table><tr><th>Article</th><th>Description</th><th>Needed</th>${inv.enabled ? '<th>Owned</th><th>To buy</th>' : ''}</tr>${rows}</table>
    <p>Track length ${(app.ana.length / 1000).toFixed(2)} m · ${state.pieces.length} track pieces · table ${Math.round(b.w)} × ${Math.round(b.h)} mm</p>`;
  translateNow();
  window.print();
}
// Designs: kept under a name in this browser, and saved to or opened from a file
const DESIGNS = 'modelspoor.designs.v2';
/** Key used before version 3; read once and migrated. */
const OLD_DESIGNS = 'modelspoor.ontwerpen.v1';
export interface Design { name: string; saved: string; data: ReturnType<typeof designData> }
export const designData = () => ({ app: 'modelspoor', version: LAYOUT_VERSION, name: state.name, system: state.system, table: state.table, holes: state.holes, pieces: state.pieces, nextId: state.nextId, trains: state.trains, signals: state.signals, scenery: state.scenery, areas: state.areas, terrain: state.terrain, surface: state.surface, rules: state.rules, digital: state.digital, inventory: state.inventory, gear: state.gear });
/** Puts a design on the sheet; throws an error if it is not a valid design. */
export function loadDesign(d: any, withStock: boolean) {
  migrateLayout(d);
  if (d?.app !== 'modelspoor' || !Array.isArray(d.table) || d.table.length < 3 || !Array.isArray(d.pieces) || d.pieces.some((q: Placed) => !C_TRACK[q.article]))
    throw new Error('unknown file');
  clearHistory(); // undo stays within this design
  Object.assign(state, {
    table: d.table, pieces: d.pieces, nextId: d.nextId ?? Math.max(0, ...d.pieces.map((q: Placed) => q.id)) + 1, holes: Array.isArray(d.holes) ? d.holes : [],
    trains: Array.isArray(d.trains) && d.trains.length ? d.trains : state.trains,
    signals: Array.isArray(d.signals) ? d.signals : [], scenery: Array.isArray(d.scenery) ? d.scenery.filter((x: SceneryItem) => kindOf(x.kind)) : [], areas: Array.isArray(d.areas) ? d.areas : [], terrain: d.terrain ?? null, surface: d.surface ?? null,
    rules: { ...state.rules, ...(d.rules ?? {}) }, digital: { ...state.digital, ...(d.digital ?? {}) }, system: { ...state.system, ...(d.system ?? {}) },
  });
  if (withStock) Object.assign(state, { inventory: d.inventory ?? state.inventory, gear: d.gear ?? state.gear });
  sel.clear(); app.selConn = null; app.selSignal = null; app.selScenery = null; app.selArea = null; app.last = null; runningIds.clear(); app.net = null;
  app.note = ''; renderStock(); renderTableForm(); fit(); changed();
}
export const readDesigns = (): Design[] => { try { const v = JSON.parse(localStorage.getItem(DESIGNS) ?? localStorage.getItem(OLD_DESIGNS) ?? '[]'); return Array.isArray(v) ? v.filter((d) => d?.data).map((d) => ({ ...d, data: migrateLayout(d.data) })) : []; } catch { return []; } };
export function writeDesigns(list: Design[]): boolean {
  try { localStorage.setItem(DESIGNS, JSON.stringify(list)); return true; } catch { app.note = 'Saving failed: this browser\'s storage is full or switched off. Save the design as a file instead.'; return false; }
}
/**
 * Puts the layout that is about to be replaced under Designs, unless it is empty or already there,
 * so that opening a file, an example or a shared link never loses work. Returns the name it got.
 */
/** Layouts that need no keeping because they can be opened again as they are: the examples. */
export const pristine = new Set<string>();
export const layoutKey = (pieces: Placed[]) => pieces.map((p) => `${p.article}@${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.rot)}`).join(' ');
export function keepCurrent(why: string): string {
  let before: any = null;
  try { before = session.viewing ? JSON.parse(localStorage.getItem(STORE) ?? localStorage.getItem(OLD_STORE) ?? 'null') : designData(); } catch { /* nothing stored */ }
  if (!before?.pieces?.length || pristine.has(layoutKey(before.pieces))) return '';
  const list = readDesigns(), same = JSON.stringify(before.pieces);
  if (list.some((d) => JSON.stringify(d.data.pieces) === same)) return '';
  const taken = new Set(list.map((d) => d.name)), base = `${before.name || 'Untitled'} (before ${why})`;
  let name = base, n = 2;
  while (taken.has(name)) name = `${base} ${n++}`;
  list.unshift({ name, saved: new Date().toISOString(), data: JSON.parse(JSON.stringify({ ...before, app: 'modelspoor' })) });
  return writeDesigns(list) ? name : '';
}
/** Leaves the view of a shared layout, if one is shown, so what comes next is saved again. */
export function stopViewing() {
  if (!session.viewing) return;
  session.viewing = false;
  $<HTMLElement>('#shared-bar').hidden = true; delete document.body.dataset.shared;
  window.history.replaceState(null, '', location.href.split('#')[0]);
}
/** Opens a design from a file (also dropped on the window): the layout there is kept under Designs first. */
export async function openFile(file: File) {
  let d: any;
  try { d = JSON.parse(await file.text()); } catch { app.note = `“${file.name}” is not a model railway design.`; return render(); }
  if (d?.app === 'railplan-library') {
    const n = importLibrary(libraryFromFile(d)!);
    app.note = n ? `${n} sets and tables from “${file.name}” added: sets are under Add a track set (Inventory), tables under My tables (Table tab).` : `Everything in “${file.name}” was already there.`;
    renderStock(); return render();
  }
  if (d?.app !== 'modelspoor' || !Array.isArray(d.pieces)) { app.note = `“${file.name}” is not a model railway design.`; return render(); }
  const kept = keepCurrent('opening a file');
  try { stopViewing(); loadDesign(d, true); } catch { app.note = `“${file.name}” is not a model railway design.`; return render(); }
  setName(typeof d.name === 'string' && d.name ? d.name : file.name.replace(/\.json$/i, ''));
  // the sets and tables of your own that the file carries join those in this browser
  const lib = libraryFromFile(d), added = lib ? importLibrary(lib) : 0;
  app.note = `“${file.name}” opened.${kept ? ` Your previous layout is saved under Designs as “${kept}”.` : ''}${added ? ` ${added} of your sets and tables from it were added.` : ''}`;
  renderDesigns(); render();
}

const nameBox = $<HTMLInputElement>('#design-name');
export function setName(name: string) {
  state.name = name; nameBox.value = name;
  $('#sub').textContent = name || 'Untitled';
  $('#sheet-name').textContent = name || 'Untitled';
  $('#sheet-system').textContent = `${SYSTEMS[state.system.track]?.name ?? state.system.track} · ${state.system.scale}`;
  $('#sheet-control').textContent = state.system.control;
  save();
}
export const esc = (t: string) => t.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));
export function renderDesigns() {
  const list = readDesigns();
  $('#designs').innerHTML = list.map((d, i) => `<div class="design"><button data-open="${i}" title="Open">${esc(d.name)}<small>${new Date(d.saved).toLocaleDateString('en-GB')} · ${d.data.pieces.length} pieces</small></button><button data-del="${i}" title="Delete this saved design" aria-label="Delete ${esc(d.name)}">×</button></div>`).join('')
    || '<div class="hint" style="margin:4px 0">No saved designs yet.</div>';
}

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  $('#print-sheet').addEventListener('click', printSheet);
  nameBox.addEventListener('input', () => { state.name = nameBox.value; $('#sub').textContent = state.name.trim() || 'Untitled'; $('#sheet-name').textContent = state.name.trim() || 'Untitled'; save(); });
  $('#design-save').addEventListener('click', () => {
    const name = nameBox.value.trim();
    if (!name) { app.note = 'Give the project a name first.'; nameBox.focus(); return render(); }
    const list = readDesigns().filter((d) => d.name !== name);
    list.unshift({ name, saved: new Date().toISOString(), data: JSON.parse(JSON.stringify(designData())) });
    setName(name);
    if (writeDesigns(list)) app.note = `Design "${name}" saved.`;
    renderDesigns(); render();
  });
  $('#designs').addEventListener('click', (e) => {
    const el = (e.target as Element).closest('button');
    if (!el) return;
    const list = readDesigns();
    if (el.dataset.open) {
      const d = list[Number(el.dataset.open)];
      if (keepCurrent('opening a design')) renderDesigns();
      try { stopViewing(); loadDesign(d.data, false); setName(d.name); app.note = `Design "${d.name}" opened.`; } catch { app.note = 'This saved design is damaged.'; }
      render();
    } else if (el.dataset.del) {
      if (!el.classList.contains('delete-ok')) {
        // first click asks, second click deletes
        el.classList.add('delete-ok'); el.textContent = 'Delete?';
        setTimeout(() => { if (el.isConnected) { el.classList.remove('delete-ok'); el.textContent = '×'; } }, 3000);
        return;
      }
      const d = list[Number(el.dataset.del)];
      list.splice(Number(el.dataset.del), 1);
      writeDesigns(list); renderDesigns();
      app.note = `Saved design "${d.name}" deleted.`;
      render();
    }
  });
  $('#design-new').addEventListener('click', () => showStart(true));
  $('#start-open').addEventListener('click', () => showStart(false));
}
