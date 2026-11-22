import type { Livery } from './livery.ts';
// Trains: locomotives and wagons to make up a train from.
// Locomotive lengths are derived from the prototype (length over buffers divided by 87);
// they have not been measured per Märklin article number.
import type { Vehicle } from './sim.ts';

/** How a vehicle is drawn: its build (steam, diesel, coach…) and its colours. */
export type Style = 'lego-loco' | 'lego-steam' | 'lego-tender' | 'lego-coach' | 'lego-flat' | 'lego-tank' | 'ns1600' | 'diesel-twin' | 'steam' | 'steam-tender' | 'diesel-centre' | 'diesel-cab' | 'shunter' | 'electric' | 'coach' | 'double' | 'double-cab' | 'freight-box' | 'freight-tank';
export interface Look {
  style: Style; body: string; roof?: string; lower?: string;
  /** A livery painted in code (livery.ts), with its number or class where it has one. */
  livery?: Livery; number?: string; cls?: '1' | '2' | '12';
}
export interface LocoModel { id: string; name: string; kind: 'steam' | 'diesel' | 'electric'; len: number; article?: string; note?: string; look?: Look; /** the track system it runs on (default Märklin H0) */ system?: string }
export const LOCOS: LocoModel[] = [
  // Our own rolling stock (as given on 16 November 2026). Lengths are estimates unless stated.
  { id: 'm3526', name: 'NS 1600 yellow', kind: 'electric', len: 200, article: 'Märklin 3526', look: { style: 'ns1600', body: '#f2b300', roof: '#3a4045', lower: '#3a4045', livery: 'ns1600', number: '1657' } },
  { id: 'm33743', name: 'DB class 216 diesel', kind: 'diesel', len: 182, article: 'Märklin 33743', note: 'class 216 per Märklin\'s manual for 3374/33743; length as the 33744 (18.2 cm)', look: { style: 'diesel-twin', body: '#8e1d22', roof: '#5c6064', lower: '#1c1c1c', livery: 'db-216' } },
  { id: 'm81010', name: 'Steam locomotive', kind: 'steam', len: 110, article: 'Märklin 81010?', note: 'number and length uncertain', look: { style: 'steam', body: '#1f2023', lower: '#a3262a' } },
  { id: 'br89', name: 'BR 89.0', kind: 'steam', len: 110 },
  { id: 'br64', name: 'BR 64', kind: 'steam', len: 143 },
  { id: 'br86', name: 'BR 86', kind: 'steam', len: 160 },
  { id: 'br23', name: 'BR 23', kind: 'steam', len: 245, look: { style: 'steam-tender', body: '#1f2023', lower: '#a3262a' } },
  { id: 'br50', name: 'BR 50', kind: 'steam', len: 264, look: { style: 'steam-tender', body: '#1f2023', lower: '#a3262a' } },
  { id: 'br01', name: 'BR 01', kind: 'steam', len: 275, look: { style: 'steam-tender', body: '#1f2023', lower: '#a3262a' } },
  { id: 'koef', name: 'Köf II', kind: 'diesel', len: 74, look: { style: 'shunter', body: '#b3262c', roof: '#55595e', lower: '#2b2b2b' } },
  { id: 'v100', name: 'V 100 / BR 212', kind: 'diesel', len: 141 },
  { id: 'br218', name: 'BR 218', kind: 'diesel', len: 189, look: { style: 'diesel-twin', body: '#c23b2e', roof: '#5c6064', lower: '#1c1c1c', livery: 'db-216' } },
  { id: 'v200', name: 'V 200 / BR 220', kind: 'diesel', len: 212, look: { style: 'diesel-cab', body: '#9e1b1f', roof: '#55595e', lower: '#2b2b2b' } },
  { id: 're44', name: 'SBB Re 4/4 II', kind: 'electric', len: 171, look: { style: 'electric', body: '#c8102e', roof: '#7d8388', lower: '#3a3d40' } },
  { id: 'e10', name: 'E 10 / BR 110', kind: 'electric', len: 190, look: { style: 'electric', body: '#1f4e8c', roof: '#7d8388', lower: '#2b2b2b' } },
  { id: 'ns1200', name: 'NS 1200', kind: 'electric', len: 208, look: { style: 'electric', body: '#2a4f8f', roof: '#7d8388', lower: '#2b2b2b' } },
  { id: 'traxx', name: 'BR 185 (Traxx)', kind: 'electric', len: 217 },
  { id: 'vectron', name: 'BR 193 (Vectron)', kind: 'electric', len: 218, look: { style: 'electric', body: '#8a949b', roof: '#5b6066', lower: '#2b2b2b' } },
  { id: 'br101', name: 'BR 101', kind: 'electric', len: 220 },
  { id: 'br103', name: 'BR 103', kind: 'electric', len: 224, look: { style: 'electric', body: '#a8232a', roof: '#7d8388', lower: '#d9c9a3' } },
  // LEGO trains (L gauge), built from bricks: 6 studs wide; lengths in studs × 8 mm, colours as the sets' main colours
  { id: 'lego-60197', name: 'Passenger Train locomotive', kind: 'electric', len: 256, article: 'LEGO 60197', system: 'lego', note: 'length estimated', look: { style: 'lego-loco', body: '#f2cd37', roof: '#6c6e68', lower: '#1b2a34' } },
  { id: 'lego-60337', name: 'Express Passenger Train locomotive', kind: 'electric', len: 256, article: 'LEGO 60337', system: 'lego', note: 'length estimated', look: { style: 'lego-loco', body: '#4b9f4a', roof: '#f4f4f4', lower: '#1b2a34' } },
  { id: 'lego-10233', name: 'Horizon Express power car', kind: 'electric', len: 320, article: 'LEGO 10233', system: 'lego', note: 'after the TGV; length estimated', look: { style: 'lego-loco', body: '#e76318', roof: '#a0a5a9', lower: '#f4f4f4' } },
  { id: 'lego-10277', name: 'Crocodile Locomotive', kind: 'electric', len: 352, article: 'LEGO 10277', system: 'lego', note: 'length estimated', look: { style: 'lego-loco', body: '#7c503a', roof: '#6c6e68', lower: '#1b2a34' } },
  { id: 'lego-10194', name: 'Emerald Night locomotive', kind: 'steam', len: 256, article: 'LEGO 10194', system: 'lego', note: 'length estimated; runs with its tender', look: { style: 'lego-steam', body: '#184632', roof: '#1b2a34', lower: '#720e0f' } },
];
export interface WagonModel { id: string; name: string; len: number; article?: string; note?: string; look?: Look; system?: string }
export const WAGONS: WagonModel[] = [
  { id: 'm43584', name: 'DB double-deck coach 1st/2nd class', len: 268, article: 'Märklin 43584', look: { style: 'double', body: '#c3161c', roof: '#8a8f94', lower: '#d6d7d3', livery: 'db-double', cls: '12' } },
  { id: 'm43585', name: 'DB double-deck coach 2nd class', len: 268, article: 'Märklin 43585', look: { style: 'double', body: '#c3161c', roof: '#8a8f94', lower: '#d6d7d3', livery: 'db-double', cls: '2' } },
  { id: 'm43586', name: 'DB double-deck cab car', len: 273, article: 'Märklin 43586', look: { style: 'double-cab', body: '#c3161c', roof: '#8a8f94', lower: '#d6d7d3', livery: 'db-double', cls: '2' } },
  { id: 'l309107', name: 'NS ICR coach', len: 264, article: 'Lima 309107', note: 'length estimated; class not confirmed', look: { style: 'coach', body: '#3f72b8', roof: '#6f757a', lower: '#2f3337', livery: 'icr', cls: '2' } },
  { id: 'l309310', name: 'NS ICR coach 2nd class', len: 264, article: 'Lima 309310', note: 'length estimated', look: { style: 'coach', body: '#3f72b8', roof: '#6f757a', lower: '#2f3337', livery: 'icr', cls: '2' } },
  { id: 'g115', name: 'Freight wagon, 2-axle, 115 mm', len: 115 },
  { id: 'g160', name: 'Freight wagon, 4-axle, 160 mm', len: 160, look: { style: 'freight-tank', body: '#b7bcc0', lower: '#2b2b2b' } },
  { id: 'p240', name: 'Coach 240 mm', len: 240 },
  { id: 'p264', name: 'Coach 264 mm', len: 264 },
  { id: 'p282', name: 'Coach 282 mm', len: 282 },
  { id: 'lego-60197-c', name: 'Passenger Train coach', len: 192, article: 'LEGO 60197', system: 'lego', note: '24 studs', look: { style: 'lego-coach', body: '#f2cd37', roof: '#6c6e68', lower: '#1b2a34' } },
  { id: 'lego-60337-c', name: 'Express Passenger Train coach', len: 256, article: 'LEGO 60337', system: 'lego', note: '32 studs', look: { style: 'lego-coach', body: '#4b9f4a', roof: '#f4f4f4', lower: '#1b2a34' } },
  { id: 'lego-10233-c', name: 'Horizon Express coach', len: 288, article: 'LEGO 10233', system: 'lego', note: 'length estimated', look: { style: 'lego-coach', body: '#e76318', roof: '#a0a5a9', lower: '#f4f4f4' } },
  { id: 'lego-10194-t', name: 'Emerald Night tender', len: 144, article: 'LEGO 10194', system: 'lego', note: 'length estimated', look: { style: 'lego-tender', body: '#184632', roof: '#1b2a34', lower: '#720e0f' } },
  { id: 'lego-10194-c', name: 'Emerald Night coach', len: 288, article: 'LEGO 10194', system: 'lego', note: 'length estimated', look: { style: 'lego-coach', body: '#184632', roof: '#1b2a34', lower: '#720e0f' } },
  { id: 'lego-flat', name: 'Container wagon', len: 224, system: 'lego', note: 'a typical LEGO cargo wagon, 28 studs', look: { style: 'lego-flat', body: '#0055bf', roof: '#6c6e68', lower: '#1b2a34' } },
  { id: 'lego-tank', name: 'Tank wagon', len: 192, system: 'lego', note: 'a typical LEGO tank wagon, 24 studs', look: { style: 'lego-tank', body: '#f4f4f4', roof: '#6c6e68', lower: '#1b2a34' } },
];
/** Rolling stock that runs on a track system. */
export const locosFor = (system: string) => LOCOS.filter((l) => (l.system ?? 'marklin-c') === system);
export const wagonsFor = (system: string) => WAGONS.filter((w) => (w.system ?? 'marklin-c') === system);
/** Two LEGO trains to start a LEGO layout with. */
export const legoTrains = (): TrainSpec[] => [
  { id: 1, loco: 'lego-60197', customLen: 256, cars: ['lego-60197-c', 'lego-60197-c'], speed: 300 },
  { id: 2, loco: 'lego-10194', customLen: 256, cars: ['lego-10194-t', 'lego-10194-c'], speed: 260 },
];

