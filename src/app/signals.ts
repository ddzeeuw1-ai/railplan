// Signals, and dragging objects and areas from the Table tab onto the plan.
import { worldConnectors } from '../layout.ts';
import { type Aspect, ASPECT_NAMES, KIND_NAMES, lamps, type SignalKind } from '../signalling.ts';
import { type AreaKind, AREAS, defaultArea, kindOf, outlineOf, snapPlatform, widthOf } from '../scenery.ts';
import { type Train } from '../sim.ts';
import { app, sel, snapshot } from './context.ts';
import { drawGhost } from './ghost.ts';
import { pathOf, sceneryShape, setBrush } from './landscape.ts';
import { render } from './plan.ts';
import { $, save, state } from './state.ts';
import { planPoint, setCarry3d } from './edit3d.ts';

// Signals
/** Where a signal stands: to the right of the track, seen in the direction it applies to. */
export function signalPose(sg: { piece: number; conn: string }) {
  const p = state.pieces.find((q) => q.id === sg.piece);
  const c = p && worldConnectors(p).find((x) => x.conn === sg.conn);
  if (!p || !c) return null;
  const h = ((c.heading - 90) * Math.PI) / 180;
  const off = state.system.track === 'lego' ? 58 : 38;
  return { x: c.x + off * Math.cos(h), y: c.y + off * Math.sin(h), heading: c.heading, cx: c.x, cy: c.y, z: p.z?.[sg.conn] ?? 0 };
}
/** A small drawing of a signal of this kind, for lists (centred on 0,0, about 28 × 44). */
export function signalIcon(kind: SignalKind | undefined, aspect?: Aspect): string {
  const k = kind ?? 'block', ls = lamps(k, aspect ?? (k === 'distant' ? 'expect-stop' : k === 'shunt' ? 'stop' : 'stop'));
  if (k === 'distant') return `<rect x="-1.2" y="4" width="2.4" height="16" fill="#22272b"/><circle r="11" fill="#f2b300" stroke="#22272b" stroke-width="2"/><circle cx="-4.5" cy="-1" r="3.2" fill="${ls[0]}"/><circle cx="4.5" cy="1" r="3.2" fill="${ls[1]}"/>`;
  if (k === 'shunt') return `<rect x="-10" y="2" width="20" height="14" rx="2" fill="#22272b"/><circle cx="-4.5" cy="9" r="3.2" fill="${ls[0]}"/><circle cx="4.5" cy="9" r="3.2" fill="${ls[1]}"/>`;
  const h = ls.length * 9 + 6;
  return `<rect x="-1.4" y="${h / 2 - 8}" width="2.8" height="12" fill="#22272b"/><rect x="-8" y="${-h / 2 - 6}" width="16" height="${h}" rx="5" fill="#22272b"/>` +
    ls.map((c, i) => `<circle cy="${-h / 2 - 6 + 7.5 + i * 9}" r="3.6" fill="${c}"/>`).join('') +
    (k === 'entry' ? '<text x="0" y="-19" font-size="7" text-anchor="middle" fill="#22272b">E</text>' : k === 'exit' ? '<text x="0" y="-19" font-size="7" text-anchor="middle" fill="#22272b">X</text>' : '');
}
/** The aspect a signal shows right now (from the drive tab when it runs, else from its stop/clear setting). */
export function aspectOf(sg: { id?: number; kind?: SignalKind; red: boolean }): Aspect {
  const a = sg.id != null ? app.aspects.get(sg.id) : undefined;
  if (a) return a;
  return sg.kind === 'distant' ? 'dark' : sg.red ? 'stop' : sg.kind === 'shunt' ? 'shunt' : 'clear';
}
/** Short name of a signal on the plan and in lists: B1, E2, X3, D1, S1. */
export function signalLabel(sg: { id: number; kind?: SignalKind }): string {
  const k = sg.kind ?? 'block', letter = { block: 'B', entry: 'E', exit: 'X', distant: 'D', shunt: 'S' }[k];
  return letter + (state.signals.filter((x) => (x.kind ?? 'block') === k && x.id <= sg.id).length);
}
export function signalSvg(sg: { id?: number; piece: number; conn: string; red: boolean; kind?: SignalKind }, u: number, chosen = false, ghostly = false): string {
  const f = (n: number) => n.toFixed(1);
  const q = signalPose(sg);
  if (!q) return '';
  const k = Math.max(1, 0.8 * u), a = aspectOf(sg), stopping = sg.kind !== 'distant';
  const col = a === 'stop' ? '#e0342c' : a === 'slow' ? '#f2b300' : a === 'shunt' ? '#f4f1e8' : '#2fb35a';
  const h = (q.heading * Math.PI) / 180, nx = -Math.sin(h) * 20, ny = Math.cos(h) * 20;
  // a cross line on the joint shows where the train stops (not for a distant signal, which never stops a train)
  const bar = stopping ? `<line x1="${f(q.cx + nx)}" y1="${f(-(q.cy + ny))}" x2="${f(q.cx - nx)}" y2="${f(-(q.cy - ny))}" stroke="${col}" stroke-width="${f(3 * k)}" stroke-linecap="round" pointer-events="none"/>` : '';
  // the signal head, turned so that it faces the trains it applies to
  const body = `<g transform="translate(${f(q.x)} ${f(-q.y)}) rotate(${f(180 - q.heading)}) scale(${f(k * 0.9)})"><circle r="24" fill="transparent"/>${chosen ? '<circle r="20" fill="none" stroke="#c2553a" stroke-width="3"/>' : ''}${signalIcon(sg.kind, a)}</g>`;
  const label = sg.id != null && u < 2.2 ? `<text x="${f(q.x + Math.cos(h) * 30)}" y="${f(-(q.y + Math.sin(h) * 30))}" font-size="${f(11 * k)}" text-anchor="middle" dominant-baseline="middle" fill="#4a5560" pointer-events="none">${signalLabel(sg as { id: number; kind?: SignalKind })}</text>` : '';
  const tip = sg.id != null ? `<title>${KIND_NAMES[sg.kind ?? 'block']} ${signalLabel(sg as { id: number })}: ${ASPECT_NAMES[a]}</title>` : '';
  return `<g class="sig" ${sg.id != null ? `data-signal="${sg.id}" style="cursor:pointer"` : 'pointer-events="none"'}${ghostly ? ' opacity=".7"' : ''}>${tip}${bar}${body}${label}</g>`;
}
/** The joint nearest the cursor; the side of the track decides which direction the signal applies to. */
function signalSpot(w: { x: number; y: number }): { piece: number; conn: string } | null {
  let best: { piece: number; conn: string } | null = null, score = app.is3d ? 140 : Math.max(110, 60 / state.view.s);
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
  return room < 45 && state.signals.some((sg) => sg.kind !== 'distant' && aspectOf(sg) === 'stop' && sg.piece === r.piece && sg.conn === exit);
}
/** In 3D, where a dragged object or area will land lights up on the ground, about its size. */
function spot3d(kind: string, w: { x: number; y: number } | null) {
  if (!w || kind.startsWith('signal')) return app.v3?.showSpot(null);
  if (kind.startsWith('area:')) {
    const k = kind.slice(5) as AreaKind, pts = defaultArea(k, w);
    const radius = Math.max(40, ...pts.map((q) => Math.hypot(q.x - w.x, q.y - w.y)));
    return app.v3?.showSpot({ x: w.x, y: w.y, radius, colour: AREAS[k].colour });
  }
  const k = kindOf(kind);
  if (k) app.v3?.showSpot({ x: w.x, y: w.y, radius: Math.max(20, Math.max(k.w, k.d) / 2), colour: k.colour });
}
let carrySignal: { x: number; y: number; active: boolean; kind: string; at: { x: number; y: number; rot?: number; w?: number } | null; spot: { piece: number; conn: string } | null } | null = null;

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  $('#right-body').addEventListener('pointerdown', (ev) => {
    const e = ev as PointerEvent;
    const row = (e.target as Element).closest('[data-obj],[data-area-tool]');
    if (row) e.preventDefault(); // no text selection while carrying it
    if (row) carrySignal = { x: e.clientX, y: e.clientY, active: false, kind: row.getAttribute('data-obj') ?? `area:${row.getAttribute('data-area-tool')}`, at: null, spot: null };
  });
  window.addEventListener('pointermove', (e) => {
    if (!carrySignal) return;
    if (e.buttons === 0) { carrySignal = null; document.body.classList.remove('dragging'); setCarry3d({}); app.v3?.showSpot(null); return drawGhost(); }
    if (!carrySignal.active && Math.hypot(e.clientX - carrySignal.x, e.clientY - carrySignal.y) < 6) return;
    if (!carrySignal.active && app.is3d && app.brush) setBrush(null);
    carrySignal.active = true;
    document.body.classList.add('dragging'); window.getSelection()?.removeAllRanges();
    // over the plan or over the 3D view; in 3D the point is found on the ground or the hills,
    // the spot it will land on lights up and the preview is drawn over the layout
    const over = document.elementFromPoint(e.clientX, e.clientY);
    const w = app.is3d && over?.id === 'view3d' ? app.v3?.groundAt(e.clientX, e.clientY) ?? planPoint(e.clientX, e.clientY) : planPoint(e.clientX, e.clientY);
    const g = document.getElementById('ghost');
    if (app.is3d) {
      const c = carrySignal;
      spot3d(c.kind, w);
      if (c.kind.startsWith('area:')) {
        const kind = c.kind.slice(5) as AreaKind, def = AREAS[kind];
        c.at = w ? { x: Math.round(w.x), y: Math.round(w.y) } : null;
        const shape = c.at ? outlineOf({ id: 0, kind, pts: defaultArea(kind, c.at), round: true }) : [];
        setCarry3d(shape.length ? { bands: [{ pts: shape.map((q) => ({ ...q, z: 2 })), colour: def.colour, width: def.line ? def.width : 8, opacity: 0.7, closed: !def.line }] } : {});
      } else if (!c.kind.startsWith('signal')) {
        const sn = w ? snapPlatform(c.kind, w, state.pieces) : null, k = kindOf(c.kind);
        c.at = sn ?? (w ? { x: Math.round(w.x), y: Math.round(w.y) } : null);
        if (c.at && k) {
          const r = ((sn?.rot ?? 0) * Math.PI) / 180, cs = Math.cos(r), sn2 = Math.sin(r), wd = widthOf({ kind: c.kind, w: sn?.w }), at = c.at;
          const pts = [[-wd / 2, -k.d / 2], [wd / 2, -k.d / 2], [wd / 2, k.d / 2], [-wd / 2, k.d / 2]].map(([u, v]) => ({ x: at.x + cs * u - sn2 * v, y: at.y + sn2 * u + cs * v, z: 4 }));
          setCarry3d({ bands: [{ pts, colour: sn || k.group !== 'platform' ? '#2f6b4a' : '#c2553a', width: Math.min(k.d, 14), opacity: 0.8, closed: true }] });
        } else setCarry3d({});
      } else {
        c.spot = w ? signalSpot(w) : null;
        const q = c.spot ? signalPose(c.spot) : null;
        setCarry3d(q ? { dots: [{ x: q.x, y: q.y, z: q.z, colour: '#1d2a35', fill: '#e0342c', px: 16 }] } : {});
      }
      return;
    }
    if (carrySignal.kind.startsWith('area:')) {
      const kind = carrySignal.kind.slice(5) as AreaKind, def = AREAS[kind];
      carrySignal.at = w ? { x: Math.round(w.x), y: Math.round(w.y) } : null;
      const shape = carrySignal.at ? outlineOf({ id: 0, kind, pts: defaultArea(kind, carrySignal.at), round: true }) : [];
      if (g) g.innerHTML = carrySignal.at ? (def.line ? `<path d="${pathOf(shape, false)}" fill="none" stroke="${def.colour}" stroke-width="${def.width}" stroke-linecap="round" opacity=".7"/>` : `<path d="${pathOf(shape, true)}" fill="${def.colour}" fill-opacity=".45" stroke="#1d2a35" stroke-width="${(1 / state.view.s).toFixed(1)}"/>`) : '';
      return;
    }
    if (!carrySignal.kind.startsWith('signal')) {
      const sn = w ? snapPlatform(carrySignal.kind, w, state.pieces) : null;
      carrySignal.at = sn ?? (w ? { x: Math.round(w.x), y: Math.round(w.y) } : null);
      if (g) g.innerHTML = carrySignal.at ? `<g transform="translate(${carrySignal.at.x} ${-carrySignal.at.y}) rotate(${-(sn?.rot ?? 0)})" opacity=".7">${sceneryShape(carrySignal.kind, 1 / state.view.s, '', sn?.w)}</g>` : '';
      return;
    }
    carrySignal.spot = w ? signalSpot(w) : null;
    if (g) g.innerHTML = carrySignal.spot ? signalSvg({ ...carrySignal.spot, red: true, kind: (carrySignal.kind.split(':')[1] ?? 'block') as SignalKind }, 1 / state.view.s, false, true) : '';
  });
  window.addEventListener('pointerup', () => {
    const c = carrySignal;
    if (!c) return;
    carrySignal = null;
    app.v3?.showSpot(null);
    document.body.classList.remove('dragging');
    if (c.active) setCarry3d({});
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
    if (!c.kind.startsWith('signal')) {
      if (c.active && c.at) { snapshot(); const id = Math.max(0, ...state.scenery.map((x) => x.id)) + 1; state.scenery.push({ id, kind: c.kind, rot: 0, ...c.at }); app.selScenery = id; sel.clear(); save(); }
      else if (!c.active) app.note = 'Drag the object onto the table. You can then move, rotate and delete it.';
      return render();
    }
    if (!c.active) { app.note = 'Drag the signal onto a joint in the track. The side of the track decides which running direction it guards.'; return render(); }
    if (c.spot && !state.signals.some((sg) => sg.piece === c.spot!.piece && sg.conn === c.spot!.conn)) {
      const id = Math.max(0, ...state.signals.map((sg) => sg.id)) + 1;
      const kind = (c.kind.split(':')[1] ?? 'block') as SignalKind;
      snapshot();
      state.signals.push({ id, ...c.spot, red: kind !== 'distant', kind });
      app.selSignal = id; sel.clear();
      save();
    }
    render();
  });
}
