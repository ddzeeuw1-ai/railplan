// Project tab: the stock of track pieces owned.
import { activeSystem } from '../c-track.ts';
import { addStock, readStockList, setsFor, type StockFound } from '../stock-import.ts';
import { putSet, setSize } from '../library.ts';
import { exportLibrary, library, onLibrary, pickLibraryFile, setLibrary } from './my-library.ts';
import { app } from './context.ts';
import { esc } from './designs.ts';
import { LOCOS, WAGONS } from '../trains.ts';
import { render } from './plan.ts';
import { $, gear, save, state } from './state.ts';

// Stock: number of pieces owned per article
export function renderStock() {
  const inv = state.inventory, mine = mySets();
  $('#stock').innerHTML = `<label class="check"><input type="checkbox" id="inv-on" ${inv.enabled ? 'checked' : ''}> Use inventory</label>
    <div class="hint" style="margin:6px 0 10px">When this is on, the parts list shows what you are short of, the parts on the Track tab show how many are left, and the "own pieces only" options use what you have.</div>
    <h3>Add what you own</h3>
    <div class="row"><select id="inv-set" aria-label="Add a track set" style="flex:1;min-width:0;width:auto"><option value="">Add a track set…</option>${mine.length ? `<optgroup label="My sets">${mine.map((t) => `<option value="my:${t.id}">${esc(t.name)} (${setSize(t)} pieces)</option>`).join('')}</optgroup><optgroup label="Sets from the shop">` : ''}${setsFor(state.system.track).map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}${mine.length ? '</optgroup>' : ''}</select></div>
    <textarea id="inv-paste" rows="4" placeholder="Or paste a list: one article number per line with how many, e.g.&#10;24188 x 12&#10;24130 12&#10;Märklin 3526" aria-label="List of article numbers"></textarea>
    <div class="row wrap"><button id="inv-read">Read list</button><button id="inv-clear">Clear track stock</button></div>
    <div id="inv-found"></div>
    <div class="hint" style="margin:0 0 6px">${Object.values(inv.stock).reduce((n, v) => n + v, 0)} track pieces owned.</div>
    <h3>My sets</h3>
    <div class="hint" style="margin:0 0 6px">Save what you own under a name; it then shows under “My sets” in the list above, in every project. Sets are kept in this browser and in every layout file you save; export them to keep a copy or move them to another computer.</div>
    <div class="row"><input id="myset-name" type="text" placeholder="Name, e.g. My Märklin track" aria-label="Name of the set" style="flex:1;min-width:0"><button id="myset-save">Save as my set</button></div>
    <div id="mysets">${mine.map((t) => `<div class="design"><button data-myset-use="${t.id}" title="Add to what you own">${esc(t.name)}<small>${setSize(t)} track pieces${t.gear ? ` · ${Object.values(t.gear).reduce((a, b) => a + b, 0)} locomotives and wagons` : ''}</small></button><button data-myset-del="${t.id}" title="Delete this set" aria-label="Delete ${esc(t.name)}">×</button></div>`).join('') || '<div class="hint" style="margin:4px 0">No sets of your own yet.</div>'}</div>
    <div class="row wrap"><button id="lib-export">Export sets and tables</button><button id="lib-import">Import…</button></div>` +
    `<h3>Track pieces</h3>` + Object.values(activeSystem().pieces).map((p) => `<label class="stock-row"><span><b>${p.article}</b>${p.name}</span><input type="number" min="0" step="1" data-stock="${p.article}" value="${inv.stock[p.article] ?? 0}"></label>`).join('') +
    `<h3>Rolling stock</h3><div class="hint" style="margin:0 0 6px">Locomotives and wagons you own. On the Drive tab, "Own rolling stock only" limits the trains to these.</div>` +
    [...LOCOS, ...WAGONS].sort((p, q) => Number(!!q.article) - Number(!!p.article)).map((m) => `<label class="stock-row"><span><b>${m.article ?? ('kind' in m ? 'Locomotive' : 'Wagon')}</b>${m.name}${m.note ? ` (${m.note})` : ''}</span><input type="number" min="0" step="1" data-gear="${m.id}" value="${gear()[m.id] ?? 0}"></label>`).join('');
}

/** Your own sets for this project's track system. */
const mySets = () => library().sets.filter((t) => t.system === state.system.track);
/** What one of your own sets adds, shown like a pasted list. */
function foundInSet(id: string): StockFound | null {
  const t = library().sets.find((x) => x.id === id);
  if (!t) return null;
  const n = setSize(t), g = Object.values(t.gear ?? {}).reduce((a, b) => a + b, 0);
  return { track: { ...t.pieces }, gear: { ...(t.gear ?? {}) }, lines: [{ text: t.name, read: `${t.name}: ${n} track pieces${g ? ` and ${g} locomotives and wagons` : ''}` }], unknown: [] };
}

