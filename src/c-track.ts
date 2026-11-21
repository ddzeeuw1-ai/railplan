// Märklin C track (H0). The pieces themselves are data, in systems/marklin-c.json; this module
// loads them and keeps the names the rest of the app uses.
import data from '../systems/marklin-c.json' with { type: 'json' };
import { loadSystem, type SystemData } from './track-system.ts';

export const SYSTEM = loadSystem(data as unknown as SystemData);
const { R1, R2, R3, R4, R5 } = SYSTEM.radii;
export const RADIUS = { R1, R2, R3, R4, R5 } as const;
export const SLIM_RADIUS = SYSTEM.radii.slim;
export const TURNOUT_ANGLE = SYSTEM.angles.turnout;
export const SLIM_ANGLE = SYSTEM.angles.slim;

/** For drawing. The gauge is the H0 standard; the roadbed width still needs measuring. */
export const RENDER = { gauge: SYSTEM.gauge, beddingWidth: SYSTEM.roadbed.width, beddingWidthVerified: SYSTEM.roadbed.verified };

export const C_TRACK = SYSTEM.pieces;

/** The track Daniel and his fellow builders own (as given on 16 November 2026). */
export const OWNED_STOCK: Record<string, number> = {
  '24188': 60, '24172': 20, '24077': 10,
  '24130': 18, '24330': 6, '24224': 20, '24206': 6,
  '24611': 4, '24612': 4, '24671': 1, '24672': 1, '24640': 1, '24977': 4,
};
/** Accessories that are not track pieces. */
export const OWNED_EXTRAS = ['2× 7072 control panel (for turnouts)'];
