// Treinen: locomotieven en wagens waaruit je een trein samenstelt.
// Lengtes van locomotieven zijn afgeleid van het voorbeeld (lengte over buffers gedeeld door 87);
// ze zijn niet per Märklin-artikelnummer nagemeten.
import type { Vehicle } from './sim.ts';

/** How a vehicle is drawn: its build (steam, diesel, coach…) and its colours. */
export type Style = 'ns1600' | 'steam' | 'steam-tender' | 'diesel-centre' | 'diesel-cab' | 'shunter' | 'electric' | 'coach' | 'double' | 'double-cab' | 'freight-box' | 'freight-tank';
export interface Look {
  style: Style; body: string; roof?: string; lower?: string;
  /** A livery painted in code (livery.ts), with its number or class where it has one. */
  livery?: 'ns1600' | 'icr'; number?: string; cls?: '1' | '2';
}
export interface LocoModel { id: string; name: string; kind: 'stoom' | 'diesel' | 'elektrisch'; len: number; article?: string; note?: string; look?: Look }
export const LOCOS: LocoModel[] = [
  // Eigen materieel (opgegeven op 16 november 2026). Lengtes zijn schattingen tenzij anders vermeld.
  { id: 'm3526', name: 'NS 1600 yellow', kind: 'elektrisch', len: 200, article: 'Märklin 3526', look: { style: 'ns1600', body: '#f2b300', roof: '#3a4045', lower: '#3a4045', livery: 'ns1600', number: '1657' } },
  { id: 'm33743', name: 'Red diesel BR 216/218', kind: 'diesel', len: 182, article: 'Märklin 33743', note: 'class not confirmed', look: { style: 'diesel-centre', body: '#b3262c', roof: '#55595e', lower: '#2b2b2b' } },
  { id: 'm81010', name: 'Steam locomotive', kind: 'stoom', len: 110, article: 'Märklin 81010?', note: 'number and length uncertain', look: { style: 'steam', body: '#1f2023', lower: '#a3262a' } },
  { id: 'br89', name: 'BR 89.0', kind: 'stoom', len: 110 },
  { id: 'br64', name: 'BR 64', kind: 'stoom', len: 143 },
  { id: 'br86', name: 'BR 86', kind: 'stoom', len: 160 },
  { id: 'br23', name: 'BR 23', kind: 'stoom', len: 245, look: { style: 'steam-tender', body: '#1f2023', lower: '#a3262a' } },
  { id: 'br50', name: 'BR 50', kind: 'stoom', len: 264, look: { style: 'steam-tender', body: '#1f2023', lower: '#a3262a' } },
  { id: 'br01', name: 'BR 01', kind: 'stoom', len: 275, look: { style: 'steam-tender', body: '#1f2023', lower: '#a3262a' } },
  { id: 'koef', name: 'Köf II', kind: 'diesel', len: 74, look: { style: 'shunter', body: '#b3262c', roof: '#55595e', lower: '#2b2b2b' } },
  { id: 'v100', name: 'V 100 / BR 212', kind: 'diesel', len: 141 },
  { id: 'br218', name: 'BR 218', kind: 'diesel', len: 189 },
  { id: 'v200', name: 'V 200 / BR 220', kind: 'diesel', len: 212, look: { style: 'diesel-cab', body: '#9e1b1f', roof: '#55595e', lower: '#2b2b2b' } },
  { id: 're44', name: 'SBB Re 4/4 II', kind: 'elektrisch', len: 171, look: { style: 'electric', body: '#c8102e', roof: '#7d8388', lower: '#3a3d40' } },
  { id: 'e10', name: 'E 10 / BR 110', kind: 'elektrisch', len: 190, look: { style: 'electric', body: '#1f4e8c', roof: '#7d8388', lower: '#2b2b2b' } },
  { id: 'ns1200', name: 'NS 1200', kind: 'elektrisch', len: 208, look: { style: 'electric', body: '#2a4f8f', roof: '#7d8388', lower: '#2b2b2b' } },
  { id: 'traxx', name: 'BR 185 (Traxx)', kind: 'elektrisch', len: 217 },
  { id: 'vectron', name: 'BR 193 (Vectron)', kind: 'elektrisch', len: 218, look: { style: 'electric', body: '#8a949b', roof: '#5b6066', lower: '#2b2b2b' } },
  { id: 'br101', name: 'BR 101', kind: 'elektrisch', len: 220 },
  { id: 'br103', name: 'BR 103', kind: 'elektrisch', len: 224, look: { style: 'electric', body: '#a8232a', roof: '#7d8388', lower: '#d9c9a3' } },
];
export interface WagonModel { id: string; name: string; len: number; article?: string; note?: string; look?: Look }
export const WAGONS: WagonModel[] = [
  { id: 'm43584', name: 'DB double-deck coach 1st/2nd class', len: 268, article: 'Märklin 43584', look: { style: 'double', body: '#c1262c', roof: '#8a8f94', lower: '#d8d8d4' } },
  { id: 'm43585', name: 'DB double-deck coach 2nd class', len: 268, article: 'Märklin 43585', look: { style: 'double', body: '#c1262c', roof: '#8a8f94', lower: '#d8d8d4' } },
  { id: 'm43586', name: 'DB double-deck cab car', len: 273, article: 'Märklin 43586', look: { style: 'double-cab', body: '#c1262c', roof: '#8a8f94', lower: '#d8d8d4' } },
  { id: 'l309107', name: 'NS ICR coach', len: 264, article: 'Lima 309107', note: 'length estimated; class not confirmed', look: { style: 'coach', body: '#3f72b8', roof: '#6f757a', lower: '#2f3337', livery: 'icr', cls: '2' } },
  { id: 'l309310', name: 'NS ICR coach 2nd class', len: 264, article: 'Lima 309310', note: 'length estimated', look: { style: 'coach', body: '#3f72b8', roof: '#6f757a', lower: '#2f3337', livery: 'icr', cls: '2' } },
  { id: 'g115', name: 'Freight wagon, 2-axle, 115 mm', len: 115 },
  { id: 'g160', name: 'Freight wagon, 4-axle, 160 mm', len: 160, look: { style: 'freight-tank', body: '#b7bcc0', lower: '#2b2b2b' } },
  { id: 'p240', name: 'Coach 240 mm', len: 240 },
  { id: 'p264', name: 'Coach 264 mm', len: 264 },
  { id: 'p282', name: 'Coach 282 mm', len: 282 },
];

