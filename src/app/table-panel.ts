// Table tab: the table sides and holes with exact dimensions, and the own-pieces options.
import { putTable } from '../library.ts';
import { bbox, resizeEdge, snap, type Pt } from '../table.ts';
import { esc } from './designs.ts';
import { exportLibrary, library, onLibrary, pickLibraryFile, setLibrary } from './my-library.ts';
import { app, changed, snapshot } from './context.ts';
import { renderTrains } from './drive.ts';
import { fit, render } from './plan.ts';
import { $, save, state } from './state.ts';

// Table: sides and holes with exact dimensions
export function renderTableForm() {
  const t = state.table, b = bbox(t);
  $('#sides').innerHTML = t.map((a, i) => {
    const c = t[(i + 1) % t.length], horizontal = Math.abs(c.y - a.y) < Math.abs(c.x - a.x);
    return `<label class="side-measure"><span>Side ${i + 1} <i>${horizontal ? '↔' : '↕'}</i></span><input type="number" min="1" step="1" data-side="${i}" value="${Math.round(Math.hypot(c.x - a.x, c.y - a.y) * 10) / 10}"> mm</label>`;
  }).join('');
  $('#holes').innerHTML = state.holes.map((h) => {
    const inp = (key: string, label: string, v: number) => `<label>${label}<input type="number" step="1" data-hole-field="${h.id}" data-key="${key}" value="${Math.round(v)}"></label>`;
    return `<div class="hole-row"><b>${h.kind === 'rect' ? 'Square hole' : 'Round hole'}</b><button data-hole-remove="${h.id}" title="Remove hole">×</button>
      ${inp('x', 'from left', h.x - b.x)}${inp('y', 'from bottom', h.y - b.y)}${h.kind === 'rect' ? inp('w', 'width', h.w) + inp('h', 'depth', h.h) : inp('d', 'diameter', 2 * h.r)}</div>`;
  }).join('') || '<div class="hint">No holes yet.</div>';
}
// My tables: table setups saved under a name
const size = (t: Pt[]) => { const b = bbox(t); return `${Math.round(b.w)} × ${Math.round(b.h)} mm`; };
export function renderMyTables() {
  $('#mytables').innerHTML = library().tables.map((t) => `<div class="design"><button data-mytable-use="${t.id}" title="Use this table here">${esc(t.name)}<small>${size(t.table)}${t.holes.length ? ` · ${t.holes.length} ${t.holes.length === 1 ? 'hole' : 'holes'}` : ''}</small></button><button data-mytable-del="${t.id}" title="Delete this table" aria-label="Delete ${esc(t.name)}">×</button></div>`).join('')
    || '<div class="hint" style="margin:4px 0">No tables saved yet.</div>';
}
/** Puts a saved table (shape and holes) under the current layout. */
export function useTable(id: string): boolean {
  const t = library().tables.find((x) => x.id === id);
  if (!t) return false;
  state.table = t.table.map((p) => ({ ...p }));
  state.holes = JSON.parse(JSON.stringify(t.holes));
  const b = bbox(state.table);
  $<HTMLInputElement>('#table-w').value = String(Math.round(b.w)); $<HTMLInputElement>('#table-d').value = String(Math.round(b.h));
  return true;
}

function addHole(kind: 'rect' | 'circle') {
  snapshot(true);
  const b = bbox(state.table), id = Math.max(0, ...state.holes.map((h) => h.id)) + 1;
  const x = snap(b.x + b.w / 2, 10), y = snap(b.y + b.h / 2, 10);
  state.holes.push(kind === 'rect' ? { id, kind, x, y, w: 600, h: 600 } : { id, kind, x, y, r: 350 });
  renderTableForm(); changed();
}

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  $('#sides').addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement, v = Number(el.value);
    if (el.dataset.side === undefined || !(v > 0)) return renderTableForm();
    snapshot(true);
    state.table = resizeEdge(state.table, Number(el.dataset.side), v);
    renderTableForm(); changed();
  });
  $('#hole-square').addEventListener('click', () => addHole('rect'));
  $('#hole-round').addEventListener('click', () => addHole('circle'));
  $('#holes').addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement, h = state.holes.find((x) => x.id === Number(el.dataset.holeField)), v = Number(el.value);
    if (!h || !Number.isFinite(v)) return renderTableForm();
    snapshot(true);
    const b = bbox(state.table), key = el.dataset.key;
    if (key === 'x') h.x = b.x + v;
    else if (key === 'y') h.y = b.y + v;
    else if (key === 'w' && h.kind === 'rect') h.w = Math.max(50, v);
    else if (key === 'h' && h.kind === 'rect') h.h = Math.max(50, v);
    else if (key === 'd' && h.kind === 'circle') h.r = Math.max(25, v / 2);
    renderTableForm(); changed();
  });
  $('#holes').addEventListener('click', (e) => {
    const id = (e.target as HTMLElement).dataset.holeRemove;
    if (id === undefined) return;
    snapshot(true);
    state.holes = state.holes.filter((h) => h.id !== Number(id));
    renderTableForm(); changed();
  });
  renderTableForm();
  renderMyTables();
  onLibrary(renderMyTables);
  $('#mytable-save').addEventListener('click', () => {
    const box = $<HTMLInputElement>('#mytable-name'), name = box.value.trim();
    if (!name) { app.note = 'Give the table a name first.'; box.focus(); return render(); }
    const replaced = library().tables.some((t) => t.name === name);
    if (setLibrary(putTable(library(), name, state.table, state.holes))) app.note = `${replaced ? 'Table updated' : 'Table saved'}: “${name}”. Pick it under Table when you start a new project.`;
    render();
  });
  $('#mytable-export').addEventListener('click', () => { exportLibrary(); render(); });
  $('#mytable-import').addEventListener('click', () => pickLibraryFile(render));
  $('#mytables').addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-mytable-use],[data-mytable-del]');
    if (!btn) return;
    if (btn.dataset.mytableUse) {
      const t = library().tables.find((x) => x.id === btn.dataset.mytableUse);
      if (t) { snapshot(true); useTable(t.id); fit(); app.note = `Table “${t.name}” used. Undo brings the previous one back.`; renderTableForm(); changed(); }
      return;
    }
    if (!btn.classList.contains('delete-ok')) {
      // first click asks, second click deletes
      btn.classList.add('delete-ok'); btn.textContent = 'Delete?';
      setTimeout(() => { if (btn.isConnected) { btn.classList.remove('delete-ok'); btn.textContent = '×'; } }, 3000);
      return;
    }
    const t = library().tables.find((x) => x.id === btn.dataset.mytableDel);
    setLibrary({ ...library(), tables: library().tables.filter((x) => x !== t) });
    if (t) app.note = `Table “${t.name}” deleted.`;
    render();
  });
  for (const k of ['generate', 'build', 'trains'] as const) {
    const box = $<HTMLInputElement>(`#own-${k}`);
    box.checked = state.own[k];
    box.addEventListener('change', () => { state.own[k] = box.checked; save(); app.paletteKey = ''; render(); if (state.mode === 'drive') renderTrains(); });
  }
}
