// Table tab: the table sides and holes with exact dimensions, and the own-pieces options.
import { bbox, resizeEdge, snap } from '../table.ts';
import { app, changed } from './context.ts';
import { renderTrains } from './drive.ts';
import { render } from './plan.ts';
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
function addHole(kind: 'rect' | 'circle') {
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
    state.table = resizeEdge(state.table, Number(el.dataset.side), v);
    renderTableForm(); changed();
  });
  $('#hole-square').addEventListener('click', () => addHole('rect'));
  $('#hole-round').addEventListener('click', () => addHole('circle'));
  $('#holes').addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement, h = state.holes.find((x) => x.id === Number(el.dataset.holeField)), v = Number(el.value);
    if (!h || !Number.isFinite(v)) return renderTableForm();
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
    state.holes = state.holes.filter((h) => h.id !== Number(id));
    renderTableForm(); changed();
  });
  renderTableForm();
  for (const k of ['generate', 'build', 'trains'] as const) {
    const box = $<HTMLInputElement>(`#own-${k}`);
    box.checked = state.own[k];
    box.addEventListener('change', () => { state.own[k] = box.checked; save(); app.paletteKey = ''; render(); if (state.mode === 'drive') renderTrains(); });
  }
}
