// Editor state shared between the modules: selection, history, the simulation and other things that change while you work.
import { type Dispatcher } from '../auto.ts';
import { type Blocks } from '../blocks.ts';
import { type Aspect } from '../signalling.ts';
import { Station } from '../digital.ts';
import { type Drawn } from '../draw.ts';
import { type Aim, type Fix, type Landing } from './closing.ts';
import { analyse, type Analysis, type Placed, type WorldConn } from '../layout.ts';
import { type AreaKind } from '../scenery.ts';
import { type Network, type Switches, type Train } from '../sim.ts';
import { type Hole, type Pt } from '../table.ts';
import { type Brush, clampTerrain, edgeLimit, fitSurface, fitTerrain, paintReach, type Surface, type Tunnels } from '../terrain.ts';
import { type View3D } from '../view3d.ts';
import { Drag } from './input.ts';
import { render } from './plan.ts';
import { save, state } from './state.ts';
/** Editor state that several modules change. */
export const app = {
  // Selection, last addition and history
  selConn: null as { piece: number; conn: string } | null,
  lastReplace: null as { id: number; article: string; idx: number } | null,
  last: null as { id: number; target: { x: number; y: number; heading: number }; via: string } | null,
  note: '',
  ana: analyse(state.pieces, state.table, state.holes, state.rules.clearance) as Analysis,
  // Simulation
  net: null as Network | null,
  /** Blocks and the dispatcher for automatic running; rebuilt with the network. */
  blocks: null as Blocks | null,
  blocksKey: '',
  disp: null as Dispatcher | null,
  v3: null as View3D | null,
  is3d: false,
  /** The end of the selected run that is called A; it stays put while you drag B. */
  aEnd: null as { id: number; conn: string } | null,
  selSignal: null as number | null,
  /** What each signal shows (computed while driving). */
  aspects: new Map<number, Aspect>(),
  /** Routes set by hand from one signal to another. */
  routes: [] as { from: number; to: number; routes: number[] }[],
  /** The signal a route is being dragged from. */
  nxFrom: null as number | null,
  selScenery: null as number | null,
  selArea: null as number | null,
  /** An area or line being drawn, and the terrain brush. */
  areaTool: null as { kind: AreaKind; pts: Pt[]; /** points taken back with Undo, for Redo */ undone?: Pt[] } | null,
  brush: null as Brush | 'paint' | null,
  glass: false,
  paintCode: 1,
  tun: ({ pieces: new Set(), portals: [], length: 0 }) as Tunnels,
  lastT: 0,
  looping: false,
  /** Last chosen curve direction, for a curve after a straight piece. */
  turnLeft: true,
  drag: null as Drag,
  paletteKey: '',
  // Preview while drawing and dragging
  ghost: null as (Drawn & { swap?: Placed }) | null,
  /** The open end or landing arrow aimed at while drawing, the arrows, and a closing fix on offer. */
  aim: null as Aim | null,
  landing: null as Landing | null,
  fix: null as Fix | null,
  // Dragging a track piece from the list onto the table
  carry: null as { article: string; x: number; y: number; cx: number; cy: number; active: boolean; rot: number; snap: { target: WorldConn; via: string } | null } | null,
  skipClick: false,
  sceneryBad: { track: new Set<number>(), outside: new Set<number>() },
  skipAreaClick: false,
  /** The train whose cab the 3D camera rides in, if any. */
  cabId: null as number | null,
  panelsBeforeCab: null as { left: boolean; right: boolean } | null,
};

export const sel = new Set<number>(); // selected track pieces
export const one = () => (sel.size === 1 ? [...sel][0] : null);
export const history: string[] = [];
/** Steps taken back with Undo, for Redo; any new change clears it. */
export const future: string[] = [];
/** The editable design as one undo step; `whole` adds the table, trains and landscape. */
export const capture = (whole = false) => JSON.stringify({ pieces: state.pieces, nextId: state.nextId, signals: state.signals, scenery: state.scenery, areas: state.areas, ...(whole ? { table: state.table, holes: state.holes, trains: state.trains, terrain: state.terrain, surface: state.surface } : {}) });
export const snapshot = (whole = false) => { history.push(capture(whole)); if (history.length > 200) history.shift(); future.length = 0; };
/** Forgets undo and redo, for another design or project. */
export const clearHistory = () => { history.length = 0; future.length = 0; };
/** Keeps hills on the table: off the table and in holes there is no terrain, and it slopes down to the edges. */
export const keepTerrainOnTable = () => {
  if (state.terrain) { state.terrain = fitTerrain(state.terrain, state.table); clampTerrain(state.terrain, edgeLimit(state.table, state.holes)); }
  if (state.surface) keepSurfaceOnTable();
};
/** The table each painted ground was last fitted to, so ground new to the table can be told apart. */
const fittedTo = new WeakMap<Surface, string>();
/** Keeps the painted ground covering the table when it changes size or shape: new ground gets the table's main surface. */
function keepSurfaceOnTable() {
  const sf = state.surface!, key = JSON.stringify({ t: state.table, h: state.holes }), was = fittedTo.get(sf);
  if (was === key) return;
  let wasOn: ((x: number, y: number) => boolean) | undefined;
  if (was) { const old = JSON.parse(was) as { t: Pt[]; h: Hole[] }; wasOn = paintReach(old.t, old.h, sf.cell); }
  const fresh = fitSurface(sf, state.table, wasOn);
  fittedTo.set(fresh, key);
  state.surface = fresh;
}
export const changed = () => { keepTerrainOnTable(); app.ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance); app.net = null; app.blocks = null; app.disp = null; sims.clear(); save(); render(); };
export const sims = new Map<number, { train: Train; key: string; waiting: boolean; held?: boolean; /** current speed, for momentum */ v?: number; /** seconds stuck against another train */ stuck?: number }>();
export const station = new Station();
export const runningIds = new Set<number>();
export const switches: Switches = {};
