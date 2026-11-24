// Project tab: the stock of track pieces owned.
import { activeSystem } from '../c-track.ts';
import { addStock, readStockList, setsFor, type StockFound } from '../stock-import.ts';
import { app } from './context.ts';
import { esc } from './designs.ts';
import { LOCOS, WAGONS } from '../trains.ts';
import { render } from './plan.ts';
import { $, gear, save, state } from './state.ts';

// Stock: number of pieces owned per article
export function renderStock() {
  const inv = state.inventory;
  $('#stock').innerHTML = `<label class="check"><input type="checkbox" id="inv-on" ${inv.enabled ? 'checked' : ''}> Use inventory</label>
    <div class="hint" style="margin:6px 0 10px">When this is on, the parts list shows what you are short of, the parts on the Track tab show how many are left, and the "own pieces only" options use what you have.</div>
    <h3>Add what you own</h3>
    <div class="row"><select id="inv-set" aria-label="Add a track set" style="flex:1;min-width:0;width:auto"><option value="">Add a track set…</option>${setsFor(state.system.track).map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></div>
    <textarea id="inv-paste" rows="4" placeholder="Or paste a list: one article number per line with how many, e.g.&#10;24188 x 12&#10;24130 12&#10;Märklin 3526" aria-label="List of article numbers"></textarea>
    <div class="row wrap"><button id="inv-read">Read list</button><button id="inv-clear">Clear track stock</button></div>
    <div id="inv-found"></div>
    <div class="hint" style="margin:0 0 6px">${Object.values(inv.stock).reduce((n, v) => n + v, 0)} track pieces owned.</div>` +
    `<h3>Track pieces</h3>` + Object.values(activeSystem().pieces).map((p) => `<label class="stock-row"><span><b>${p.article}</b>${p.name}</span><input type="number" min="0" step="1" data-stock="${p.article}" value="${inv.stock[p.article] ?? 0}"></label>`).join('') +
    `<h3>Rolling stock</h3><div class="hint" style="margin:0 0 6px">Locomotives and wagons you own. On the Drive tab, "Own rolling stock only" limits the trains to these.</div>` +
    [...LOCOS, ...WAGONS].sort((p, q) => Number(!!q.article) - Number(!!p.article)).map((m) => `<label class="stock-row"><span><b>${m.article ?? ('kind' in m ? 'Locomotive' : 'Wagon')}</b>${m.name}${m.note ? ` (${m.note})` : ''}</span><input type="number" min="0" step="1" data-gear="${m.id}" value="${gear()[m.id] ?? 0}"></label>`).join('');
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
    if (id === 'inv-clear') state.inventory.stock = {};
    else if (id === 'inv-read') { showFound(readStockList($<HTMLTextAreaElement>('#inv-paste').value)); return; }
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
    showFound(readStockList(el.value));
    el.value = '';
  });
}