/** What we own, per id from LOCOS and WAGONS. */
export const OWNED_GEAR: Record<string, number> = {
  m3526: 1, m33743: 1, m81010: 1, m43584: 1, m43585: 1, m43586: 1, l309107: 1, l309310: 1,
};

export interface TrainSpec {
  id: number;
  /** id from LOCOS, or 'custom' with a length given by hand */
  loco: string;
  customLen: number;
  /** wagons in order behind the locomotive (ids from WAGONS) */
  cars: string[];
  /** mm per second */
  speed: number;
  /** run by the dispatcher, from block to block, instead of by hand */
  auto?: boolean;
  /** digital address and protocol of the decoder; by default MM2 with the train number */
  address?: number;
  protocol?: 'mm2' | 'dcc' | 'mfx';
}
export const newTrain = (id: number): TrainSpec => ({ id, loco: 'br218', customLen: 200, cars: ['g115', 'g115'], speed: 250 });
/** The trains that can be run with our own rolling stock. */
export const ownedTrains = (): TrainSpec[] => [
  { id: 1, loco: 'm33743', customLen: 200, cars: ['m43584', 'm43585', 'm43586'], speed: 250 },
  { id: 2, loco: 'm3526', customLen: 200, cars: ['l309107', 'l309310'], speed: 220 },
];

