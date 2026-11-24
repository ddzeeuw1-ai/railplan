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
import stock from '../data/rolling-stock.json' with { type: 'json' };
/** Locomotives and wagons: data in data/rolling-stock.json (add yours there). */
export const LOCOS: LocoModel[] = stock.locomotives as LocoModel[];
export interface WagonModel { id: string; name: string; len: number; article?: string; note?: string; look?: Look; system?: string }
export const WAGONS: WagonModel[] = stock.wagons as WagonModel[];
/** Rolling stock that runs on a track system. */
// every H0 system (Märklin C and K, Trix C, Roco geoLINE, PIKO A) runs the same H0 stock
const stockOf = (system: string) => (system === 'lego' ? 'lego' : 'marklin-c');
export const locosFor = (system: string) => LOCOS.filter((l) => (l.system ?? 'marklin-c') === stockOf(system));
export const wagonsFor = (system: string) => WAGONS.filter((w) => (w.system ?? 'marklin-c') === stockOf(system));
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