// What a pasted list or chosen set adds, shown first; nothing changes until "Add these"
let pending: StockFound | null = null;
function showFound(f: StockFound) {
  const any = Object.keys(f.track).length + Object.keys(f.gear).length > 0;
  pending = any ? f : null;
  $('#inv-found').innerHTML = (any ? `<div class="found"><ul>${f.lines.map((l) => `<li>${esc(l.read)}</li>`).join('')}</ul><div class="row"><button id="inv-add" class="primary" style="width:auto">Add these</button><button id="inv-cancel">Cancel</button></div></div>` : '<div class="hint">No article numbers the app knows were found.</div>')
    + (f.unknown.length ? `<div class="hint">Not known (yet): ${f.unknown.map(esc).join(' · ')}. A locomotive or wagon that is not in the list can be added on the Drive tab as a custom model.</div>` : '');
}

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  $('#stock').addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.id === 'inv-on') state.inventory.enabled = el.checked;
    else if (el.dataset.stock) state.inventory.stock[el.dataset.stock] = Math.max(0, Math.floor(Number(el.value) || 0));
    else if (el.dataset.gear) state.gear = { ...gear(), [el.dataset.gear]: Math.max(0, Math.floor(Number(el.value) || 0)) };
    save(); render();
  });
  $('#stock').addEventListener('click', (e) => {
    const id = (e.target as Element).id;
    const btn = (e.target as Element).closest<HTMLElement>('[data-myset-use],[data-myset-del]');
    if (btn?.dataset.mysetUse) { const f = foundInSet(btn.dataset.mysetUse); if (f) showFound(f); return; }
    if (btn?.dataset.mysetDel) {
      if (!btn.classList.contains('delete-ok')) {
        // first click asks, second click deletes
        btn.classList.add('delete-ok'); btn.textContent = 'Delete?';
        setTimeout(() => { if (btn.isConnected) { btn.classList.remove('delete-ok'); btn.textContent = '×'; } }, 3000);
        return;
      }
      const t = library().sets.find((x) => x.id === btn.dataset.mysetDel);
      setLibrary({ ...library(), sets: library().sets.filter((x) => x !== t) });
      if (t) app.note = `Set “${t.name}” deleted.`;
      return render();
    }
    if (id === 'inv-clear') state.inventory.stock = {};
    else if (id === 'inv-read') { showFound(readStockList($<HTMLTextAreaElement>('#inv-paste').value)); return; }
    else if (id === 'myset-save') {
      const box = $<HTMLInputElement>('#myset-name'), name = box.value.trim();
      if (!name) { app.note = 'Give the set a name first.'; box.focus(); return render(); }
      if (!Object.values(state.inventory.stock).some((n) => n > 0) && !Object.values(gear()).some((n) => n > 0)) { app.note = 'You own nothing yet: fill in your track pieces first, then save them as a set.'; return render(); }
      const replaced = mySets().some((t) => t.name === name);
      if (setLibrary(putSet(library(), name, state.system.track, state.inventory.stock, gear()))) app.note = `${replaced ? 'Set updated' : 'Set saved'}: “${name}”. It is under “My sets” in the Add a track set list.`;
      return render();
    }
    else if (id === 'lib-export') { exportLibrary(); return render(); }
    else if (id === 'lib-import') { pickLibraryFile(() => { renderStock(); render(); }); return; }
    else if (id === 'inv-add' && pending) {
      const f = pending; pending = null;
      state.inventory = { enabled: true, stock: addStock(state.inventory.stock, f.track) };
      state.gear = addStock(gear(), f.gear);
      const nt = Object.values(f.track).reduce((a, b) => a + b, 0), ng = Object.values(f.gear).reduce((a, b) => a + b, 0);
      app.note = `Added ${nt} track pieces${ng ? ` and ${ng} locomotives and wagons` : ''} to what you own. Use inventory is on.`;
    } else if (id === 'inv-cancel') { pending = null; $('#inv-found').innerHTML = ''; return; }
    else return;
    save(); renderStock(); render();
  });
  $('#stock').addEventListener('change', (e) => {
    const el = e.target as HTMLSelectElement;
    if (el.id !== 'inv-set' || !el.value) return;
    const f = el.value.startsWith('my:') ? foundInSet(el.value.slice(3)) : readStockList(el.value);
    if (f) showFound(f);
    el.value = '';
  });
  onLibrary(renderStock);
}
