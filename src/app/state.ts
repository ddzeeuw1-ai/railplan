// The layout being edited (table, track, scenery, trains…), loading it from and saving it to this browser, and the interface settings.
import { C_TRACK } from '../c-track.ts';
import { type Placed } from '../layout.ts';
import { type Area, kindOf, type SceneryItem } from '../scenery.ts';
import { type Hole, presets, type Pt } from '../table.ts';
import { type Surface, type Terrain } from '../terrain.ts';
import { LAYOUT_VERSION, migrateLayout } from '../migrate.ts';
import { newTrain, OWNED_GEAR, type TrainSpec } from '../trains.ts';

export const STORE = 'modelspoor.layout.v3';
/** Key used before version 3; read once and migrated. */
export const OLD_STORE = 'modelspoor.blad.v2';
export interface Signal { id: number; piece: number; conn: string; red: boolean; address?: number; /** block (default), entry, exit, shunt or distant */ kind?: SignalKind }
import { type SignalKind } from '../signalling.ts';
export const MODES = ['project', 'table', 'track', 'drive'] as const;
export type Mode = (typeof MODES)[number];
export const $ = <T extends Element>(sel: string) => document.querySelector(sel) as T;
export const svg = $<SVGSVGElement>('#plan');
export const edit = $<HTMLInputElement>('#edit');

export const state = {
  table: presets.rect(2400, 1200) as Pt[],
  grid: 10,
  pieces: [] as Placed[],
  holes: [] as Hole[],
  favorites: [] as string[],
  showParts: false,
  trains: [newTrain(1)] as TrainSpec[],
  /** Signals: stand to the right of the track at a joint and apply to trains leaving the piece there. */
  signals: [] as Signal[],
  /** Scenery: trees and buildings, placed freely on the table. */
  scenery: [] as SceneryItem[],
  /** Landscape: areas (forest, village, lake) and lines (river, road), and the sculpted terrain. */
  areas: [] as Area[],
  terrain: null as Terrain | null,
  /** Painted ground surfaces (grass, sand, asphalt…). */
  surface: null as Surface | null,
  /** Digital: address of the bridge and decoder addresses of turnouts (per track piece). */
  digital: { url: 'ws://localhost:8731', turnouts: {} as Record<number, number> },
  /** Automatic running: signals follow the blocks, blocks shown on the plan, seconds at a stop. */
  drive: { autoSignals: false, showBlocks: true, dwell: 5 },
  /** Use only our own pieces: when generating, and when drawing and replacing. */
  own: { generate: true, build: true, trains: true },
  /** Rolling stock owned, per id; null until filled in for the first time. */
  gear: null as Record<string, number> | null,
  /** Clearance in mm and steepest gradient in percent. */
  rules: { clearance: 75, grade: 3 },
  nextId: 1,
  /** Project name, shown in the header, on the sheet and on the print. */
  name: '',
  /** Scale, track system and control, chosen on the start page. */
  system: { scale: 'H0', track: 'marklin-c', control: 'digital' as 'digital' | 'analog' },
  mode: 'track' as Mode,
  inventory: { enabled: false, stock: {} as Record<string, number> },
  view: { cx: 1200, cy: 600, s: 0.3 },
};
/** Nothing saved in this browser yet: someone opening the app for the first time. */
let firstVisit = true;
try {
  const saved = migrateLayout(JSON.parse(localStorage.getItem(STORE) ?? localStorage.getItem(OLD_STORE) ?? 'null'));
  if (saved?.table?.length >= 3) firstVisit = false;
  if (saved?.table?.length >= 3)
    Object.assign(state, { table: saved.table, grid: saved.grid ?? 10, pieces: saved.pieces ?? [], nextId: saved.nextId ?? 1, inventory: saved.inventory ?? state.inventory, holes: saved.holes ?? [], favorites: saved.favorites ?? [], showParts: !!saved.showParts, trains: Array.isArray(saved.trains) && saved.trains.length ? saved.trains : state.trains, own: { ...state.own, ...(saved.own ?? {}) }, rules: { ...state.rules, ...(saved.rules ?? {}) }, gear: saved.gear ?? null, signals: Array.isArray(saved.signals) ? saved.signals : [], scenery: Array.isArray(saved.scenery) ? saved.scenery.filter((x: SceneryItem) => kindOf(x.kind)) : [], areas: Array.isArray(saved.areas) ? saved.areas : [], terrain: saved.terrain ?? null, surface: saved.surface ?? null, digital: { ...state.digital, ...(saved.digital ?? {}) }, drive: { ...state.drive, ...(saved.drive ?? {}) }, name: typeof saved.name === 'string' ? saved.name : '', system: { ...state.system, ...(saved.system ?? {}) }, mode: MODES.includes(saved.mode) ? saved.mode : 'track' });
} catch { /* storage not available: carry on with the default table */ }
// Clean up a saved layout: drop unknown or broken pieces, renumber duplicate ids.
{
  const seen = new Set<number>();
  state.pieces = state.pieces.filter((p) => C_TRACK[p.article] && [p.x, p.y, p.rot].every(Number.isFinite));
  for (const p of state.pieces) { if (seen.has(p.id) || !Number.isFinite(p.id)) p.id = Math.max(0, ...seen, ...state.pieces.map((q) => q.id || 0)) + 1; seen.add(p.id); }
  state.nextId = Math.max(state.nextId, ...state.pieces.map((p) => p.id + 1), 1);
}
// Convert trains from an older version (kind + number of wagons becomes a list of wagons).
for (const t of state.trains as (TrainSpec & { wagon?: string; count?: number })[])
  if (!Array.isArray(t.cars)) t.cars = Array(Math.max(0, Math.min(20, t.count ?? 0))).fill(t.wagon ?? 'g115');
