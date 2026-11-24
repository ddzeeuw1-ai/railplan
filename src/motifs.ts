// Motifs: ready-made track arrangements (a passing loop, a station, a yard ladder …) that can be
// dropped onto a layout in one go, and that the generator builds layouts from.
//
// A built-in motif is data: a list of steps that lay pieces one after another, like laying real
// track. `{ from: [i, 'c'] }` continues from connector c of the i-th piece laid; `{ article, via }`
// lays a piece entering at `via` (default a); a step may carry platforms or a building beside it.
// User motifs are saved selections, kept as placed pieces.
import { C_TRACK } from './c-track.ts';
import { analyse, attach, exitOf, worldConnectors, type Placed, type WorldConn } from './layout.ts';
import { snapPlatform, type SceneryItem } from './scenery.ts';
import { figureEights } from './figure8.ts';
import { allRoleMotifs } from './role-motifs.ts';

export type MotifCategory = 'stations' | 'loops' | 'sidings' | 'junctions' | 'eights';
type Step =
  | string // an article, laid on from the current end
  | { a: string; via?: string; exit?: string; n?: number; platform?: 'left' | 'right'; building?: { kind: string; side: 'left' | 'right'; off?: number } }
  | { from: [number, string] };
export interface MotifDef {
  id: string; name: string; category: MotifCategory; note: string;
  steps: Step[];
  /** The motif runs on along a through track: entry at one end, exit at the other. */
  inline?: boolean;
  /** Track system of its pieces (default Märklin C). */
  system?: string;
}
export interface Motif {
  id: string; name: string; category: MotifCategory | 'mine'; note: string;
  pieces: Placed[]; scenery: SceneryItem[];
  /** Open ends of the motif, the first one being where it is normally attached. */
  ends: WorldConn[];
  inline: boolean;
  /** Length along the through track (inline motifs), in mm. */
  span: number;
  /** A whole layout in itself (no open ends): it lies free, it does not join other track. */
  closed?: boolean;
}

const L = '24611', R = '24612', CC = '24224', S = '24188', BUF = '24977', LS = '53401';
/** A siding off a left (L) or right (R) turnout: counter-curve, straights, buffer stop. */
const siding = (left: boolean, n: number, extra: Partial<Extract<Step, { a: string }>> = {}): Step[] =>
  [{ a: CC, via: left ? 'b' : 'a' }, ...Array.from({ length: n }, (_, i) => (i === Math.floor(n / 2) ? { a: S, ...extra } : S)), BUF];

