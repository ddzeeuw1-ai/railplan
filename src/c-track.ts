// The track systems. Their pieces are data, in systems/*.json; this module loads them and keeps
// the names the rest of the app uses. Every system's pieces sit in one catalogue (article numbers
// do not clash), so any saved piece can be drawn; the project's system decides which pieces the
// parts list, the generator and the motifs offer, and how track is drawn (gauge, sleepers, bed).
import lego from '../systems/lego.json' with { type: 'json' };
import marklin from '../systems/marklin-c.json' with { type: 'json' };
import marklinK from '../systems/marklin-k.json' with { type: 'json' };
import piko from '../systems/piko-a.json' with { type: 'json' };
import geoline from '../systems/roco-geoline.json' with { type: 'json' };
import trix from '../systems/trix-c.json' with { type: 'json' };
import { type Piece } from './geometry.ts';
import { loadSystem, type SystemData, type TrackSystem } from './track-system.ts';

export const SYSTEMS: Record<string, TrackSystem> = {
  'marklin-c': loadSystem(marklin as unknown as SystemData),
  'marklin-k': loadSystem(marklinK as unknown as SystemData),
  'trix-c': loadSystem(trix as unknown as SystemData),
  'roco-geoline': loadSystem(geoline as unknown as SystemData),
  'piko-a': loadSystem(piko as unknown as SystemData),
  lego: loadSystem(lego as unknown as SystemData),
};
export const SYSTEM = SYSTEMS['marklin-c'];
const { R1, R2, R3, R4, R5 } = SYSTEM.radii;
export const RADIUS = { R1, R2, R3, R4, R5 } as const;
export const SLIM_RADIUS = SYSTEM.radii.slim;
export const TURNOUT_ANGLE = SYSTEM.angles.turnout;
export const SLIM_ANGLE = SYSTEM.angles.slim;

/** How track of a system looks: drawn plan and 3D. */
export interface TrackLook {
  /** a moulded ballast bed under the sleepers (Märklin C, geoLINE); K track, PIKO A and LEGO lie on the table (drawn on cork underlay in 3D) */
  bed: boolean;
  /** centre studs of a three-rail AC system (Märklin) */
  studs?: boolean;
  /** colour of the bed (or underlay) in 3D */
  bed3d: number;
  sleeper: { length: number; width: number; spacing: number; height: number; colour: number };
  rail: { width: number; height: number; colour: number };
  /** plan colours */
  plan: { bed: string; bedEdge: string; sleeper: string; rail: string };
}
const LOOKS: Record<string, TrackLook> = {
  'marklin-c': { bed: true, studs: true, bed3d: 0x8f8b82, sleeper: { length: 30, width: 3.2, spacing: 7.6, height: 1.6, colour: 0x4f4338 }, rail: { width: 1.3, height: 2.3, colour: 0xb8bcc2 }, plan: { bed: '#b8b1a2', bedEdge: '#8f887a', sleeper: '#6a5b4c', rail: '#22282e' } },
  'trix-c': { bed: true, bed3d: 0x8f8b82, sleeper: { length: 30, width: 3.2, spacing: 7.6, height: 1.6, colour: 0x4f4338 }, rail: { width: 1.3, height: 2.3, colour: 0xb8bcc2 }, plan: { bed: '#b8b1a2', bedEdge: '#8f887a', sleeper: '#6a5b4c', rail: '#22282e' } },
  // K track and PIKO A lie without a bed: brown sleepers on the table or on loose ballast
  'marklin-k': { bed: false, studs: true, bed3d: 0x8a6f52, sleeper: { length: 30, width: 3.4, spacing: 8, height: 2.3, colour: 0x4a3a2e }, rail: { width: 1.3, height: 2.6, colour: 0xb8bcc2 }, plan: { bed: '#8f8577', bedEdge: '#6f675c', sleeper: '#4a3a2e', rail: '#22282e' } },
  'piko-a': { bed: false, bed3d: 0x8a6f52, sleeper: { length: 31, width: 3.2, spacing: 7.8, height: 2, colour: 0x4b3b2d }, rail: { width: 1.3, height: 2.5, colour: 0xa9a49a }, plan: { bed: '#8f8577', bedEdge: '#6f675c', sleeper: '#4b3b2d', rail: '#22282e' } },
  // geoLINE: a grey bed with a darker edge
  'roco-geoline': { bed: true, bed3d: 0x85817a, sleeper: { length: 30, width: 3.2, spacing: 7.8, height: 1.6, colour: 0x5b4a3c }, rail: { width: 1.3, height: 2.3, colour: 0xa9a49a }, plan: { bed: '#9a958c', bedEdge: '#6e6a63', sleeper: '#5b4a3c', rail: '#22282e' } },
  lego: { bed: false, bed3d: 0x6c6e68, sleeper: { length: 64, width: 12, spacing: 16, height: 3.2, colour: 0x6c6e68 }, rail: { width: 3.2, height: 6.4, colour: 0x6c6e68 }, plan: { bed: '#6c6e68', bedEdge: '#585a55', sleeper: '#5a5c57', rail: '#8a8d88' } },
};

/** How a piece is drawn: the look of the system it belongs to. */
export const lookOf = (article: string): TrackLook => LOOKS[systemOf(article)] ?? LOOKS['marklin-c'];

/** For drawing: gauge and bed of the project's system (changed by `useSystem`). */
export const RENDER = { gauge: SYSTEM.gauge, beddingWidth: SYSTEM.roadbed.width, beddingWidthVerified: SYSTEM.roadbed.verified, system: 'marklin-c', look: LOOKS['marklin-c'] };

/** Every piece of every system, by article. */
export const C_TRACK: Record<string, Piece> = Object.assign({}, ...Object.values(SYSTEMS).map((s) => s.pieces));
/** Which system a piece belongs to. */
export const systemOf = (article: string) => Object.keys(SYSTEMS).find((id) => SYSTEMS[id].pieces[article]) ?? 'marklin-c';
/** The project's system: its id, and its pieces. */
export const activeSystem = () => SYSTEMS[RENDER.system];
export const inSystem = (article: string) => !!activeSystem().pieces[article];
/** Switches the drawing and the offered pieces to a system. */
export function useSystem(id: string) {
  const s = SYSTEMS[id] ?? SYSTEM;
  Object.assign(RENDER, { gauge: s.gauge, beddingWidth: s.roadbed.width, beddingWidthVerified: s.roadbed.verified, system: s.id, look: LOOKS[s.id] ?? LOOKS['marklin-c'] });
}

/** An example collection of track (one builder's own), used when "own pieces only" is on; edit it in the Track tab. */
export const OWNED_STOCK: Record<string, number> = {
  '24188': 60, '24172': 20, '24077': 10,
  '24130': 18, '24330': 6, '24224': 20, '24206': 6,
  '24611': 4, '24612': 4, '24671': 1, '24672': 1, '24640': 1, '24977': 4,
};
/** Accessories that are not track pieces. */
export const OWNED_EXTRAS = ['2× 7072 control panel (for turnouts)'];