// Someone new owns nothing yet: no track or rolling stock filled in, and no "own pieces only"
// limits until they fill in what they have (Project tab, Inventory). A layout saved earlier keeps
// its own stock and settings.
if (firstVisit) {
  state.gear = {};
  state.inventory = { enabled: false, stock: {} };
  state.own = { generate: false, build: false, trains: false };
} else {
  // a layout saved before rolling stock was kept gets the collection earlier versions filled in;
  // newer saves always hold their own stock (empty for someone who has not filled it in)
  if (!state.gear) state.gear = { ...OWNED_GEAR };
}
export const gear = () => state.gear ?? {};
/** While viewing a layout from a share link nothing is written, so the user's own layout stays as it was. */
export const session = { viewing: false };
/** Whether the last save in this browser worked; when it fails (storage full or switched off) the app says so. */
export const storage = { ok: true, warned: false };
export const save = () => {
  if (session.viewing) return;
  try {
    localStorage.setItem(STORE, JSON.stringify({ version: LAYOUT_VERSION, table: state.table, grid: state.grid, pieces: state.pieces, nextId: state.nextId, inventory: state.inventory, holes: state.holes, favorites: state.favorites, showParts: state.showParts, trains: state.trains, own: state.own, rules: state.rules, gear: state.gear, signals: state.signals, scenery: state.scenery, areas: state.areas, terrain: state.terrain, surface: state.surface, digital: state.digital, drive: state.drive, name: state.name, system: state.system, mode: state.mode }));
    storage.ok = true;
  } catch { storage.ok = false; }
};

// Interface: which sidebars are open, which sections are expanded, which pane shows on the right
const UI = 'modelspoor.ui.v1';
/** Whether the names of turnouts and signals are shown in the Drive tab, on the plan and in 3D. */
export const labelsOn = () => ui.railButtons !== false;
export const ui: { left: boolean; right: boolean; open: Record<string, boolean>; pane: 'parts' | 'proposals' | 'motifs'; startup: boolean; hour: number; weather: string; /** Minutes the running clock takes for a whole day. */ daySpeed?: number; genStock?: string; genWishes?: string[]; signalBox?: boolean; signalBoxStyle?: 'display' | 'levers' | 'buttons'; brushR?: number; brushK?: number; /** when the layout was last saved as a file (ISO date) */ lastFile?: string; /** the first-run tour has been shown */ toured?: boolean; /** tracks laid side by side when drawing, and on which side (0: where they fit) */ tracks?: number; trackSide?: 0 | 1 | -1; /** the labels of turnouts and signals (Drive tab; in 3D they are also buttons); shown unless switched off */ railButtons?: boolean } = { left: true, right: true, open: {}, pane: 'parts', startup: true, hour: 14, weather: 'clear' };
try { Object.assign(ui, JSON.parse(localStorage.getItem(UI) ?? '{}')); } catch { /* defaults */ }
export const saveUi = () => { try { localStorage.setItem(UI, JSON.stringify(ui)); } catch { /* not essential */ } };