export const BUILT_IN: MotifDef[] = [
  { id: 'passing-loop', name: 'Passing loop', category: 'loops', inline: true,
    note: 'Two tracks side by side, so trains can pass or wait for each other.',
    steps: [{ a: L, exit: 'b' }, S, '24172', S, { a: R, via: 'b', exit: 'a' }, { from: [0, 'c'] }, { a: CC, via: 'b' }, S, { a: CC, via: 'b' }] },
  { id: 'station-2', name: 'Through station, 2 tracks', category: 'stations', inline: true,
    note: 'A passing loop with a platform beside each track.',
    steps: [{ a: L, exit: 'b' }, '24172', { a: S, platform: 'right' }, S, { a: R, via: 'b', exit: 'a' }, { from: [0, 'c'] }, { a: CC, via: 'b' }, { a: S, platform: 'left' }, { a: CC, via: 'b' }] },
  { id: 'station-long', name: 'Long through station', category: 'stations', inline: true,
    note: 'A longer passing loop for longer trains, with platforms on both sides.',
    steps: [{ a: L, exit: 'b' }, '24172', { a: S, platform: 'right' }, { a: S, platform: 'right' }, { a: S, platform: 'right' }, S, { a: R, via: 'b', exit: 'a' },
      { from: [0, 'c'] }, { a: CC, via: 'b' }, { a: S, platform: 'left' }, { a: S, platform: 'left' }, { a: S, platform: 'left' }, { a: CC, via: 'b' }] },
  { id: 'terminus-2', name: 'Terminus, 2 tracks', category: 'stations',
    note: 'A dead-end station: two tracks with buffer stops and a platform between them on the outside.',
    steps: [{ a: L, exit: 'b' }, S, { a: S, platform: 'right' }, { a: S, platform: 'right' }, BUF, { from: [0, 'c'] }, { a: CC, via: 'b' }, S, { a: S, platform: 'left' }, BUF] },
  { id: 'siding-left', name: 'Siding, left', category: 'sidings', inline: true,
    note: 'A stub track with a buffer stop, to park a train or a few wagons.',
    steps: [{ a: L, exit: 'b' }, { from: [0, 'c'] }, ...siding(true, 2)] },
  { id: 'siding-right', name: 'Siding, right', category: 'sidings', inline: true,
    note: 'A stub track with a buffer stop, to park a train or a few wagons.',
    steps: [{ a: R, exit: 'b' }, { from: [0, 'c'] }, ...siding(false, 2)] },
  { id: 'industry', name: 'Industry siding', category: 'sidings', inline: true,
    note: 'A siding with a warehouse beside it, for wagons to be set out and picked up.',
    steps: [{ a: R, exit: 'b' }, { from: [0, 'c'] }, ...siding(false, 3, { building: { kind: 'warehouse', side: 'right' } })] },
  { id: 'yard-3', name: 'Yard, 3 sidings', category: 'sidings', inline: true,
    note: 'A ladder of three sidings with buffer stops, to sort and store wagons.',
    steps: [{ a: L, exit: 'b' }, { from: [0, 'c'] }, { a: CC, via: 'b' }, { a: L, exit: 'b' }, S, S, S, BUF,
      { from: [2, 'c'] }, { a: CC, via: 'b' }, { a: L, exit: 'b' }, S, S, BUF, { from: [8, 'c'] }, ...siding(true, 2)] },
  { id: 'crossover', name: 'Crossover', category: 'junctions', inline: true,
    note: 'Two turnouts that let a train change between two parallel tracks.',
    steps: [{ a: L, exit: 'b' }, S, { from: [0, 'c'] }, { a: L, via: 'c', exit: 'a' }] },
  { id: 'double-crossover', name: 'Double crossover', category: 'junctions', inline: true,
    note: 'Crossovers in both directions between two parallel tracks.',
    steps: [{ a: L, exit: 'b' }, S, S, { a: R, via: 'b', exit: 'a' }, { from: [0, 'c'] }, { a: L, via: 'c', exit: 'a' }, { from: [3, 'c'] }, { a: R, via: 'c', exit: 'a' }, { from: [5, 'b'] }, S] },
  { id: 'branch-left', name: 'Branch line, left', category: 'junctions', inline: true,
    note: 'A turnout where a branch line leaves at a right angle.',
    steps: [{ a: L, exit: 'b' }, { from: [0, 'c'] }, '24206', '24230', '24230'] },
  { id: 'branch-right', name: 'Branch line, right', category: 'junctions', inline: true,
    note: 'A turnout where a branch line leaves at a right angle.',
    steps: [{ a: R, exit: 'b' }, { from: [0, 'c'] }, { a: '24206', via: 'b' }, { a: '24230', via: 'b' }, { a: '24230', via: 'b' }] },
  { id: 'crossing', name: 'Level crossing of two lines', category: 'junctions',
    note: 'Two lines crossing on the level at 48.6° (crossing 24649), with a straight on each side.',
    steps: [{ a: '24649', exit: 'b' }, S, { from: [0, 'c'] }, S, { from: [0, 'd'] }, S] },
  { id: 'crossing-flat', name: 'Shallow crossing', category: 'junctions',
    note: 'Two lines crossing at 24.3° (crossing 24640), as where a branch crosses the main line.',
    steps: [{ a: '24640', exit: 'b' }, S, { from: [0, 'c'] }, S, { from: [0, 'd'] }, S] },
  // LEGO track: a switch, a curve back and a straight give a parallel track 16 studs over, 48 studs on
  { id: 'lego-passing-loop', name: 'Passing loop', category: 'loops', inline: true, system: 'lego',
    note: 'Two tracks 16 studs apart, so trains can pass or wait for each other.',
    steps: [{ a: '53407', exit: 'b' }, LS, LS, LS, { a: '53404', via: 'b', exit: 'a' }, { from: [0, 'c'] }, { a: '53400', via: 'b' }, LS, { a: '53400', via: 'b' }] },
  { id: 'lego-station', name: 'Station, 2 tracks', category: 'stations', inline: true, system: 'lego',
    note: 'A passing loop with a platform beside each track.',
    steps: [{ a: '53407', exit: 'b' }, LS, { a: LS, platform: 'right' }, { a: LS, platform: 'right' }, LS, LS, { a: '53404', via: 'b', exit: 'a' }, { from: [0, 'c'] }, { a: '53400', via: 'b' }, { a: LS, platform: 'left' }, { a: LS, platform: 'left' }, LS, { a: '53400', via: 'b' }] },
  { id: 'lego-siding-left', name: 'Siding, left', category: 'sidings', inline: true, system: 'lego',
    note: 'A stub track with a buffer of bricks, to park a train or a few wagons.',
    steps: [{ a: '53407', exit: 'b' }, { from: [0, 'c'] }, { a: '53400', via: 'b' }, LS, LS, 'lego-buffer'] },
  { id: 'lego-siding-right', name: 'Siding, right', category: 'sidings', inline: true, system: 'lego',
    note: 'A stub track with a buffer of bricks, to park a train or a few wagons.',
    steps: [{ a: '53404', exit: 'b' }, { from: [0, 'c'] }, { a: '53400', via: 'a' }, LS, LS, 'lego-buffer'] },
  { id: 'double-to-single', name: 'Double to single track', category: 'junctions', inline: true,
    note: 'Where a double track joins into a single one.',
    steps: [{ a: R, via: 'b', exit: 'a' }, { from: [0, 'c'] }, { a: CC, via: 'a' }] },
];

