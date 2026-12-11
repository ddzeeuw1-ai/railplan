// Parallel track and crossovers in the Track tab: buttons beside the selected track that lay a
// second track at the system's spacing, and a list of the ways the selected straight can be joined
// to the track beside it. Hovering a button or a row shows the result on the plan first.
import { C_TRACK } from '../c-track.ts';
import { connections, crossoverNeeds, type Connection } from '../crossover.ts';
import { chainOf } from '../elevation.ts';
import { analyse, type Placed, worldConnectors } from '../layout.ts';
import { lineThrough, parallelTrack, sideNames, trackSpacing, type ParallelResult, type RunLink } from '../parallel.ts';
import { renderPiece } from '../render.ts';
import { app, changed, one, sel, snapshot } from './context.ts';
import { drawGhost } from './ghost.ts';
import { xf } from './plan.ts';
import { $, state } from './state.ts';

/** The run the parallel track follows: the selected run, or the whole line through the one selected piece. */
function run(): { links: RunLink[]; closed: boolean } | null {
  if (sel.size > 1) { const c = chainOf(state.pieces, sel); return c ? { links: c, closed: false } : null; }
  const id = one();
  return id == null ? null : lineThrough(state.pieces, id);
}
let memo: { key: string; side: 1 | -1; out: ParallelResult } | null = null;
function parallelFor(side: 1 | -1): ParallelResult | null {
  const r = run();
  if (!r?.links.length) return null;
  const key = `${state.system.track}|${[...sel].join(',')}|${state.nextId}|${state.pieces.length}`;
  if (memo && memo.key === key && memo.side === side && memo.out) return memo.out;
  const out = parallelTrack(state.pieces, r.links, side, trackSpacing(state.system.track), state.system.track, state.nextId, r.closed);
  memo = { key, side, out };
  return out;
}