export function composition(spec: TrainSpec): Vehicle[] {
  const loco = LOCOS.find((l) => l.id === spec.loco);
  const locoLen = loco ? loco.len : Math.max(40, Math.min(400, spec.customLen || 200));
  return [{ len: locoLen, loc: true, model: spec.loco }, ...spec.cars.slice(0, 20).map((id) => ({ len: (WAGONS.find((w) => w.id === id) ?? WAGONS[0]).len, loc: false, model: id }))];
}
/** The look of a locomotive or wagon; models without their own look get one by kind. */
export function lookOf(id: string | undefined, loc = false): Look {
  const m = LOCOS.find((l) => l.id === id) ?? WAGONS.find((w) => w.id === id);
  if (m?.look) return m.look;
  const kind = (m as LocoModel | undefined)?.kind;
  if (kind === 'steam') return { style: 'steam', body: '#1f2023', lower: '#a3262a' };
  if (kind === 'diesel') return { style: 'diesel-centre', body: '#b3262c', roof: '#55595e', lower: '#2b2b2b' };
  if (kind === 'electric') return { style: 'electric', body: '#b3262c', roof: '#7d8388', lower: '#2b2b2b' };
  if (loc) return { style: 'electric', body: '#6c7a86', roof: '#4a5258', lower: '#2b2b2b' };
  if (id?.startsWith('g')) return { style: 'freight-box', body: '#7a3b2a', roof: '#6b6e70', lower: '#2b2b2b' };
  return { style: 'coach', body: '#2f5d46', roof: '#6b6e70', lower: '#2b2b2b' };
}
export const locoName = (spec: TrainSpec) => LOCOS.find((l) => l.id === spec.loco)?.name ?? 'Custom model';
/** How often each item of rolling stock appears in the trains. */
export function gearUse(trains: TrainSpec[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of trains) for (const id of [t.loco, ...t.cars]) m.set(id, (m.get(id) ?? 0) + 1);
  return m;
}