/** Lays out a built-in motif from its steps, entry at (0, 0) heading 0 (running towards +x). */
export function buildMotif(def: MotifDef): Motif {
  const pieces: Placed[] = [], scenery: SceneryItem[] = [];
  let cursor = { x: 0, y: 0, heading: 0 }; // as if laid onto a track that ends at the origin, running towards +x
  const conn = (p: Placed, c: string) => worldConnectors(p).find((x) => x.conn === c)!;
  for (const st of def.steps) {
    if (typeof st !== 'string' && 'from' in st) { cursor = conn(pieces[st.from[0]], st.from[1]); continue; }
    const s = typeof st === 'string' ? { a: st } : st;
    const via = s.via ?? 'a', p = attach(cursor, s.a, via, pieces.length + 1);
    pieces.push(p);
    cursor = conn(p, s.exit ?? exitOf(s.a, via)!);
    const side = (dir: 'left' | 'right', off: number) => {
      const r = (p.rot * Math.PI) / 180, len = C_TRACK[s.a].routes[0].length, k = dir === 'left' ? 1 : -1;
      return { x: p.x + Math.cos(r) * len / 2 - Math.sin(r) * off * k, y: p.y + Math.sin(r) * len / 2 + Math.cos(r) * off * k };
    };
    if (s.platform) { const at = snapPlatform('platform', side(s.platform, 60), [p]); if (at) scenery.push({ id: scenery.length + 1, kind: 'platform', ...at }); }
    if (s.building) { const at = side(s.building.side, s.building.off ?? 110), r = p.rot; scenery.push({ id: scenery.length + 1, kind: s.building.kind, x: at.x, y: at.y, rot: r }); }
  }
  const a = analyse(pieces, [{ x: -1e5, y: -1e5 }, { x: 1e5, y: -1e5 }, { x: 1e5, y: 1e5 }, { x: -1e5, y: 1e5 }]);
  // the entry first, then the through exit, then the other open ends
  const ends = [...a.open].sort((p, q) => rank(p) - rank(q));
  const span = def.inline ? Math.max(...ends.filter((e) => Math.abs(e.y) < 1).map((e) => e.x)) : 0;
  return { id: def.id, name: def.name, category: def.category, note: def.note, pieces, scenery, ends, inline: !!def.inline, span };
}
const rank = (e: WorldConn) => (Math.hypot(e.x, e.y) < 1 ? 0 : Math.abs(e.y) < 1 ? 1 : 2);

let library: Motif[] | null = null;
export const motifs = (): Motif[] => (library ??= [...BUILT_IN.map(buildMotif), ...eightMotifs(), ...allRoleMotifs(BUILT_IN).map(buildMotif)]);
/** Figure eights as motifs: complete small layouts, on the level and over a viaduct. */
function eightMotifs(): Motif[] {
  const room = [{ x: 0, y: 0 }, { x: 5000, y: 0 }, { x: 5000, y: 3000 }, { x: 0, y: 3000 }];
  const all = figureEights(room, [], null);
  const pick = (via: boolean) => all.filter((e) => e.viaduct === via).sort((a, b) => a.pieces.length - b.pieces.length)[0];
  return [pick(false), pick(true)].filter(Boolean).map((e, i) => {
    // centred on the origin
    const xs = e.pieces.map((p) => p.x), ys = e.pieces.map((p) => p.y);
    const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
    const pieces = e.pieces.map((p) => ({ ...p, x: p.x - cx, y: p.y - cy }));
    return { id: i ? 'eight-viaduct' : 'eight-level', name: i ? 'Figure eight over a viaduct' : 'Figure eight with crossing', category: 'eights' as const, note: e.note, pieces, scenery: [], ends: [{ piece: 0, conn: '', x: 0, y: 0, heading: 180 }], inline: false, span: 0, closed: true };
  });
}
export const motifById = (id: string) => motifs().find((m) => m.id === id);

