// Track tab: generated layout proposals.
import { generate, type Proposal } from '../generator.ts';
import { bbox } from '../table.ts';
import { app, changed, sel, snapshot } from './context.ts';
import { setPane } from './panels.ts';
import { drawLine } from './plan.ts';
import { $, state } from './state.ts';

// Generator
let proposals: Proposal[] = [];
const shortOf = (p: Proposal) => {
  const miss = [...p.counts].reduce((n, [a, c]) => n + Math.max(0, c - (state.inventory.stock[a] ?? 0)), 0);
  return miss ? ` · <b class="short">${miss} short</b>` : state.own.generate ? '' : ' · all owned';
};

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  $('#gen').addEventListener('click', () => {
    proposals = generate(state.table, state.own.generate ? state.inventory.stock : null, state.holes, { seed: (Date.now() & 0xfffff) + proposals.length });
    const b = bbox(state.table);
    setPane('proposals');
    $('#proposals').innerHTML = (proposals.map((p, i) =>
      `<button class="proposal" data-prop="${i}"><svg viewBox="${b.x - 30} ${-(b.y + b.h) - 30} ${b.w + 60} ${b.h + 60}" width="230" height="${(230 * (b.h + 60) / (b.w + 60)).toFixed(0)}"><polygon points="${state.table.map((q) => `${q.x},${-q.y}`).join(' ')}" fill="#fff" stroke="#1d2a35" stroke-width="8"/>${p.pieces.map((q) => drawLine(q, '#1d2a35', 22, 1)).join('')}</svg><span><b>${p.name}</b>${(p.length / 1000).toFixed(2)} m · ${p.pieces.length} track pieces${shortOf(p)}<br><i>${p.note}</i></span></button>`).join('')
      || `<div class="hint">No closed layout found that fits this table${state.own.generate ? ' with only your own track pieces. Untick "Own pieces only" to also use pieces you do not have' : ''}.</div>`);
  });
  $('#proposals').addEventListener('click', (e) => {
    const btn = (e.target as Element).closest('[data-prop]');
    if (!btn) return;
    snapshot();
    const p = proposals[Number(btn.getAttribute('data-prop'))];
    state.pieces = p.pieces.map((q, i) => ({ ...q, id: state.nextId + i }));
    state.nextId += p.pieces.length;
    app.selConn = null; app.last = null; sel.clear();
    // back to the parts, so you can carry on building; the proposals stay one click away
    setPane('parts');
    app.note = `"${p.name}" laid on the table. The other proposals are still under Proposals.`;
    changed();
  });
}
