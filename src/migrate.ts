// Bring a saved layout from an older version up to date. Older versions stored some values with
// Dutch names (scenery kinds, landscape areas, the hand-sized locomotive); those are renamed here
// so that layouts saved in the browser, design files and share links keep working.

export const LAYOUT_VERSION = 3;

const SCENERY_KINDS: Record<string, string> = {
  loofboom: 'deciduous', naaldboom: 'conifer', struik: 'shrub', huis: 'house', schuur: 'shed',
  perron: 'platform', perronkap: 'platform-canopy', perroneind: 'platform-end', loods: 'warehouse',
};
const AREA_KINDS: Record<string, string> = { bos: 'forest', dorp: 'village', meer: 'lake', rivier: 'river', weg: 'road' };
const LOCOS: Record<string, string> = { eigen: 'custom' };

type Loose = Record<string, unknown>;
const list = (v: unknown): Loose[] => (Array.isArray(v) ? v.filter((x): x is Loose => !!x && typeof x === 'object') : []);
const rename = (items: Loose[], key: string, map: Record<string, string>) => {
  for (const it of items) if (typeof it[key] === 'string' && map[it[key] as string]) it[key] = map[it[key] as string];
};

/** Renames old values in place and returns the same object, marked with the current version. */
export function migrateLayout<T>(data: T): T {
  if (!data || typeof data !== 'object') return data;
  const d = data as Loose;
  rename(list(d.scenery), 'kind', SCENERY_KINDS);
  rename(list(d.areas), 'kind', AREA_KINDS);
  rename(list(d.trains), 'loco', LOCOS);
  d.version = LAYOUT_VERSION;
  return data;
}
