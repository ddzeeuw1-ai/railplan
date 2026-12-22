// Editing commands for the track: adding, flipping, rotating, mirroring and replacing pieces, and dragging the ends of a run.
import { redoInHand, undoInHand } from './in-hand.ts';
import { activeSystem, C_TRACK, useSystem } from '../c-track.ts';
import { chainOf, type Link } from '../elevation.ts';
import { analyse, attach, exitOf, inheritLevel, fitPlacements, matedConnectors, mates, mirrorPieces, replacements, rotatePieces, type WorldConn, worldConnectors, worldSamples, zOf } from '../layout.ts';
import { bbox } from '../table.ts';
import { kindOf, platformsBeside } from '../scenery.ts';
import { app, capture, changed, future, history, one, sel, snapshot } from './context.ts';
import { fit, render } from './plan.ts';
import { $, save, state } from './state.ts';
import { renderTableForm } from './table-panel.ts';

// Editing the track
const findConn = (sel: { piece: number; conn: string }): WorldConn | undefined => {
  const p = state.pieces.find((x) => x.id === sel.piece);
  return p && worldConnectors(p).find((c) => c.conn === sel.conn);
};
function selectAfter(id: number, article: string, via: string) {
  const mine = app.ana.open.filter((c) => c.piece === id);
  const want = exitOf(article, via);
  const pick = mine.find((c) => c.conn === want) ?? mine[0] ?? app.ana.open[0];
  app.selConn = pick ? { piece: pick.piece, conn: pick.conn } : null;
}
/** A new curve continues in the direction of the curve it joins. */
/** What is left of each article when 'own pieces only' is on; otherwise null. */
export function remaining(): Record<string, number> | null {
  if (!state.own.build) return null;
  const out: Record<string, number> = {};
  for (const a of Object.keys(C_TRACK)) out[a] = Math.max(0, (state.inventory.stock[a] ?? 0) - (app.ana.counts.get(a) ?? 0));
  return out;
}
function defaultVia(article: string, at: { piece: number; conn: string } | null): string {
  if (C_TRACK[article].category !== 'curve') return 'a';
  const prev = at && state.pieces.find((p) => p.id === at.piece);
  if (prev && C_TRACK[prev.article].category === 'curve') return at!.conn === 'b' ? 'a' : 'b';
  return app.turnLeft ? 'a' : 'b';
}
export function addPiece(article: string) {
  app.note = '';
  let target: { x: number; y: number; heading: number } | undefined;
  if (!state.pieces.length) {
    const b = bbox(state.table);
    target = { x: b.x + b.w / 2 - 180, y: b.y + b.h / 2 - 360, heading: 0 };
  } else {
    if (!app.selConn || !app.ana.open.some((c) => c.piece === app.selConn!.piece && c.conn === app.selConn!.conn)) {
      const first = app.ana.open[0];
      app.selConn = first ? { piece: first.piece, conn: first.conn } : null;
    }
    target = app.selConn ? findConn(app.selConn) : undefined;
  }
  if (!target) { app.note = 'No open end: the track is closed.'; return render(); }
  snapshot();
  const id = state.nextId++, via = defaultVia(article, state.pieces.length ? app.selConn : null);
  state.pieces.push(attach(target, article, via, id));
  state.pieces = inheritLevel(state.pieces, new Set([id]));
  app.last = { id, target: { x: target.x, y: target.y, heading: target.heading }, via };
  sel.clear();
  app.ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
  selectAfter(id, article, via);
  changed();
}
function flipLast() {
  const i = app.last ? state.pieces.findIndex((p) => p.id === app.last!.id) : -1;
  if (!app.last || i < 0) return;
  const article = state.pieces[i].article;
  const ids = C_TRACK[article].connectors.map((c) => c.id);
  if (ids.length < 2) return;
  snapshot();
  app.last.via = ids[(ids.indexOf(app.last.via) + 1) % ids.length];
  const { z, bank, bridge } = state.pieces[i];
  state.pieces[i] = { ...attach(app.last.target, article, app.last.via, app.last.id), ...(z ? { z } : {}), ...(bank ? { bank } : {}), ...(bridge ? { bridge } : {}) };
  if (C_TRACK[article].category === 'curve') app.turnLeft = app.last.via === 'a';
  app.ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
  selectAfter(app.last.id, article, app.last.via);
  changed();
}
export function removeSelected() {
  app.note = '';
  if (app.selArea != null) { snapshot(); state.areas = state.areas.filter((x) => x.id !== app.selArea); app.selArea = null; save(); return render(); }
  if (app.selScenery != null) { snapshot(); state.scenery = state.scenery.filter((x) => x.id !== app.selScenery); app.selScenery = null; save(); return render(); }
  if (app.selSignal != null) { snapshot(); state.signals = state.signals.filter((sg) => sg.id !== app.selSignal); app.selSignal = null; save(); return render(); }
  const ids = sel.size ? new Set(sel) : new Set(app.last ? [app.last.id] : []);
  if (!state.pieces.some((p) => ids.has(p.id))) return;
  snapshot();
  state.pieces = state.pieces.filter((p) => !ids.has(p.id));
  sel.clear(); app.last = null; app.selConn = null;
  app.ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
  if (app.ana.open[0]) app.selConn = { piece: app.ana.open[0].piece, conn: app.ana.open[0].conn };
  changed();
}
/** Puts back a saved step, after keeping where we are now on the other stack (undo ↔ redo). */
function restore(from: string[], to: string[]) {
  app.note = '';
  const prev = from.pop();
  if (!prev) return;
  const old = JSON.parse(prev);
  to.push(capture(!!old.table));
  if (to.length > 200) to.shift();
  const tableMoved = old.table && JSON.stringify(old.table) !== JSON.stringify(state.table);
  Object.assign(state, old);
  sel.clear(); app.last = null; app.selConn = null; app.selSignal = null;
  // what is being shaped stays selected, if it is still there
  if (!state.scenery.some((x) => x.id === app.selScenery)) app.selScenery = null;
  if (!state.areas.some((x) => x.id === app.selArea)) app.selArea = null;
  $<HTMLElement>('#obj-sel').dataset.key = '';
  if (old.table) renderTableForm();
  if (tableMoved) fit();
  changed();
}
export const undo = () => { if (!undoInHand()) restore(history, future); };
export const redo = () => { if (!redoInHand()) restore(future, history); };
/** The selection, or the whole track if nothing is selected. */
const selection = () => (sel.size ? new Set(sel) : new Set(state.pieces.map((p) => p.id)));
export function rotateSel(deg: number) {
  const sc = state.scenery.find((x) => x.id === app.selScenery);
  if (sc) { snapshot(); sc.rot = (((sc.rot + deg) % 360) + 360) % 360; save(); return render(); }
  const ids = selection();
  if (!ids.size) return;
  snapshot();
  const cs = state.pieces.filter((p) => ids.has(p.id)).flatMap(worldConnectors);
  const xs = cs.map((c) => c.x), ys = cs.map((c) => c.y);
  state.pieces = rotatePieces(state.pieces, ids, deg, (Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2);
  app.last = null;
  changed();
}
export function mirrorSel() {
  const ids = selection();
  if (!ids.size) return;
  snapshot();
  state.pieces = mirrorPieces(state.pieces, ids);
  app.last = null;
  changed();
}
export function selectAll() { sel.clear(); for (const p of state.pieces) sel.add(p.id); app.selConn = null; render(); }

/** Replaces the one selected piece; choosing the same article again gives the next orientation. */
export function replacePiece(article: string) {
  const id = one();
  const piece = state.pieces.find((p) => p.id === id);
  if (id == null || !piece) return;
  let opts = replacements(piece, state.pieces, article), loose = false;
  if (!opts.length) { opts = fitPlacements(article, matedConnectors(piece, state.pieces).slice(0, 1), id); loose = true; }
  if (!opts.length) return;
  let idx = 0;
  if (app.lastReplace && app.lastReplace.id === id && app.lastReplace.article === article) idx = (app.lastReplace.idx + 1) % opts.length;
  else if (piece.article === article) idx = (opts.findIndex((o) => Math.hypot(o.x - piece.x, o.y - piece.y) < 0.5 && Math.abs(o.rot - piece.rot) < 0.5) + 1) % opts.length;
  snapshot();
  const lifted = piece.z ? { ...opts[idx], z: Object.fromEntries(C_TRACK[article].connectors.map((c) => [c.id, zOf(piece)])) } : opts[idx];
  state.pieces = state.pieces.map((p) => (p.id === id ? lifted : p));
  app.lastReplace = { id, article, idx };
  app.last = null; app.selConn = null;
  app.note = loose ? 'This piece has a different shape: the track no longer connects on the other side.' : '';
  app.ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
  const free = app.ana.open.find((c) => c.piece === id);
  if (free) app.selConn = { piece: free.piece, conn: free.conn };
  changed();
}
/** R: the selected piece in its next orientation, otherwise reverse the last added piece. */
export function flip() {
  const id = one();
  if (id == null) return flipLast();
  replacePiece(app.lastReplace?.id === id ? app.lastReplace.article : state.pieces.find((p) => p.id === id)!.article);
}
export function loadOval() {
  snapshot();
  state.pieces = []; app.selConn = null; app.last = null; app.ana = analyse([], state.table);
  useSystem(state.system.track);
  // an oval of the system's standard pieces: two straights, a half circle, two straights, a half circle
  const sys = activeSystem(), roles = sys.roles ?? { straight: '24188', curve: '24130' };
  const arc = C_TRACK[roles.curve].routes[0].segments[0], R = arc.kind === 'arc' ? arc.radius : 360, n = arc.kind === 'arc' ? Math.round(180 / arc.angle) : 6;
  const lego = sys.id === 'lego', marklin = sys.id === 'marklin-c' || sys.id === 'trix-c';
  const pair = lego ? [roles.straight, roles.straight, roles.straight] : marklin ? [roles.straight, roles.straight.replace(/188$/, '172')] : [roles.straight, roles.straight];
  const sl = pair.reduce((t, a) => t + C_TRACK[a].routes[0].length, 0);
  const seq = [...pair, ...Array(n).fill(roles.curve), ...pair, ...Array(n).fill(roles.curve)];
  for (const a of seq) {
    const b = bbox(state.table);
    const target = state.pieces.length ? findConn(app.selConn!)! : { x: b.x + b.w / 2 - sl / 2, y: b.y + b.h / 2 - R, heading: 0 };
    const id = state.nextId++;
    state.pieces.push(attach(target, a, 'a', id));
    app.selConn = { piece: id, conn: 'b' };
  }
  app.selConn = null;
  changed();
}

/** The selected run, directed from A to B. */
export function selChain(): Link[] | null {
  const chain = sel.size ? chainOf(state.pieces, sel) : null;
  if (!chain) return null;
  const n = chain.length - 1;
  const flip = app.aEnd && !(chain[0].id === app.aEnd.id && chain[0].entry === app.aEnd.conn) && chain[n].id === app.aEnd.id && chain[n].exit === app.aEnd.conn;
  return flip ? [...chain].reverse().map((c) => ({ ...c, entry: c.exit, exit: c.entry })) : chain;
}
/** Shortest run of joined pieces from `from` to `to`, or null if they are not connected. */
function pathBetween(from: number, to: number): number[] | null {
  const conns = new Map(state.pieces.map((p) => [p.id, worldConnectors(p)]));
  const prev = new Map<number, number>([[from, from]]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift()!;
    if (cur === to) break;
    for (const q of state.pieces) if (!prev.has(q.id) && conns.get(cur)!.some((a) => conns.get(q.id)!.some((b) => mates(a, b)))) { prev.set(q.id, cur); queue.push(q.id); }
  }
  if (!prev.has(to)) return null;
  const out = [to];
  while (out[0] !== from) out.unshift(prev.get(out[0])!);
  return out;
}
/** Drags A or B onto the track piece under the cursor; the other end stays put. */
export function dragEnd(which: 'A' | 'B', fixed: { id: number; conn: string }, w: { x: number; y: number }) {
  let best = -1, bd = Math.max(60, 30 / state.view.s);
  for (const q of state.pieces) for (const sm of worldSamples(q)) { const d = Math.hypot(sm.x - w.x, sm.y - w.y); if (d < bd) { bd = d; best = q.id; } }
  if (best < 0) return;
  const path = pathBetween(fixed.id, best);
  if (!path) return;
  const ids = new Set(path), chain = chainOf(state.pieces, ids);
  if (!chain) return;
  // orient the run so the fixed end keeps its letter
  const n = chain.length - 1;
  const startsAtFixed = n ? chain[0].id === fixed.id : chain[0].entry === fixed.conn;
  const fromFixed = startsAtFixed ? chain : [...chain].reverse().map((c) => ({ ...c, entry: c.exit, exit: c.entry }));
  // a run that leaves the fixed piece the other way frees that piece from its old end: that is allowed
  const a = which === 'B' ? fromFixed[0] : fromFixed[n];
  app.aEnd = which === 'B' ? { id: a.id, conn: fromFixed[0].entry } : { id: a.id, conn: fromFixed[n].exit };
  sel.clear(); for (const id of ids) sel.add(id);
  app.selConn = null;
  render();
}

/** Platforms beside the selected straight track, on the left or the right as seen from A to B; replaces platforms already there. */
export function platformsAlong(side: 'left' | 'right') {
  const chain = selChain();
  const run = chain ?? state.pieces.filter((p) => sel.has(p.id)).map((p) => ({ id: p.id, entry: C_TRACK[p.article].routes[0].from }));
  const spots = platformsBeside(state.pieces, run, side);
  if (!spots.length) { app.note = 'Platforms go beside straight track: select a run with straight pieces.'; return render(); }
  snapshot();
  // a platform already standing on one of these spots makes way for the new one
  const taken = (q: { x: number; y: number }) => spots.some((s) => Math.hypot(s.x - q.x, s.y - q.y) < 30);
  state.scenery = state.scenery.filter((q) => !(kindOf(q.kind)?.group === 'platform' && taken(q)));
  let id = Math.max(0, ...state.scenery.map((x) => x.id));
  for (const s of spots) state.scenery.push({ id: ++id, kind: 'platform', ...s });
  app.note = `${spots.length} platform module${spots.length > 1 ? 's' : ''} placed on the ${side}${chain ? ', seen from A to B' : ''}. Click one to move or delete it.`;
  save(); render();
}
