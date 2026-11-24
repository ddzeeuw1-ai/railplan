// Layout proposals for LEGO track. LEGO has one curve (R40, 22.5°, 16 to a circle), one straight
// (16 studs) and switches whose branch, with a curve after it, runs parallel 16 studs over. So a
// layout is a loop of straights and quarter circles (four curves each) round the table, dressed
// with stations, passing loops and sidings set into its straight sides.
import { C_TRACK } from './c-track.ts';
import { insertMotif, type Proposal } from './generator.ts';
import { analyse, attach, exitOf, type Placed, worldConnectors } from './layout.ts';
import { motifTries, shortLoopNote, type Motif } from './motifs.ts';
import { type SceneryItem } from './scenery.ts';
import { bbox, type Hole, type Pt } from './table.ts';

const S = '53401', C = '53400', STEP = 128, R = 320, BED = 64;

/** A rounded rectangle: `a` straights along, `b` straights across, four curves at each corner. */
function loop(a: number, b: number, x0: number, y0: number): Placed[] {
  const seq = [...Array(a).fill(S), ...Array(4).fill(C), ...Array(b).fill(S), ...Array(4).fill(C), ...Array(a).fill(S), ...Array(4).fill(C), ...Array(b).fill(S), ...Array(4).fill(C)];
  const out: Placed[] = [];
  let cur = { x: x0, y: y0, heading: 0 };
  seq.forEach((art, i) => {
    const p = attach(cur, art, 'a', i + 1);
    out.push(p);
    const c = worldConnectors(p).find((k) => k.conn === exitOf(art, 'a'))!;
    cur = { x: c.x, y: c.y, heading: c.heading };
  });
  return out;
}

/** The longest loop that fits, and a few dressed with motifs. */
export function legoProposals(table: Pt[], holes: Hole[], trainLength = 0): Proposal[] {
  const tb = bbox(table), margin = BED / 2 + 16;
  const out: Proposal[] = [];
  const push = (name: string, note: string, pieces: Placed[], scenery: SceneryItem[] = []) => {
    const an = analyse(pieces, table, holes);
    if (an.open.length || an.collisions.size || an.outside.size) return false;
    out.push({ name, note, pieces, length: an.length, counts: an.counts, scenery });
    return true;
  };
  // straights along and across: the loop is 2R + n·128 mm long, centred on the table
  const fit = (span: number) => Math.max(0, Math.floor((span - 2 * margin - 2 * R) / STEP));
  const a0 = fit(tb.w), b0 = fit(tb.h);
  if (tb.w < 2 * R + 2 * margin || tb.h < 2 * R + 2 * margin) return [];
  const sums = Array.from({ length: 16 }, (_, n) => ({ len: n * STEP, combo: Array(n).fill(S) as string[] }));
  const rand = () => 0.5;
  for (const [a, b, label] of [[a0, b0, 'Along the table edge'], [Math.max(0, a0 - 2), 0, 'Oval'], [a0, 0, 'Long oval']] as const) {
    const w = 2 * R + a * STEP, h = 2 * R + b * STEP;
    const x0 = tb.x + (tb.w - w) / 2 + R, y0 = tb.y + (tb.h - h) / 2;
    const base = loop(a, b, x0, y0);
    const name = `${label} (LEGO)`;
    if (!push(name, `A loop of ${a * 2 + b * 2} straights and 16 curves: the largest that fits${b ? '' : ' as an oval'}.`, base)) continue;
    // dressed with motifs set into the straight sides
    const plans: [string, string, string[]][] = [
      ['with station', 'A station with two platforms, where trains stop and pass.', ['lego-station']],
      ['with passing loop', 'A passing loop, so two trains can pass each other.', ['lego-passing-loop']],
      ['with station and siding', 'A station, and a siding to park a train.', ['lego-station', 'lego-siding-left']],
      ['with two passing loops', 'Two passing loops: room for three trains.', ['lego-passing-loop', 'lego-passing-loop']],
    ];
    for (const [suffix, note, ids] of plans) {
      let cur = { pieces: base, scenery: [] as SceneryItem[] }, ok = true;
      const used: Motif[] = [];
      for (const id of ids) {
        let got: ReturnType<typeof insertMotif> = null;
        // stretched to hold the longest train first, then as drawn
        for (const m of motifTries(id, trainLength)) if ((got = insertMotif(cur.pieces, m, table, holes, null, sums, rand, cur.scenery))) { used.push(m); break; }
        if (!got) { ok = false; break; }
        cur = got;
      }
      if (ok) push(`${label} ${suffix} (LEGO)`, note + shortLoopNote(used, trainLength), cur.pieces, cur.scenery);
    }
  }
  return out;
}
export const LEGO_PIECES = [S, C, '53407', '53404', 'lego-buffer'].filter((a) => C_TRACK[a]);
