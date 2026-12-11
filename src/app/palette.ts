// The parts palette in the Track tab (including replacements for the selected piece) and the object list in the Table tab.
import { KIND_NAMES, type SignalKind } from '../signalling.ts';
import { signalIcon } from './signals.ts';
import { activeSystem, C_TRACK, inSystem } from '../c-track.ts';
import { analyse, matedConnectors, pairReplacements, type Placed, replacements, worldConnectors, zOf } from '../layout.ts';
import { bounds, renderPiece } from '../render.ts';
import { type AreaKind, AREAS, SCENERY } from '../scenery.ts';
import { app, changed, one, sel, snapshot } from './context.ts';
import { addPiece, platformsAlong, remaining, replacePiece } from './editing.ts';
import { connectionRows, parallelButtons } from './parallel-panel.ts';
import { sceneryShape } from './landscape.ts';
import { render, xf } from './plan.ts';
import { $, save, state } from './state.ts';

const groups: [string, string][] = [['straight', 'Straight'], ['curve', 'Curves'], ['turnout', 'Turnouts'], ['crossing', 'Crossings'], ['buffer', 'Buffer stops']];
const thumbs = new Map<string, string>();
export function renderPalette() {
  const target = state.pieces.find((p) => p.id === one());
  // which pieces fit in the place of the selected piece?
  const hemmed = target ? matedConnectors(target, state.pieces).length >= 2 : false;
  const left = remaining();
  const fits = new Set(target && hemmed ? Object.keys(activeSystem().pieces).filter((a) => replacements(target, state.pieces, a).length > 0 && (!left || left[a] > 0 || a === target.article)) : []);
  const row = (article: string) => {
    const p = C_TRACK[article], fav = state.favorites.includes(article);
    if (!thumbs.has(article)) {
      const b = bounds(p), k = 0.2;
      thumbs.set(article, `<svg viewBox="${b.x} ${b.y} ${b.w} ${b.h}" width="${(b.w * k).toFixed(0)}" height="${(b.h * k).toFixed(0)}">${renderPiece(p, { connectors: false })}</svg>`);
    }
    const inv = state.inventory, rest = (inv.stock[article] ?? 0) - (app.ana.counts.get(article) ?? 0);
    const badge = inv.enabled ? `<em class="rest${rest <= 0 ? ' op' : ''}">${rest > 0 ? `${rest} left` : rest < 0 ? `${-rest} short` : inv.stock[article] > 0 ? 'all used' : 'not owned'}</em>` : '';
    const dim = (hemmed && !fits.has(article)) || (state.own.build && inv.enabled && !hemmed && rest <= 0 && !(inv.stock[article] > 0)) ? ' dim' : '';
    return `<div class="piece${dim}" role="button" tabindex="0" data-add="${article}" title="${p.name}">${thumbs.get(article)}<span><b>${article}</b>${p.name}${badge}</span><button class="star${fav ? ' on' : ''}" data-fav="${article}" title="${fav ? 'Remove from favourites' : 'Add to favourites'}" aria-pressed="${fav}">${fav ? '★' : '☆'}</button></div>`;
  };
  let top = '';
  if (target) {
    const others = [...fits].filter((a) => a !== target.article);
    top = `<div class="choice"><b>${target.article}</b> selected. Click a piece to replace it${hemmed ? '' : '; any piece fits an open end'}.${platformButtons()}${parallelButtons()}</div>`;
    top += connectionRows(target);
    if (hemmed) top += `<h2>Fits this spot</h2>${others.map(row).join('') || '<div class="hint">No other piece has exactly this shape.</div>'}`;
    const pairs = pairsFor(target);
    if (pairs.length) top += `<h2>Two pieces instead</h2>` + pairs.map((pr, i) => pairRow(pr, i)).join('');
  } else if (sel.size > 1) top = `<div class="choice"><b>${sel.size} pieces</b> selected. Drag to move, or use the tool wheel.${platformButtons()}${parallelButtons()}</div>`;
  const favs = state.favorites.filter((a) => C_TRACK[a] && inSystem(a));
  $('#palette').innerHTML = top + (favs.length ? `<h2>Favourites</h2>${favs.map(row).join('')}` : '') +
    groups.map(([cat, title]) => { const list = Object.values(activeSystem().pieces).filter((p) => p.category === cat); return list.length ? `<h2>${title}</h2>` + list.map((p) => row(p.article)).join('') : ''; }).join('') +
    platformRows() +
    `<h2>Signals</h2><div class="row"><button id="signals-auto" title="Replaces the signals with a full set at logical places">Place signals automatically</button></div>` +
    SIGNAL_KINDS.map((k) => `<div class="piece" data-obj="signal:${k}" title="Drag onto a joint in the track"><svg viewBox="-14 -22 28 44" width="22" height="36">${signalIcon(k)}</svg><span><b>${KIND_NAMES[k]}</b>${SIGNAL_HINTS[k]}</span></div>`).join('');
  if (target) $('#right-body').scrollTop = 0;
}
/** Buttons that put platforms along the selected run (only when it has straight pieces). */
function platformButtons(): string {
  if (!state.pieces.some((p) => sel.has(p.id) && C_TRACK[p.article].category === 'straight')) return '';
  return `<div class="row" style="margin-top:6px"><button id="plat-left" title="A platform module beside every straight piece of the selection, on the left seen from A to B">Platforms on the left</button><button id="plat-right" title="A platform module beside every straight piece of the selection, on the right seen from A to B">On the right</button></div>`;
}
/** Platforms belong to the track: put them along the selected run, or drag a module beside a straight piece. */
function platformRows(): string {
  return `<h2>Platforms</h2><div class="hint" style="margin:2px 0 6px">Select a run of track and use <b>Platforms on the left / on the right</b> at the top of this list, or drag a module beside a straight piece.</div>` +
    SCENERY.filter((k) => k.group === 'platform').map((k) => `<div class="piece" data-obj="${k.id}" title="Drag beside a straight track"><svg viewBox="${-k.w / 2 - 4} ${-k.d / 2 - 4} ${k.w + 8} ${k.d + 8}" width="${Math.max(14, k.w * 0.2).toFixed(0)}" height="${Math.max(14, k.d * 0.2).toFixed(0)}">${sceneryShape(k.id, 2)}</svg><span><b>${k.name}</b>snaps beside straight track</span></div>`).join('');
}
const SIGNAL_KINDS: SignalKind[] = ['block', 'entry', 'exit', 'distant', 'shunt'];
const SIGNAL_HINTS: Record<SignalKind, string> = {
  block: 'Open line, between blocks<em class="rest">stop / clear</em>',
  entry: 'Before the points into a station<em class="rest">stop / clear / slow</em>',
  exit: 'End of a station track<em class="rest">stop / clear / slow</em>',
  distant: 'Ahead of a main signal<em class="rest">never stops a train</em>',
  shunt: 'Dwarf, at the end of a siding<em class="rest">stop / shunting</em>',
};
/** Pairs of pieces that can take the place of the selected one (cached: the search takes a moment). */
let pairMemo: { pieces: Placed[]; id: number; own: boolean; out: [Placed, Placed][] } | null = null;
function pairsFor(target: Placed): [Placed, Placed][] {
  const own = state.own.build && state.inventory.enabled;
  if (pairMemo && pairMemo.pieces === state.pieces && pairMemo.id === target.id && pairMemo.own === own) return pairMemo.out;
  const left = remaining();
  // with "own pieces only", both pieces must be in stock (the replaced piece comes back into stock)
  const have = (a: string, n = 1) => !left || (left[a] ?? 0) + (a === target.article ? 1 : 0) >= n;
  const arts = Object.keys(activeSystem().pieces).filter((a) => have(a));
  const all = pairReplacements(target, state.pieces, arts, state.nextId).filter(([p, q]) => have(p.article, p.article === q.article ? 2 : 1));
  // turnouts and crossings first: those are the interesting swaps
  const rank = (pr: [Placed, Placed]) => (pr.some((p) => ['turnout', 'crossing'].includes(C_TRACK[p.article].category)) ? 0 : 1);
  const out = all.sort((a, b) => rank(a) - rank(b)).slice(0, 24);
  pairMemo = { pieces: state.pieces, id: target.id, own, out };
  return out;
}
function pairRow(pr: [Placed, Placed], i: number): string {
  const cs = pr.flatMap(worldConnectors), m = 30;
  const x0 = Math.min(...cs.map((c) => c.x)) - m, x1 = Math.max(...cs.map((c) => c.x)) + m, y0 = Math.min(...cs.map((c) => -c.y)) - m, y1 = Math.max(...cs.map((c) => -c.y)) + m;
  const k = Math.min(0.2, 90 / (x1 - x0));
  const svg = `<svg viewBox="${x0} ${y0} ${x1 - x0} ${y1 - y0}" width="${((x1 - x0) * k).toFixed(0)}" height="${((y1 - y0) * k).toFixed(0)}">${pr.map((p, j) => `<g ${xf(p)} opacity="${j ? 0.75 : 1}">${renderPiece(C_TRACK[p.article], { connectors: false })}</g>`).join('')}</svg>`;
  return `<div class="piece" role="button" tabindex="0" data-pair="${i}" title="Replace by ${pr[0].article} and ${pr[1].article}">${svg}<span><b>${pr[0].article} + ${pr[1].article}</b>${C_TRACK[pr[0].article].name} + ${C_TRACK[pr[1].article].name}</span></div>`;
}
/** Puts two pieces in the place of the selected one; any extra end (a turnout's branch) stays open. */
function replaceByPair(i: number) {
  const target = state.pieces.find((p) => p.id === one());
  const pr = target && pairsFor(target)[i];
  if (!target || !pr) return;
  snapshot();
  const z = target.z ? zOf(target) : 0;
  const lift = (p: Placed): Placed => (z ? { ...p, z: Object.fromEntries(C_TRACK[p.article].connectors.map((c) => [c.id, z])) } : p);
  const [a, b] = pr, second = { ...lift(b), id: state.nextId++ };
  state.pieces = state.pieces.map((p) => (p.id === target.id ? lift(a) : p)).concat(second);
  sel.clear(); sel.add(second.id); app.last = null; app.lastReplace = null;
  app.ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
  const free = app.ana.open.find((c) => c.piece === a.id || c.piece === second.id);
  app.selConn = free ? { piece: free.piece, conn: free.conn } : null;
  app.note = `Replaced by ${a.article} and ${b.article}.` + (free ? ' The open end is selected: add track there.' : '');
  changed();
}
/** Objects for the Table tab: landscape areas and lines, trees and buildings (platforms are in the Track tab). */
export function renderAssets() {
  $('#assets').innerHTML = `<h2>Landscape</h2>` + (Object.keys(AREAS) as AreaKind[]).map((a) => `<div class="piece" role="button" tabindex="0" data-area-tool="${a}" title="Click, then draw on the table"><svg viewBox="0 0 30 20" width="30" height="20">${AREAS[a].line ? `<path d="M2 16C10 16 12 4 28 4" fill="none" stroke="${AREAS[a].colour}" stroke-width="6" stroke-linecap="round"/>` : `<path d="M3 5L20 2L28 12L16 18L4 15Z" fill="${AREAS[a].colour}" fill-opacity=".6" stroke="#1d2a35"/>`}</svg><span><b>${AREAS[a].name}</b>${AREAS[a].hint}</span></div>`).join('') +
    (['tree', 'building'] as const).map((grp) => `<h2>${{ tree: 'Trees', building: 'Buildings' }[grp]}</h2>` + SCENERY.filter((k) => k.group === grp).map((k) => `<div class="piece" data-obj="${k.id}" title="Drag onto the table"><svg viewBox="${-k.w / 2 - 4} ${-k.d / 2 - 4} ${k.w + 8} ${k.d + 8}" width="${Math.max(14, k.w * 0.2).toFixed(0)}" height="${Math.max(14, k.d * 0.2).toFixed(0)}">${sceneryShape(k.id, 2)}</svg><span><b>${k.name}</b>${k.shape === 'round' ? `⌀ ${k.w} mm` : `${k.w} × ${k.d} mm`}</span></div>`).join('')).join('') +
    `<div class="hint" style="margin-top:8px">Platforms are in the Track tab, with the track they stand beside.</div>`;
}

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  renderPalette();
  $('#palette').addEventListener('click', (e) => {
    const star = (e.target as Element).closest('[data-fav]');
    if (star) {
      const a = star.getAttribute('data-fav')!;
      state.favorites = state.favorites.includes(a) ? state.favorites.filter((x) => x !== a) : [...state.favorites, a];
      save(); app.paletteKey = ''; render();
      return;
    }
    const side = (e.target as Element).closest('#plat-left,#plat-right');
    if (side) return platformsAlong(side.id === 'plat-left' ? 'left' : 'right');
    const pair = (e.target as Element).closest('[data-pair]');
    if (pair && !app.skipClick) return replaceByPair(Number(pair.getAttribute('data-pair')));
    const btn = (e.target as Element).closest('[data-add]');
    if (!btn || app.skipClick) return;
    if (one() != null) replacePiece(btn.getAttribute('data-add')!); else addPiece(btn.getAttribute('data-add')!);
  });
  $('#palette').addEventListener('keydown', (e) => {
    const el = e.target as Element;
    if ((e as KeyboardEvent).key === 'Enter' && el.matches('[data-pair]')) return replaceByPair(Number(el.getAttribute('data-pair')));
    if ((e as KeyboardEvent).key === 'Enter' && el.matches('[data-add]')) { if (one() != null) replacePiece(el.getAttribute('data-add')!); else addPiece(el.getAttribute('data-add')!); }
  });
}
