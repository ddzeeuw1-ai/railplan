// Filling in what you own quickly: a pasted list of article numbers, and whole track sets.
// A list can come from anywhere (typed, a spreadsheet column, a shop's order mail): every line is
// read for an article number the app knows (a track piece, a set, a locomotive or wagon) and a
// count beside it, such as "24188 x 12", "12x 24130", "24611;2" or just "24977" for one.
import sets from '../data/track-sets.json' with { type: 'json' };
import { C_TRACK } from './c-track.ts';
import { LOCOS, WAGONS } from './trains.ts';

export interface TrackSet { id: string; system: string; name: string; source: string; pieces: Record<string, number>; skipped?: string }
export const TRACK_SETS = sets.sets as unknown as TrackSet[];
const ALIASES = sets.aliases as Record<string, string>;

/** Track sets for one track system. */
export const setsFor = (system: string) => TRACK_SETS.filter((s) => s.system === system);

export interface StockFound {
  /** Track pieces per article, to add to the inventory. */
  track: Record<string, number>;
  /** Locomotives and wagons per id (from data/rolling-stock.json), to add to the rolling stock. */
  gear: Record<string, number>;
  /** What each line was read as, for showing before anything is added. */
  lines: { text: string; read: string }[];
  /** Lines with a number the app does not know. */
  unknown: string[];
}

/** Rolling stock by the number in its article ("Märklin 43584" → 43584); a LEGO set number gives every model of that set. */
function gearByNumber(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const m of [...LOCOS, ...WAGONS]) {
    const n = m.article?.match(/\d{4,6}/)?.[0];
    if (n) out.set(n, [...(out.get(n) ?? []), m.id]);
  }
  return out;
}

const add = (to: Record<string, number>, k: string, n: number) => { to[k] = (to[k] ?? 0) + n; };

/** Reads a pasted list. Nothing is changed: the result says what would be added. */
export function readStockList(text: string): StockFound {
  const gearNo = gearByNumber(), found: StockFound = { track: {}, gear: {}, lines: [], unknown: [] };
  const setById = new Map(TRACK_SETS.map((s) => [s.id, s]));
  const known = (n: string) => !!(C_TRACK[n] || ALIASES[n] || setById.has(n) || gearNo.has(n));
  for (const raw of text.split(/\r?\n|[;,](?=\s*[^\d\n]*\d{4,})/)) {
    const line = raw.trim();
    if (!line) continue;
    // numbers on the line, with where they are, so "x12" and "12x" read as counts
    const nums = [...line.matchAll(/\d+/g)].map((m) => ({ v: m[0], at: m.index! }));
    const article = nums.find((n) => known(n.v));
    if (!article) { if (nums.some((n) => n.v.length >= 4)) found.unknown.push(line); continue; }
    // small numbers that are not part of a measurement (188.3 mm, 24.3°, R1)
    const rest = nums.filter((n) => n !== article && n.v.length <= 3 && Number(n.v) > 0
      && !/[.,]\d/.test(line.slice(n.at + n.v.length, n.at + n.v.length + 2)) && !/\d[.,]$/.test(line.slice(0, n.at))
      && !/^\s*(mm|cm|°|%)/i.test(line.slice(n.at + n.v.length)) && !/[a-z]$/i.test(line.slice(0, n.at)));
    // a count: next to an x or ×, else the first small number on the line, else one
    const count = Number((rest.find((n) => /[x×*]\s*$/i.test(line.slice(0, n.at)) || /^\s*[x×*]/i.test(line.slice(n.at + n.v.length))) ?? rest.at(-1))?.v ?? 1);
    const a = ALIASES[article.v] ?? article.v;
    if (C_TRACK[a]) { add(found.track, a, count); found.lines.push({ text: line, read: `${count} × ${a} ${C_TRACK[a].name}` }); }
    else if (setById.has(a)) {
      const s = setById.get(a)!;
      for (const [p, n] of Object.entries(s.pieces)) add(found.track, p, n * count);
      found.lines.push({ text: line, read: `${count} × ${s.name} (${Object.values(s.pieces).reduce((x, y) => x + y, 0)} pieces${s.skipped ? `; not counted: ${s.skipped}` : ''})` });
    } else {
      const ids = gearNo.get(a)!;
      for (const id of ids) add(found.gear, id, count);
      const names = ids.map((id) => [...LOCOS, ...WAGONS].find((m) => m.id === id)!.name);
      found.lines.push({ text: line, read: `${count} × ${names.join(' + ')}` });
    }
  }
  return found;
}

/** Adds what was found to a stock (track or rolling stock), and returns the new stock. */
export const addStock = (stock: Record<string, number>, more: Record<string, number>) => {
  const out = { ...stock };
  for (const [k, n] of Object.entries(more)) out[k] = (out[k] ?? 0) + n;
  return out;
};
