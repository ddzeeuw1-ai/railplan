// Example layouts for the start page: a few finished layouts to open, look at and drive straight
// away. They are made from the generator with a fixed seed and dressed with a hill, a forest and a
// village where the track leaves room. `npm run examples` writes them to data/examples.json, which
// the app reads; making them takes a few seconds, too long to do while someone waits.
import { figureEights } from './figure8.ts';
import { generate, type Wish } from './generator.ts';
import { analyse, type Placed, worldSamples } from './layout.ts';
import { buildNetwork, lengthOf } from './sim.ts';
import { LAYOUT_VERSION } from './migrate.ts';
import { type Area, type AreaKind, type SceneryItem } from './scenery.ts';
import { placeSignals } from './signalling.ts';
import { bbox, type Hole, presets, type Pt, pointInPolygon, clearOf } from './table.ts';
import { clampTerrain, edgeLimit, makeTerrain, type Terrain } from './terrain.ts';
import { composition, legoTrains, ownedTrains, type TrainSpec } from './trains.ts';

export interface ExampleRecipe {
  id: string;
  name: string;
  /** One line for the start page. */
  note: string;
  system: 'marklin-c' | 'lego';
  shape: 'rect' | 'l' | 'u';
  w: number;
  h: number;
  /** Generated proposals (sorted by these wishes), or a figure eight over a viaduct. */
  from: { wishes: Wish[]; seed: number; pick?: number } | 'viaduct-eight';
  /** Landscape added where there is room, biggest free space first. */
  dress: ('hill' | 'forest' | 'village')[];
}

export const RECIPES: ExampleRecipe[] = [
  { id: 'two-stations', name: 'Two stations round the room', note: 'Märklin C · 2.4 × 1.2 m · stations at both ends, three trains', system: 'marklin-c', shape: 'rect', w: 2400, h: 1200, from: { wishes: ['station', 'passing'], seed: 7 }, dress: ['hill', 'forest', 'village'] },
  { id: 'l-yard', name: 'L-shaped table with a yard', note: 'Märklin C · 3 × 2 m L-shape · station, yard and an industry siding', system: 'marklin-c', shape: 'l', w: 3000, h: 2000, from: { wishes: ['station', 'sidings'], seed: 7 }, dress: ['forest', 'hill', 'village'] },
  { id: 'viaduct', name: 'Figure eight over a viaduct', note: 'Märklin C · 2 × 1.2 m · one track climbs over the other', system: 'marklin-c', shape: 'rect', w: 2000, h: 1200, from: 'viaduct-eight', dress: ['forest', 'village'] },
  { id: 'lego-town', name: 'LEGO town line', note: 'LEGO train track · 2 × 1.2 m · a station and a siding, two LEGO trains', system: 'lego', shape: 'rect', w: 2000, h: 1200, from: { wishes: ['station', 'sidings'], seed: 7 }, dress: ['forest', 'village'] },
];

/** A design as the app saves it in a file (see designData in src/app/designs.ts). */
export interface ExampleDesign {
  app: 'modelspoor'; version: number; example: string; name: string; note: string;
  system: { scale: string; track: string; control: 'digital' | 'analog' };
  table: Pt[]; holes: Hole[]; pieces: Placed[]; nextId: number; trains: TrainSpec[];
  signals: { id: number; piece: number; conn: string; kind: string; red: boolean }[];
  scenery: SceneryItem[]; areas: Area[]; terrain: Terrain | null; surface: null;
}

/** Free spots on the table: centres with the distance to the nearest track, scenery or table edge. */
function freeSpots(table: Pt[], holes: Hole[], pieces: Placed[], scenery: SceneryItem[]): { x: number; y: number; r: number }[] {
  const pts = [...pieces.flatMap(worldSamples), ...scenery.map((s) => ({ x: s.x, y: s.y }))];
  const b = bbox(table), out: { x: number; y: number; r: number }[] = [];
  for (let y = b.y + 100; y < b.y + b.h - 100; y += 50) for (let x = b.x + 100; x < b.x + b.w - 100; x += 50) {
    if (!pointInPolygon({ x, y }, table) || !clearOf({ x, y }, table, holes, 0)) continue;
    let r = Infinity;
    for (const q of pts) r = Math.min(r, Math.hypot(q.x - x, q.y - y));
    // keep off the table edge too, so a hill or forest stays whole
    for (let i = 0; i < table.length; i++) {
      const a = table[i], c = table[(i + 1) % table.length], dx = c.x - a.x, dy = c.y - a.y;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      r = Math.min(r, Math.hypot(a.x + t * dx - x, a.y + t * dy - y) + 60);
    }
    out.push({ x, y, r });
  }
  return out.sort((p, q) => q.r - p.r);
}