/** Wat we bezitten, per id uit LOCOS en WAGONS. */
export const OWNED_GEAR: Record<string, number> = {
  m3526: 1, m33743: 1, m81010: 1, m43584: 1, m43585: 1, m43586: 1, l309107: 1, l309310: 1,
};

export interface TrainSpec {
  id: number;
  /** id uit LOCOS, of 'eigen' met een zelf opgegeven lengte */
  loco: string;
  customLen: number;
  /** wagens in volgorde achter de locomotief (ids uit WAGONS) */
  cars: string[];
  /** mm per seconde */
  speed: number;
  /** digitaal adres en protocol van de decoder; standaard MM2 met het treinnummer */
  address?: number;
  protocol?: 'mm2' | 'dcc' | 'mfx';
}
export const newTrain = (id: number): TrainSpec => ({ id, loco: 'br218', customLen: 200, cars: ['g115', 'g115'], speed: 250 });
/** De treinen die je met het eigen materieel kunt rijden. */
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
  if (kind === 'stoom') return { style: 'steam', body: '#1f2023', lower: '#a3262a' };
  if (kind === 'diesel') return { style: 'diesel-centre', body: '#b3262c', roof: '#55595e', lower: '#2b2b2b' };
  if (kind === 'elektrisch') return { style: 'electric', body: '#b3262c', roof: '#7d8388', lower: '#2b2b2b' };
  if (loc) return { style: 'electric', body: '#6c7a86', roof: '#4a5258', lower: '#2b2b2b' };
  if (id?.startsWith('g')) return { style: 'freight-box', body: '#7a3b2a', roof: '#6b6e70', lower: '#2b2b2b' };
  return { style: 'coach', body: '#2f5d46', roof: '#6b6e70', lower: '#2b2b2b' };
}
export const locoName = (spec: TrainSpec) => LOCOS.find((l) => l.id === spec.loco)?.name ?? 'Custom model';
/** Hoe vaak elk stuk materieel in de treinen voorkomt. */
export function gearUse(trains: TrainSpec[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of trains) for (const id of [t.loco, ...t.cars]) m.set(id, (m.get(id) ?? 0) + 1);
  return m;
}
