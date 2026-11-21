// Signals, and dragging objects and areas from the Table tab onto the plan.
import { worldConnectors } from '../layout.ts';
import { type AreaKind, AREAS, defaultArea, outlineOf, snapPlatform } from '../scenery.ts';
import { type Train } from '../sim.ts';
import { app, sel, snapshot } from './context.ts';
import { drawGhost } from './ghost.ts';
import { pathOf, sceneryShape, setBrush } from './landscape.ts';
import { render, toWorld } from './plan.ts';
import { $, save, state, svg } from './state.ts';

// Signals
/** Where a signal stands: to the right of the track, seen in the direction it applies to. */
export function signalPose(sg: { piece: number; conn: string }) {
  const p = state.pieces.find((q) => q.id === sg.piece);
  const c = p && worldConnectors(p).find((x) => x.conn === sg.conn);
  if (!p || !c) return null;
  const h = ((c.heading - 90) * Math.PI) / 180;
  return { x: c.x + 38 * Math.cos(h), y: c.y + 38 * Math.sin(h), heading: c.heading, cx: c.x, cy: c.y, z: p.z?.[sg.conn] ?? 0 };
}
export function signalSvg(sg: { id?: number; piece: number; conn: string; red: boolean }, u: number, chosen = false, ghostly = false): string {
  const f = (n: number) => n.toFixed(1);
  const q = signalPose(sg);
  if (!q) return '';
  const k = Math.max(1, 0.8 * u), col = sg.red ? '#e0342c' : '#2fb35a';
  const h = (q.heading * Math.PI) / 180, nx = -Math.sin(h) * 20, ny = Math.cos(h) * 20;
  // a cross line on the joint shows where the train stops
  const bar = `<line x1="${f(q.cx + nx)}" y1="${f(-(q.cy + ny))}" x2="${f(q.cx - nx)}" y2="${f(-(q.cy - ny))}" stroke="${col}" stroke-width="${f(3 * k)}" stroke-linecap="round" pointer-events="none"/>`;
  const body = `<g transform="translate(${f(q.x)} ${f(-q.y)}) rotate(${f(-q.heading)}) scale(${f(k)})"><rect x="-13" y="-8" width="26" height="16" rx="5" fill="#22272b"${chosen ? ' stroke="#c2553a" stroke-width="3"' : ''}/><circle cx="${sg.red ? -5 : 5}" r="5" fill="${col}"/><circle cx="${sg.red ? 5 : -5}" r="3" fill="#4a5258"/></g>`;
  return `<g ${sg.id != null ? `data-signal="${sg.id}" style="cursor:pointer"` : 'pointer-events="none"'}${ghostly ? ' opacity=".7"' : ''}>${bar}${body}</g>`;
}
/** The joint nearest the cursor; the side of the track decides which direction the signal applies to. */
function signalSpot(w: { x: number; y: number }): { piece: number; conn: string } | null {
  let best: { piece: number; conn: string } | null = null, score = Math.max(110, 60 / state.view.s);
  for (const p of state.pieces) for (const c of worldConnectors(p)) {
    const d = Math.hypot(c.x - w.x, c.y - w.y);
    const h = ((c.heading - 90) * Math.PI) / 180, right = (w.x - c.x) * Math.cos(h) + (w.y - c.y) * Math.sin(h) > 0;
    const sc = d + (right ? 0 : 60);
    if (sc < score) { score = sc; best = { piece: p.id, conn: c.conn }; }
  }
  return best;
}
/** Is the train's head just in front of a red signal? */
export function redAhead(train: Train): boolean {
  if (!app.net || !state.signals.length) return false;
  const r = app.net.routes[train.head.route], exit = train.head.forward ? r.to : r.from;
  const room = train.head.forward ? r.length - train.head.s : train.head.s;
  return room < 45 && state.signals.some((sg) => sg.red && sg.piece === r.piece && sg.conn === exit);
}
let carrySignal: { x: number; y: number; active: boolean; kind: string; at: { x: number; y: number; rot?: number; w?: number } | null; spot: { piece: number; conn: string } | null } | null = null;

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  $('#right-body').addEventListener('pointerdown', (ev) => {
    const e = ev as PointerEvent;
    const row = (e.target as Element).closest('[data-obj],[data-area-tool]');
    if (row) carrySignal = { x: e.clientX, y: e.clientY, active: false, kind: row.getAttribute('data-obj') ?? `area:${row.getAttribute('data-area-tool')}`, at: null, spot: null };
  });
  window.addEventListener('pointermove', (e) => {
    if (!carrySignal) return;
    if (e.buttons === 0) { carrySignal = null; document.body.classList.remove('dragging'); return drawGhost(); }
    if (!carrySignal.active && Math.hypot(e.clientX - carrySignal.x, e.clientY - carrySignal.y) < 6) return;
    carrySignal.active = true;
    document.body.classList.add('dragging');
    const r = svg.getBoundingClientRect(), over = document.elementFromPoint(e.clientX, e.clientY);
    const w = over && svg.contains(over) ? toWorld(e.clientX - r.left, e.clientY - r.top) : null;
    const g = document.getElementById('ghost');
    if (carrySignal.kind.startsWith('area:')) {
      const kind = carrySignal.kind.slice(5) as AreaKind, def = AREAS[kind];
      carrySignal.at = w ? { x: Math.round(w.x), y: Math.round(w.y) } : null;
      const shape = carrySignal.at ? outlineOf({ id: 0, kind, pts: defaultArea(kind, carrySignal.at), round: true }) : [];
      if (g) g.innerHTML = carrySignal.at ? (def.line ? `<path d="${pathOf(shape, false)}" fill="none" stroke="${def.colour}" stroke-width="${def.width}" stroke-linecap="round" opacity=".7"/>` : `<path d="${pathOf(shape, true)}" fill="${def.colour}" fill-opacity=".45" stroke="#1d2a35" stroke-width="${(1 / state.view.s).toFixed(1)}"/>`) : '';
      return;
    }
    if (carrySignal.kind !== 'signal') {
      const sn = w ? snapPlatform(carrySignal.kind, w, state.pieces) : null;
      carrySignal.at = sn ?? (w ? { x: Math.round(w.x), y: Math.round(w.y) } : null);
      if (g) g.innerHTML = carrySignal.at ? `<g transform="translate(${carrySignal.at.x} ${-carrySignal.at.y}) rotate(${-(sn?.rot ?? 0)})" opacity=".7">${sceneryShape(carrySignal.kind, 1 / state.view.s, '', sn?.w)}</g>` : '';
      return;
    }
    carrySignal.spot = w ? signalSpot(w) : null;
    if (g) g.innerHTML = carrySignal.spot ? signalSvg({ ...carrySignal.spot, red: true }, 1 / state.view.s, false, true) : '';
  });
  window.addEventListener('pointerup', () => {
    const c = carrySignal;
    if (!c) return;
    carrySignal = null;
    document.body.classList.remove('dragging');
    if (c.kind.startsWith('area:')) {
      if (!c.active) return; // a plain click: the list's click handler starts drawing point by point
      app.skipAreaClick = true; setTimeout(() => (app.skipAreaClick = false));
      const g = document.getElementById('ghost'); if (g) g.innerHTML = '';
      if (c.at) {
        snapshot();
        const kind = c.kind.slice(5) as AreaKind, id = Math.max(0, ...state.areas.map((a) => a.id)) + 1;
        state.areas.push({ id, kind, pts: defaultArea(kind, c.at), round: true });
        app.selArea = id; app.selScenery = null; setBrush(null); app.areaTool = null;
        app.note = `${AREAS[kind].name} placed. Drag its points to reshape it${AREAS[kind].line ? ', and set its width on the left' : ''}.`;
        save();
      }
      return render();
    }
    if (c.kind !== 'signal') {
      if (c.active && c.at) { snapshot(); const id = Math.max(0, ...state.scenery.map((x) => x.id)) + 1; state.scenery.push({ id, kind: c.kind, rot: 0, ...c.at }); app.selScenery = id; sel.clear(); save(); }
      else if (!c.active) app.note = 'Drag the object onto the table. You can then move, rotate and delete it.';
      return render();
    }
    if (!c.active) { app.note = 'Drag the signal onto a joint in the track. The side of the track decides which running direction it guards.'; return render(); }
    if (c.spot && !state.signals.some((sg) => sg.piece === c.spot!.piece && sg.conn === c.spot!.conn)) {
      const id = Math.max(0, ...state.signals.map((sg) => sg.id)) + 1;
      state.signals.push({ id, ...c.spot, red: true });
      app.selSignal = id; sel.clear();
      save();
    }
    render();
  });
}
