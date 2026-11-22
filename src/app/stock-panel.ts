// Project tab: the stock of track pieces owned.
import { activeSystem, C_TRACK, OWNED_EXTRAS, OWNED_STOCK } from '../c-track.ts';
import { LOCOS, WAGONS } from '../trains.ts';
import { render } from './plan.ts';
import { $, gear, save, state } from './state.ts';

// Stock: number of pieces owned per article
export function renderStock() {
  const inv = state.inventory;
  $('#stock').innerHTML = `<label class="check"><input type="checkbox" id="inv-on" ${inv.enabled ? 'checked' : ''}> Use inventory</label>
    <div class="hint" style="margin:6px 0 10px">When this is on, the parts list shows what you are short of, the parts on the Track tab show how many are left, and the "own pieces only" options use what you have. Accessories: ${OWNED_EXTRAS.join(', ')}.</div>
    <div class="row wrap"><button id="inv-ours">Fill in our stock</button><button id="inv-c1">Fill in C1 starter set</button><button id="inv-clear">Clear</button></div>
    <div class="hint" style="margin:0 0 6px">${Object.values(inv.stock).reduce((n, v) => n + v, 0)} track pieces owned.</div>` +
    `<h3>Track pieces</h3>` + Object.values(activeSystem().pieces).map((p) => `<label class="stock-row"><span><b>${p.article}</b>${p.name}</span><input type="number" min="0" step="1" data-stock="${p.article}" value="${inv.stock[p.article] ?? 0}"></label>`).join('') +
    `<h3>Rolling stock</h3><div class="hint" style="margin:0 0 6px">Locomotives and wagons you own. On the Drive tab, "Own rolling stock only" limits the trains to these.</div>` +
    [...LOCOS, ...WAGONS].sort((p, q) => Number(!!q.article) - Number(!!p.article)).map((m) => `<label class="stock-row"><span><b>${m.article ?? ('kind' in m ? 'Locomotive' : 'Wagon')}</b>${m.name}${m.note ? ` (${m.note})` : ''}</span><input type="number" min="0" step="1" data-gear="${m.id}" value="${gear()[m.id] ?? 0}"></label>`).join('');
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
    if (id === 'inv-ours') state.inventory.stock = { ...OWNED_STOCK };
    else if (id === 'inv-c1') Object.assign(state.inventory.stock, { '24130': 12, '24188': 2, '24172': 2 });
    else if (id === 'inv-clear') state.inventory.stock = {};
    else return;
    save(); renderStock(); render();
  });
}