/** Buttons for a parallel track, named by the side as seen on the plan (above, on the left, inside …). */
export function parallelButtons(): string {
  const r = run();
  if (!r?.links.length) return '';
  const names = sideNames(state.pieces, r.links, r.closed);
  const d = trackSpacing(state.system.track);
  return `<div class="row wrap" style="margin-top:6px"><span class="mm" style="width:100%">Parallel track, ${d} mm apart${sel.size > 1 ? ' (along the selection)' : r.closed ? ' (all round)' : ' (along this line)'}:</span>` +
    `<button id="par-left" title="Lay a track beside this one, ${names.left}">${cap(names.left)}</button><button id="par-right" title="Lay a track beside this one, ${names.right}">${cap(names.right)}</button></div>`;
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Lays the parallel track on one side. */
export function layParallel(side: 1 | -1) {
  const out = parallelFor(side);
  app.ghost = null; drawGhost();
  if (!out) return;
  if (!out.pieces.length) { app.note = `No parallel track laid${out.problems.length ? `: ${out.problems.join('; ')}` : ''}.`; changed(); return; }
  snapshot();
  const fresh = out.pieces.map((p) => ({ ...p, id: state.nextId++ }));
  state.pieces = [...state.pieces, ...fresh];
  sel.clear();
  app.last = null; app.selConn = null; memo = null;
  app.ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
  const clash = fresh.filter((p) => app.ana.collisions.has(p.id) || app.ana.outside.has(p.id)).length;
  app.note = `Parallel track laid: ${fresh.length} piece${fresh.length > 1 ? 's' : ''}.` +
    (out.problems.length ? ` Not everywhere: ${[...new Set(out.problems)].join('; ')}.` : '') +
    (clash ? ` ${clash} of them hit other track or the table edge (shown red).` : '') +
    ' Select a straight on either track to add a crossover.';
  changed();
}

let connMemo: { key: string; out: Connection[] } | null = null;
function connectionsFor(target: Placed): Connection[] {
  const key = `${state.system.track}|${target.id}|${state.nextId}|${state.pieces.length}|${target.x},${target.y}`;
  if (connMemo?.key === key) return connMemo.out;
  const out = C_TRACK[target.article].category === 'straight' ? connections(state.pieces, target.id, state.system.track, state.nextId) : [];
  connMemo = { key, out };
  return out;
}
/** Rows for the ways the selected straight connects to the parallel track beside it. */
export function connectionRows(target: Placed): string {
  if (C_TRACK[target.article].category !== 'straight') return '';
  const list = connectionsFor(target);
  if (!list.length) {
    const need = crossoverNeeds(state.pieces, target.id, state.system.track);
    return need == null ? '' : `<h2>Connect to the track beside it</h2><div class="hint" style="margin:2px 0 6px">No crossover fits here: both tracks need a straight stretch of about ${Math.round(need)} mm side by side, made of pieces the switches can take the place of.</div>`;
  }
  return `<h2>Connect to the track beside it</h2><div class="hint" style="margin:2px 0 6px">Turnouts or a double slip in place of straights on both tracks; the straights around them are filled up again. Hover to see where.</div>` +
    list.map((c, i) => {
      const sw = c.pieces.filter((p) => C_TRACK[p.article].category === 'turnout');
      const cs = sw.flatMap(worldConnectors), m = 30;
      const x0 = Math.min(...cs.map((k) => k.x)) - m, x1 = Math.max(...cs.map((k) => k.x)) + m, y0 = Math.min(...cs.map((k) => -k.y)) - m, y1 = Math.max(...cs.map((k) => -k.y)) + m;
      const k = Math.min(0.2, 90 / (x1 - x0), 60 / (y1 - y0));
      const svg = `<svg viewBox="${x0} ${y0} ${x1 - x0} ${y1 - y0}" width="${((x1 - x0) * k).toFixed(0)}" height="${((y1 - y0) * k).toFixed(0)}">${sw.map((p) => `<g ${xf(p)}>${renderPiece(C_TRACK[p.article], { connectors: false })}</g>`).join('')}</svg>`;
      const extra = c.pieces.length - sw.length;
      return `<div class="piece" role="button" tabindex="0" data-xover="${i}" title="${c.note}">${svg}<span><b>${c.title}</b>${c.note}${extra ? `<em class="rest">+ ${extra} straight${extra > 1 ? 's' : ''} to fill</em>` : ''}</span></div>`;
    }).join('');
}
/** Puts the chosen connection in. */
export function applyConnection(i: number) {
  const target = state.pieces.find((p) => p.id === one());
  const c = target && connectionsFor(target)[i];
  app.ghost = null; drawGhost();
  if (!c) return;
  snapshot();
  const gone = new Set(c.remove);
  const fresh = c.pieces.map((p) => ({ ...p, id: state.nextId++ }));
  state.pieces = [...state.pieces.filter((p) => !gone.has(p.id)), ...fresh];
  sel.clear();
  for (const p of fresh) if (C_TRACK[p.article].category === 'turnout') sel.add(p.id);
  app.last = null; app.selConn = null; connMemo = null;
  const sw = fresh.filter((p) => C_TRACK[p.article].category === 'turnout').map((p) => p.article).join(' + ');
  app.note = `Connected with ${sw}, in place of ${gone.size} straight${gone.size > 1 ? 's' : ''}${fresh.length > sw.split(' + ').length ? ` (${fresh.length - sw.split(' + ').length} new straights fill up the rest)` : ''}.`;
  changed();
}

/** Preview on the plan while the pointer is over a button or a row. */
function preview(el: Element | null) {
  let pieces: Placed[] | null = null, remove: number[] = [];
  if (el?.id === 'par-left' || el?.id === 'par-right') pieces = parallelFor(el.id === 'par-left' ? 1 : -1)?.pieces ?? null;
  const ci = el?.getAttribute('data-xover');
  if (ci != null) {
    const target = state.pieces.find((p) => p.id === one());
    const c = target && connectionsFor(target)[Number(ci)];
    if (c) { pieces = c.pieces; remove = c.remove; }
  }
  if (!pieces) { if (app.ghost?.pieces.some((p) => p.id >= state.nextId)) { app.ghost = null; drawGhost(); } return; }
  const gone = new Set(remove);
  const a = analyse([...state.pieces.filter((p) => !gone.has(p.id)), ...pieces], state.table, state.holes, state.rules.clearance);
  app.ghost = { pieces, connected: true, clean: !pieces.some((p) => a.collisions.has(p.id) || a.outside.has(p.id)) };
  drawGhost();
}

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  const pal = $('#palette');
  pal.addEventListener('click', (e) => {
    const t = e.target as Element;
    const par = t.closest('#par-left,#par-right');
    if (par) { e.stopImmediatePropagation(); return layParallel(par.id === 'par-left' ? 1 : -1); }
    const c = t.closest('[data-xover]');
    if (c && !app.skipClick) { e.stopImmediatePropagation(); return applyConnection(Number(c.getAttribute('data-xover'))); }
  }, true);
  pal.addEventListener('keydown', (e) => {
    const el = e.target as Element;
    if ((e as KeyboardEvent).key === 'Enter' && el.matches('[data-xover]')) { e.stopImmediatePropagation(); applyConnection(Number(el.getAttribute('data-xover'))); }
  }, true);
  pal.addEventListener('pointerover', (e) => preview((e.target as Element).closest('#par-left,#par-right,[data-xover]')));
  pal.addEventListener('pointerleave', () => preview(null));
  pal.addEventListener('focusin', (e) => preview((e.target as Element).closest('#par-left,#par-right,[data-xover]')));
}
