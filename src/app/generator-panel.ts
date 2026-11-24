// Track tab: generated layout proposals. You choose which track pieces may be used (only your own,
// your own plus what to buy, or no limit) and what matters most (stations, passing, sidings,
// double track, a long run); proposals are sorted by that and say what they offer.
import { generate, type Proposal, type Wish } from '../generator.ts';
import { lengthOf } from '../sim.ts';
import { composition } from '../trains.ts';
import { sceneryShape } from './landscape.ts';
import { bbox } from '../table.ts';
import { app, changed, sel, snapshot } from './context.ts';
import { setPane } from './panels.ts';
import { placeAllSignals } from './control.ts';
import { drawLine } from './plan.ts';
import { $, save, saveUi, state, ui } from './state.ts';
/** The longest train in the train list (mm), so passing loops and stations are made to hold it. */
const longestTrain = () => Math.max(0, ...state.trains.map((t) => lengthOf(composition(t))));

let proposals: Proposal[] = [];
type StockMode = 'own' | 'buy' | 'all';
const stockMode = (): StockMode => (ui.genStock as StockMode | undefined) ?? (state.own.generate ? 'own' : 'all');
const wishes = (): Wish[] => (ui.genWishes as Wish[] | undefined) ?? ['station', 'passing'];

const shortOf = (p: Proposal) => [...p.counts].reduce((n, [a, c]) => n + Math.max(0, c - (state.inventory.stock[a] ?? 0)), 0);
function badges(p: Proposal) {
  const f = p.features, out: string[] = [];
  if (!f) return '';
  out.push(f.trains > 1 ? `${f.trains} trains` : '1 train');
  if (f.stations) out.push(f.stations > 1 ? `${f.stations} stations` : 'station');
  if (f.passing && !f.doubleTrack) out.push(f.passing > 1 ? `${f.passing} passing places` : 'passing place');
  if (f.sidings) out.push(f.sidings > 1 ? `${f.sidings} sidings` : 'siding');
  if (f.doubleTrack) out.push('double track');
  if (f.viaduct) out.push('viaduct');
  else if (f.crossings) out.push(f.crossings > 1 ? `${f.crossings} crossings` : 'level crossing');
  return `<span class="badges">${out.map((b) => `<em>${b}</em>`).join('')}</span>`;
}
function listProposals() {
  const b = bbox(state.table), mode = stockMode();
  $('#proposals').innerHTML = (proposals.map((p, i) => {
    const miss = mode === 'all' ? 0 : shortOf(p);
    const buy = mode === 'buy' ? (miss ? ` · <b class="short">buy ${miss} pieces</b>` : ' · all owned') : mode === 'all' && state.inventory.enabled ? (shortOf(p) ? ` · <b class="short">${shortOf(p)} short</b>` : ' · all owned') : '';
    const sc = (p.scenery ?? []).map((q) => `<g transform="translate(${q.x} ${-q.y}) rotate(${-q.rot})">${sceneryShape(q.kind, 6, '', q.w)}</g>`).join('');
    return `<button class="proposal" data-prop="${i}"><svg viewBox="${b.x - 30} ${-(b.y + b.h) - 30} ${b.w + 60} ${b.h + 60}" width="230" height="${(230 * (b.h + 60) / (b.w + 60)).toFixed(0)}"><polygon points="${state.table.map((q) => `${q.x},${-q.y}`).join(' ')}" fill="#fff" stroke="#1d2a35" stroke-width="8"/>${sc}${p.pieces.map((q) => drawLine(q, '#1d2a35', 22, 1)).join('')}</svg><span><b>${p.name}</b>${badges(p)}${(p.length / 1000).toFixed(2)} m · ${p.pieces.length} track pieces${buy}<br><i>${p.note}</i></span></button>`;
  }).join('')
    || `<div class="hint">No closed layout found that fits this table${mode === 'own' ? ' with only your own track pieces. Choose "What I own, and what to buy" to also use pieces you do not have' : ''}.</div>`);
}
function syncControls() {
  $<HTMLSelectElement>('#gen-stock').value = stockMode();
  for (const el of document.querySelectorAll<HTMLElement>('[data-wish]')) el.classList.toggle('on', wishes().includes(el.dataset.wish as Wish));
}

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  syncControls();
  $('#gen-stock').addEventListener('change', (e) => {
    ui.genStock = (e.target as HTMLSelectElement).value; state.own.generate = ui.genStock === 'own';
    saveUi(); save();
  });
  $('#gen-wishes').addEventListener('click', (e) => {
    const w = (e.target as HTMLElement).closest<HTMLElement>('[data-wish]')?.dataset.wish as Wish | undefined;
    if (!w) return;
    const now = wishes();
    ui.genWishes = now.includes(w) ? now.filter((x) => x !== w) : [...now, w];
    saveUi(); syncControls();
    // re-sort what is there already
    if (proposals.length) {
      proposals = generate(state.table, stockMode() === 'own' ? state.inventory.stock : null, state.holes, { seed: lastSeed, wishes: wishes(), owned: state.inventory.stock, system: state.system.track, trainLength: longestTrain() });
      listProposals();
    }
  });
  let lastSeed = 1;
  $('#gen').addEventListener('click', () => {
    lastSeed = (Date.now() & 0xfffff) + proposals.length;
    const mode = stockMode();
    proposals = generate(state.table, mode === 'own' ? state.inventory.stock : null, state.holes, { seed: lastSeed, wishes: wishes(), owned: mode === 'all' ? undefined : state.inventory.stock, system: state.system.track, trainLength: longestTrain() });
    setPane('proposals');
    listProposals();
  });
  $('#proposals').addEventListener('click', (e) => {
    const btn = (e.target as Element).closest('[data-prop]');
    if (!btn) return;
    snapshot();
    const p = proposals[Number(btn.getAttribute('data-prop'))];
    state.pieces = p.pieces.map((q, i) => ({ ...q, id: state.nextId + i }));
    state.nextId += p.pieces.length;
    // platforms and buildings that belong to the layout replace those of an earlier proposal
    const before = state.scenery.filter((q) => !q.fromProposal);
    let sid = Math.max(0, ...before.map((q) => q.id));
    state.scenery = [...before, ...(p.scenery ?? []).map((q) => ({ ...q, id: ++sid, fromProposal: true }))];
    app.selConn = null; app.last = null; sel.clear();
    // and a full set of signals at logical places
    app.net = null;
    const signals = placeAllSignals(false);
    // back to the parts, so you can carry on building; the proposals stay one click away
    setPane('parts');
    app.note = `"${p.name}" laid on the table${p.scenery?.length ? ', with its platforms and buildings' : ''}${signals ? ` and ${signals} signals` : ''}. The other proposals are still under Proposals.`;
    changed();
  });
}