// ---- passing loops and stations long enough for the trains ----
type PieceStep = Extract<Step, { a: string }>;
const asStep = (st: Step): PieceStep | null => (typeof st === 'string' ? { a: st } : 'a' in st ? st : null);
const stepLen = (st: Step) => { const s = asStep(st); return s ? C_TRACK[s.a].routes[0].length : 0; };
/**
 * The two tracks of a passing loop or station between its turnouts: the through track (after the
 * first turnout up to the closing one) and the branch (after `{ from: [0, 'c'] }`, up to its last
 * counter-curve). Null for motifs of another shape.
 */
function loopTracks(def: MotifDef): { close: number; from: number } | null {
  const from = def.steps.findIndex((st) => typeof st !== 'string' && 'from' in st && st.from[0] === 0 && st.from[1] === 'c');
  if (from < 2 || def.steps.slice(from + 1).some((st) => typeof st !== 'string' && 'from' in st)) return null;
  const close = def.steps.findIndex((st, i) => i > 0 && i < from && typeof st !== 'string' && 'via' in st && st.via === 'b' && st.exit === 'a');
  return close > 0 && close === from - 1 ? { close, from } : null;
}
/** Room for a train on the shorter of the two tracks of a loop (mm between the turnouts). */
export function loopRoom(def: MotifDef): number {
  const t = loopTracks(def);
  if (!t) return 0;
  const sum = (a: Step[]) => a.reduce((n, st) => n + stepLen(st), 0);
  return Math.min(sum(def.steps.slice(1, t.close)), sum(def.steps.slice(t.from + 1)));
}
/** The loop with `n` more straights on both of its tracks (platforms too, where the track has them). */
export function stretchDef(def: MotifDef, n: number): MotifDef | null {
  const t = loopTracks(def);
  if (!t || n <= 0) return t ? def : null;
  const main = def.steps.slice(1, t.close).map(asStep).filter(Boolean) as PieceStep[];
  const branch = def.steps.slice(t.from + 1).map(asStep).filter(Boolean) as PieceStep[];
  // the system's standard straight: the longest straight on the through track
  const straights = [...main, ...branch].filter((s) => C_TRACK[s.a].category === 'straight' && C_TRACK[s.a].routes.length === 1);
  if (!straights.length) return null;
  const S = straights.reduce((b, s) => (stepLen(s) > stepLen(b) ? s : b)).a;
  const extra = (track: PieceStep[]): Step[] => { const side = track.find((s) => s.platform)?.platform; return Array.from({ length: n }, () => (side ? { a: S, platform: side } : S)); };
  const steps = [...def.steps.slice(0, t.close), ...extra(main), ...def.steps.slice(t.close, def.steps.length - 1), ...extra(branch), def.steps[def.steps.length - 1]];
  return { ...def, id: `${def.id}+${n}`, steps };
}
const stretchedCache = new Map<string, Motif | null>();
/**
 * A passing loop or station whose tracks each hold a train of `trainLength` mm (with a little
 * room at both ends), or the motif as it is when it already does or is not a loop.
 */
export function motifFitting(id: string, trainLength = 0): Motif | undefined {
  return motifTries(id, trainLength)[0];
}
/** Straights to add to each track of loop `id` so it holds a train of `trainLength` mm (0: none, or not a loop). */
function stretchNeeded(id: string, trainLength: number): number {
  const def = trainLength ? allDefs().find((d) => d.id === id) : undefined;
  const room = def ? loopRoom(def) : 0, want = trainLength + 60;
  if (!def || !room || room >= want) return 0;
  const probe = stretchDef(def, 1);
  return probe ? Math.ceil((want - room) / (loopRoom(probe) - room)) : 0;
}
let defs: MotifDef[] | null = null;
const allDefs = () => (defs ??= [...BUILT_IN, ...allRoleMotifs(BUILT_IN)]);
function stretched(id: string, n: number): Motif | undefined {
  if (!n) return motifById(id);
  const key = `${id}+${n}`;
  if (!stretchedCache.has(key)) { const def = allDefs().find((d) => d.id === id), d = def && stretchDef(def, n); stretchedCache.set(key, d ? buildMotif(d) : null); }
  return stretchedCache.get(key) ?? undefined;
}
/**
 * The motifs to try for `id`, best first: stretched to hold the train, then a straight shorter
 * each time (on a small table the loop may only fit part of the way), then as drawn.
 */
