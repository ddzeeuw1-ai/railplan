// Ready-made motifs for any track system that names its standard pieces (`roles` in its JSON):
// a passing loop, a two-track station and sidings. The branch of a turnout and its counter-curve
// run parallel to the main track; the straights on the main track are chosen from the system's own
// lengths so that the second turnout meets the branch exactly. A system whose straights cannot
// make that length gets no passing loop or station (the check is in the result, not assumed).
//
// Trix C is Märklin C with other article numbers, so it gets Märklin's own motifs, renumbered.
import { C_TRACK, SYSTEMS } from './c-track.ts';
import { attach, exitOf, worldConnectors } from './layout.ts';
import type { MotifDef } from './motifs.ts';

/** Systems that have hand-made motifs of their own (in motifs.ts). */
const HAND_MADE = new Set(['marklin-c', 'lego']);

/** Article numbers of a Trix C piece for a Märklin C one (24188 → 62188). */
export const toTrix = (article: string) => (/^24\d{3}$/.test(article) ? `62${article.slice(2)}` : article);
/** And back. */
export const fromTrix = (article: string) => (/^62\d{3}$/.test(article) ? `24${article.slice(2)}` : article);

const len = (a: string) => C_TRACK[a].routes[0].length;

/** Up to four of the system's straights that together make `target` mm (within 1 mm), fewest first. */
export function straightsFor(system: string, target: number): string[] | null {
  if (target < -1) return null;
  if (Math.abs(target) <= 1) return [];
  const list = Object.values(SYSTEMS[system].pieces).filter((p) => p.category === 'straight').map((p) => p.article)
    .sort((a, b) => len(b) - len(a));
  let best: string[] | null = null;
  const rec = (from: number, left: number, combo: string[]) => {
    if (Math.abs(left) <= 1) { if (!best || combo.length < best.length) best = combo; return; }
    if (combo.length === 4 || left < 0 || (best && combo.length + 1 >= best.length)) return;
    for (let i = from; i < list.length; i++) rec(i, left - len(list[i]), [...combo, list[i]]);
  };
  rec(0, target, []);
  return best;
}

/** Where the branch of a passing loop meets the main track again, and the main straights between the turnouts. */
function loopFill(system: string, branchStraights: number): string[] | null {
  const r = SYSTEMS[system].roles!;
  const L = r.turnoutLeft!, CC = r.counterCurve!, S = r.straight;
  // the branch: turnout c, counter-curve (back to parallel), straights, counter-curve (towards the main track)
  let cur = { x: 0, y: 0, heading: 0 };
  const lay = (a: string, via = 'a', exit?: string) => {
    const p = attach(cur, a, via, 1);
    cur = worldConnectors(p).find((c) => c.conn === (exit ?? exitOf(a, via)))!;
    return p;
  };
  lay(L, 'a', 'c');
  const cx = cur.x;
  lay(CC, 'b');
  for (let i = 0; i < branchStraights; i++) lay(S);
  lay(CC, 'b');
  // the right turnout, entered at b, has its c (Lt − cx) beyond its b: the main track must reach there
  return straightsFor(system, cur.x - 2 * len(L) + cx);
}

/** Motifs of one system from its roles; [] when it has no turnouts or counter-curve. */
export function roleMotifs(system: string): MotifDef[] {
  const sys = SYSTEMS[system], r = sys.roles;
  if (!r || HAND_MADE.has(system)) return [];
  if (system === 'trix-c') return []; // Märklin's motifs renumbered instead, see allRoleMotifs
  const out: MotifDef[] = [];
  const { straight: S, turnoutLeft: L, turnoutRight: R, counterCurve: CC, buffer: BUF } = r;
  if (!L || !R || !CC) return out;
  const loop = (k: number) => { const fill = loopFill(system, k); return fill ? { k, fill } : null; };
  // the shortest passing loop the system's straights can make, and a longer one for a station
  const short = [1, 2, 0, 3].map(loop).find(Boolean);
  const long = [3, 4, 2, 5].map(loop).find(Boolean);
  if (short) out.push({ id: `${system}-passing-loop`, name: 'Passing loop', category: 'loops', inline: true, system,
    note: 'Two tracks side by side, so trains can pass or wait for each other.',
    steps: [{ a: L, exit: 'b' }, ...short.fill, { a: R, via: 'b', exit: 'a' }, { from: [0, 'c'] }, { a: CC, via: 'b' }, ...Array(short.k).fill(S), { a: CC, via: 'b' }] });
  if (long) {
    // platforms beside the standard straights of both tracks
    const main = long.fill.map((a) => (a === S ? { a, platform: 'right' as const } : a));
    out.push({ id: `${system}-station`, name: 'Through station, 2 tracks', category: 'stations', inline: true, system,
      note: 'A passing loop with a platform beside each track.',
      steps: [{ a: L, exit: 'b' }, ...main, { a: R, via: 'b', exit: 'a' }, { from: [0, 'c'] }, { a: CC, via: 'b' },
        ...Array.from({ length: long.k }, () => ({ a: S, platform: 'left' as const })), { a: CC, via: 'b' }] });
  }
  if (BUF) {
    out.push({ id: `${system}-siding-left`, name: 'Siding, left', category: 'sidings', inline: true, system,
      note: 'A stub track with a buffer stop, to park a train or a few wagons.',
      steps: [{ a: L, exit: 'b' }, { from: [0, 'c'] }, { a: CC, via: 'b' }, S, S, BUF] });
    out.push({ id: `${system}-siding-right`, name: 'Siding, right', category: 'sidings', inline: true, system,
      note: 'A stub track with a buffer stop, to park a train or a few wagons.',
      steps: [{ a: R, exit: 'b' }, { from: [0, 'c'] }, { a: CC, via: 'a' }, S, S, BUF] });
  }
  return out;
}

/** Every system's role motifs, plus Märklin's own motifs renumbered for Trix C. */
export function allRoleMotifs(marklin: MotifDef[]): MotifDef[] {
  const trix = SYSTEMS['trix-c'] ? marklin.filter((m) => !m.system).map((m) => ({
    ...m, id: `trix-${m.id}`, system: 'trix-c',
    note: m.note.replace(/\b24(\d{3})\b/g, '62$1'),
    steps: m.steps.map((s) => (typeof s === 'string' ? toTrix(s) : 'a' in s ? { ...s, a: toTrix(s.a) } : s)),
  })) : [];
  return [...trix, ...Object.keys(SYSTEMS).flatMap(roleMotifs)];
}
