// Your own library, kept apart from any one layout: track sets you saved (what you own, under a
// name) and table setups (shape and holes) to start a new project from. It is stored in the
// browser under its own key, written into every layout file, and can be exported and imported as
// a file of its own, so it is not lost when the browser forgets.
import { type Hole, type Pt } from './table.ts';

/** A set of your own: track pieces (and locomotives and wagons) per article or id. */
export interface MySet { id: string; name: string; system: string; pieces: Record<string, number>; gear?: Record<string, number>; saved: string }
/** A table setup: its outline and holes, in mm. */
export interface MyTable { id: string; name: string; table: Pt[]; holes: Hole[]; saved: string }
export interface Library { sets: MySet[]; tables: MyTable[] }

export const LIBRARY_KEY = 'railplan.library.v1';
export const emptyLibrary = (): Library => ({ sets: [], tables: [] });

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** Whole positive counts only. */
function counts(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!v || typeof v !== 'object') return out;
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) if (isNum(n) && n > 0) out[k] = Math.floor(n);
  return out;
}
const isPt = (p: any): p is Pt => !!p && isNum(p.x) && isNum(p.y);
const isHole = (h: any): h is Hole => !!h && isNum(h.id) && isNum(h.x) && isNum(h.y)
  && ((h.kind === 'rect' && isNum(h.w) && isNum(h.h)) || (h.kind === 'circle' && isNum(h.r)));

/** Reads a library from anything (stored text, a file, a layout's `library`), dropping what is not valid. */
export function cleanLibrary(v: unknown): Library {
  const d = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const now = new Date(0).toISOString();
  const sets = (Array.isArray(d.sets) ? d.sets : []).flatMap((s: any): MySet[] => {
    if (!s || typeof s.name !== 'string' || !s.name.trim() || typeof s.system !== 'string') return [];
    const pieces = counts(s.pieces), gear = counts(s.gear);
    if (!Object.keys(pieces).length && !Object.keys(gear).length) return [];
    return [{ id: typeof s.id === 'string' && s.id ? s.id : '', name: s.name.trim(), system: s.system, pieces, ...(Object.keys(gear).length ? { gear } : {}), saved: typeof s.saved === 'string' ? s.saved : now }];
  });
  const tables = (Array.isArray(d.tables) ? d.tables : []).flatMap((t: any): MyTable[] => {
    if (!t || typeof t.name !== 'string' || !t.name.trim() || !Array.isArray(t.table) || t.table.length < 3 || !t.table.every(isPt)) return [];
    return [{ id: typeof t.id === 'string' && t.id ? t.id : '', name: t.name.trim(), table: t.table.map((p: Pt) => ({ x: p.x, y: p.y })), holes: Array.isArray(t.holes) ? t.holes.filter(isHole) : [], saved: typeof t.saved === 'string' ? t.saved : now }];
  });
  return withIds({ sets, tables });
}

/** Gives every entry a unique id (s1, s2… and t1, t2…), keeping ids that are already unique. */
function withIds(lib: Library): Library {
  const fix = <T extends { id: string }>(list: T[], prefix: string) => {
    const seen = new Set<string>();
    let n = 1;
    return list.map((x) => {
      let id = x.id;
      if (!id || seen.has(id)) { while (seen.has(`${prefix}${n}`) || list.some((y) => y.id === `${prefix}${n}`)) n++; id = `${prefix}${n}`; }
      seen.add(id);
      return { ...x, id };
    });
  };
  return { sets: fix(lib.sets, 's'), tables: fix(lib.tables, 't') };
}

/**
 * Adds what another library holds. An entry with the same name (and, for sets, the same track
 * system) as one already there replaces it when its contents differ; nothing is ever removed.
 * Returns the new library and how many entries were added or updated.
 */
export function mergeLibrary(into: Library, more: Library): { lib: Library; added: number } {
  const sets = [...into.sets], tables = [...into.tables];
  let added = 0;
  for (const s of more.sets) {
    const i = sets.findIndex((x) => x.name === s.name && x.system === s.system);
    if (i < 0) { sets.push({ ...s, id: '' }); added++; }
    else if (JSON.stringify([sets[i].pieces, sets[i].gear ?? {}]) !== JSON.stringify([s.pieces, s.gear ?? {}])) { sets[i] = { ...s, id: sets[i].id }; added++; }
  }
  for (const t of more.tables) {
    const i = tables.findIndex((x) => x.name === t.name);
    if (i < 0) { tables.push({ ...t, id: '' }); added++; }
    else if (JSON.stringify([tables[i].table, tables[i].holes]) !== JSON.stringify([t.table, t.holes])) { tables[i] = { ...t, id: tables[i].id }; added++; }
  }
  return { lib: withIds({ sets, tables }), added };
}

/** Saves a set under a name (replacing one of that name in the same system). */
export function putSet(lib: Library, name: string, system: string, pieces: Record<string, number>, gear: Record<string, number> = {}): Library {
  const s: MySet = { id: '', name: name.trim(), system, pieces: counts(pieces), ...(Object.keys(counts(gear)).length ? { gear: counts(gear) } : {}), saved: new Date().toISOString() };
  const i = lib.sets.findIndex((x) => x.name === s.name && x.system === system);
  const sets = i < 0 ? [...lib.sets, s] : lib.sets.map((x, j) => (j === i ? { ...s, id: x.id } : x));
  return withIds({ ...lib, sets });
}
/** Saves a table setup under a name (replacing one of that name). */
export function putTable(lib: Library, name: string, table: Pt[], holes: Hole[]): Library {
  const t: MyTable = { id: '', name: name.trim(), table: table.map((p) => ({ x: p.x, y: p.y })), holes: JSON.parse(JSON.stringify(holes)), saved: new Date().toISOString() };
  const i = lib.tables.findIndex((x) => x.name === t.name);
  const tables = i < 0 ? [...lib.tables, t] : lib.tables.map((x, j) => (j === i ? { ...t, id: x.id } : x));
  return withIds({ ...lib, tables });
}

/** The file a library is exported as. */
export const libraryFile = (lib: Library) => ({ app: 'railplan-library', version: 1, ...lib });
/** Reads an imported file: a library export, or a layout file that carries one. Null if it holds none. */
export function libraryFromFile(d: unknown): Library | null {
  const o = d as Record<string, unknown> | null;
  if (o?.app === 'railplan-library') return cleanLibrary(o);
  if (o?.app === 'modelspoor' && o.library) return cleanLibrary(o.library);
  return null;
}

/** Track pieces in a set, counted. */
export const setSize = (s: MySet) => Object.values(s.pieces).reduce((a, b) => a + b, 0);