export function motifTries(id: string, trainLength = 0): Motif[] {
  const n = stretchNeeded(id, trainLength);
  return Array.from({ length: n + 1 }, (_, k) => stretched(id, n - k)).filter((m): m is Motif => !!m);
}

/**
 * Places a motif so that its open end `end` joins the end `target` of the layout (or sits at
 * `target` facing that way, if nothing is there). Returns new pieces and scenery in world axes.
 */
export function placeMotif(m: Pick<Motif, 'pieces' | 'scenery' | 'ends'>, end: number, target: { x: number; y: number; heading: number }, idFrom: number, flipTurn = 0) {
  const e = m.ends[end % m.ends.length];
  const turn = (((target.heading + 180 - e.heading + flipTurn) % 360) + 360) % 360, t = (turn * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  const move = (x: number, y: number) => ({ x: c * (x - e.x) - s * (y - e.y) + target.x, y: s * (x - e.x) + c * (y - e.y) + target.y });
  const ids = new Map(m.pieces.map((p, i) => [p.id, idFrom + i]));
  const pieces = m.pieces.map((p) => ({ ...p, ...move(p.x, p.y), rot: (p.rot + turn) % 360, id: ids.get(p.id)! }));
  const scenery = m.scenery.map((q) => ({ ...q, ...move(q.x, q.y), rot: (q.rot + turn) % 360 }));
  return { pieces, scenery };
}

/** A user motif from a selection: the pieces moved so that one open end sits at the origin. */
export function motifFrom(name: string, pieces: Placed[], scenery: SceneryItem[] = []): Motif | null {
  if (!pieces.length) return null;
  const a = analyse(pieces, [{ x: -1e6, y: -1e6 }, { x: 1e6, y: -1e6 }, { x: 1e6, y: 1e6 }, { x: -1e6, y: 1e6 }]);
  const open = a.open.length ? a.open : [worldConnectors(pieces[0])[0]];
  const e = open[0];
  const local = placeMotif({ pieces, scenery, ends: open }, 0, { x: 0, y: 0, heading: 180 }, 1);
  const shifted = { pieces: local.pieces, scenery: local.scenery };
  const b = analyse(shifted.pieces, [{ x: -1e6, y: -1e6 }, { x: 1e6, y: -1e6 }, { x: 1e6, y: 1e6 }, { x: -1e6, y: 1e6 }]);
  void e;
  return { id: `mine-${Date.now().toString(36)}`, name, category: 'mine', note: `${pieces.length} pieces, saved from a layout.`, pieces: shifted.pieces, scenery: shifted.scenery, ends: [...b.open].sort((p, q) => rank(p) - rank(q)), inline: false, span: 0 };
}

/** Pieces of a motif per article. */
export const motifCounts = (m: Motif) => {
  const out = new Map<string, number>();
  for (const p of m.pieces) out.set(p.article, (out.get(p.article) ?? 0) + 1);
  return out;
};
/** Room on the tracks of a passing loop or station motif (mm), 0 for other motifs. */
export function motifRoom(m: Motif): number {
  const [id, n] = m.id.split('+'), def = allDefs().find((d) => d.id === id);
  const d = def && (n ? stretchDef(def, Number(n)) : def);
  return d ? loopRoom(d) : 0;
}
/** A sentence for a proposal whose passing loops or station tracks are too short for the longest train ('' if they hold it). */
export function shortLoopNote(used: Motif[], trainLength = 0): string {
  const rooms = used.map(motifRoom).filter((r) => r > 0);
  if (!trainLength || !rooms.length) return '';
  const room = Math.min(...rooms);
  return room >= trainLength + 20 ? '' : ` Its passing tracks hold trains up to ${Math.round(room)} mm, shorter than your longest train (${Math.round(trainLength)} mm): a longer table side would let them pass.`;
}