const blob = (c: Pt, rx: number, ry: number, n = 9): Pt[] =>
  Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2, w = 1 + 0.12 * Math.sin(i * 2.3 + c.x); return { x: Math.round(c.x + Math.cos(a) * rx * w), y: Math.round(c.y + Math.sin(a) * ry * w) }; });

/** Builds one example layout; the same every time for the same recipe. */
export function buildExample(r: ExampleRecipe): ExampleDesign {
  const table = presets[r.shape](r.w, r.h), holes: Hole[] = [];
  let pieces: Placed[], scenery: SceneryItem[] = [];
  if (r.from === 'viaduct-eight') {
    const e = figureEights(table, holes, null, true).find((x) => x.viaduct);
    if (!e) throw new Error(`${r.id}: no figure eight over a viaduct fits`);
    pieces = e.pieces;
  } else {
    // passing loops and station tracks made long enough for the example's own trains, where they fit
    const longest = Math.max(...(r.system === 'lego' ? legoTrains() : ownedTrains()).map((t) => lengthOf(composition(t))));
    const p = generate(table, null, holes, { seed: r.from.seed, wishes: r.from.wishes, system: r.system, trainLength: longest })[r.from.pick ?? 0];
    if (!p) throw new Error(`${r.id}: the generator found no layout`);
    pieces = p.pieces; scenery = (p.scenery ?? []).map((q, i) => ({ ...q, id: i + 1, fromProposal: true }));
  }
  pieces = pieces.map((q, i) => ({ ...q, id: i + 1 }));

  // landscape where the track leaves room: a hill, a forest and a village, each in its own space
  const areas: Area[] = [];
  let terrain: Terrain | null = null;
  const taken: { x: number; y: number; r: number }[] = [];
  const spots = freeSpots(table, holes, pieces, scenery);
  for (const kind of r.dress) {
    const s = spots.find((p) => p.r >= 170 && taken.every((t) => Math.hypot(t.x - p.x, t.y - p.y) > t.r + p.r * 0.6));
    if (!s) continue;
    const rad = Math.min(s.r - 40, kind === 'hill' ? 420 : 320);
    taken.push({ x: s.x, y: s.y, r: rad });
    if (kind === 'hill') {
      terrain ??= makeTerrain(table);
      const top = Math.min(160, rad * 0.55);
      for (let j = 0; j < terrain.rows; j++) for (let i = 0; i < terrain.cols; i++) {
        const d = Math.hypot(terrain.x0 + i * terrain.cell - s.x, terrain.y0 + j * terrain.cell - s.y) / rad;
        if (d < 1) terrain.h[j * terrain.cols + i] = Math.max(terrain.h[j * terrain.cols + i], Math.round(top * Math.cos((d * Math.PI) / 2) ** 2));
      }
      clampTerrain(terrain, edgeLimit(table, holes));
    } else {
      areas.push({ id: areas.length + 1, kind: kind as AreaKind, pts: blob(s, rad, rad * 0.75), round: true });
    }
  }
  // trees on the hill as well
  if (terrain) { const h = taken[r.dress.indexOf('hill')]; if (h) areas.push({ id: areas.length + 1, kind: 'forest', pts: blob(h, h.r * 0.55, h.r * 0.45, 7), round: true }); }

  const signals = placeSignals(pieces, buildNetwork(pieces), scenery).map((s, i) => ({ id: i + 1, ...s, red: false }));
  const trains = r.system === 'lego' ? legoTrains() : ownedTrains();
  return {
    app: 'modelspoor', version: LAYOUT_VERSION, example: r.id, name: r.name, note: r.note,
    system: { scale: r.system === 'lego' ? 'L' : 'H0', track: r.system, control: 'digital' },
    table, holes, pieces, nextId: pieces.length + 1, trains, signals, scenery, areas, terrain, surface: null,
  };
}

/** What is wrong with an example, if anything: open ends, collisions, track off the table. */
export function exampleProblems(d: ExampleDesign): string[] {
  const a = analyse(d.pieces, d.table, d.holes);
  const out: string[] = [];
  if (a.collisions.size) out.push(`${a.collisions.size} pieces collide`);
  if (a.outside.size) out.push(`${a.outside.size} pieces off the table`);
  if (!d.pieces.length) out.push('no track');
  return out;
}
