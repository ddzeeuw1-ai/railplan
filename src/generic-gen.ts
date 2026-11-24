// Layout proposals for a track system described only by its data (Märklin K, Roco geoLINE,
// PIKO A …): loops of the system's standard straight and curve round the table, the largest
// that fits, dressed with the motifs made from its roles (passing loops, a station, sidings).
// Märklin C has its own, richer generator; LEGO has lego-gen.ts; Trix C borrows Märklin's.
import { C_TRACK, SYSTEMS } from './c-track.ts';
import { type Proposal } from './generator.ts';
import { analyse, attach, exitOf, type Placed, worldConnectors } from './layout.ts';
import { motifById, motifFitting, placeMotif, shortLoopNote, type Motif } from './motifs.ts';
import { type SceneryItem } from './scenery.ts';
import { bbox, type Hole, type Pt } from './table.ts';

const len = (a: string) => C_TRACK[a].routes[0].length;

type Pose = { x: number; y: number; heading: number };
/** One side of the loop: straights and motifs, then a quarter circle. */
type Item = string | Motif;

/** Lays a loop of sides from (x0, y0) heading along +x, each side followed by `q` curves. */
function lay(sides: Item[][], C: string, q: number, x0: number, y0: number): { pieces: Placed[]; scenery: SceneryItem[] } {
  const pieces: Placed[] = [], scenery: SceneryItem[] = [];
  let cur: Pose = { x: x0, y: y0, heading: 0 };
  const put = (art: string) => {
    const p = attach(cur, art, 'a', pieces.length + 1);
    pieces.push(p);
    const c = worldConnectors(p).find((k) => k.conn === exitOf(art, 'a'))!;
    cur = { x: c.x, y: c.y, heading: c.heading };
  };
  for (const side of sides) {
    for (const it of side) {
      if (typeof it === 'string') { put(it); continue; }
      // a motif runs on from here: its entry at the current end, its through exit `span` further on
      const placed = placeMotif(it, 0, cur, pieces.length + 1);
      pieces.push(...placed.pieces);
      scenery.push(...placed.scenery.map((q, i) => ({ ...q, id: scenery.length + i + 1 })));
      const h = (cur.heading * Math.PI) / 180;
      cur = { x: cur.x + Math.cos(h) * it.span, y: cur.y + Math.sin(h) * it.span, heading: cur.heading };
    }
    for (let i = 0; i < q; i++) put(C);
  }
  return { pieces, scenery };
}

/** Lengths that up to three of the system's straights make. */
function smallSums(system: string) {
  const straights = Object.values(SYSTEMS[system].pieces).filter((p) => p.category === 'straight').map((p) => p.article);
  const out: { len: number; combo: string[] }[] = [{ len: 0, combo: [] }];
  const rec = (from: number, l: number, combo: string[]) => {
    if (combo.length) out.push({ len: l, combo });
    if (combo.length === 3) return;
    for (let i = from; i < straights.length; i++) rec(i, l + len(straights[i]), [...combo, straights[i]]);
  };
  rec(0, 0, []);
  return out;
}
/** Straights that make `target` mm (within 1 mm): standard straights plus up to three others, fewest pieces first. */
function fill(S: string, sums: { len: number; combo: string[] }[], target: number): string[] | null {
  let best: string[] | null = null;
  const step = len(S);
  for (let n = 0; n * step <= target + 1; n++) for (const x of sums) {
    if (Math.abs(n * step + x.len - target) > 1) continue;
    const combo = [...Array(n).fill(S), ...x.combo];
    if (!best || combo.length < best.length) best = combo;
  }
  return best;
}

export function genericProposals(system: string, table: Pt[], holes: Hole[], trainLength = 0): Proposal[] {
  const sys = SYSTEMS[system], roles = sys?.roles;
  if (!roles) return [];
  const S = roles.straight, C = roles.curve, arc = C_TRACK[C].routes[0].segments[0];
  if (arc.kind !== 'arc' || Math.abs(90 / arc.angle - Math.round(90 / arc.angle)) > 1e-6) return [];
  const R = arc.radius, q = Math.round(90 / arc.angle), STEP = len(S);
  const tb = bbox(table), margin = sys.roadbed.width / 2 + 16;
  const out: Proposal[] = [];
  const push = (name: string, note: string, pieces: Placed[], scenery: SceneryItem[] = []) => {
    const an = analyse(pieces, table, holes);
    if (an.open.length || an.collisions.size || an.outside.size) return false;
    out.push({ name, note, pieces, length: an.length, counts: an.counts, scenery });
    return true;
  };
  if (tb.w < 2 * R + 2 * margin || tb.h < 2 * R + 2 * margin) return [];
  const fit = (span: number) => Math.max(0, Math.floor((span - 2 * margin - 2 * R) / STEP));
  const a0 = fit(tb.w), b0 = fit(tb.h);
  const sums = smallSums(system);
  const tag = sys.name;
  const id = (m: string) => `${system}-${m}`;
  for (const [a, b, label] of [[a0, b0, 'Along the table edge'], [Math.max(0, a0 - 2), 0, 'Oval'], [a0, 0, 'Long oval']] as const) {
    const w = 2 * R + a * STEP, h = 2 * R + b * STEP;
    const x0 = tb.x + (tb.w - w) / 2 + R, y0 = tb.y + (tb.h - h) / 2;
    const along = Array(a).fill(S) as string[], across = Array(b).fill(S) as string[];
    const base = lay([along, across, along, across], C, q, x0, y0).pieces;
    if (!push(`${label} (${tag})`, `A loop of ${a * 2 + b * 2} straights and ${4 * q} curves: the largest that fits${b ? '' : ' as an oval'}.`, base)) continue;
    // dressed: motifs on the long sides (the near side first, then the far side), both sides as
    // long as each other so the loop still closes; their branches lie inside the loop
    const plans: [string, string, string[], string[]][] = [
      ['with station', 'A station with two platforms, where trains stop and pass.', [id('station')], []],
      ['with passing loop', 'A passing loop, so two trains can pass each other.', [id('passing-loop')], []],
      ['with station and siding', 'A station, and a siding to park a train.', [id('station')], [id('siding-left')]],
      ['with two passing loops', 'Two passing loops: room for three trains.', [id('passing-loop')], [id('passing-loop')]],
      ['with station and sidings', 'A station, and sidings to park trains and wagons.', [id('station'), id('siding-left')], [id('siding-left')]],
    ];
    for (const [suffix, note, near, far] of plans) {
      const ms = [...near, ...far].map(motifById);
      if (ms.some((m) => !m)) continue;
      // loops stretched to hold the longest train first, then as drawn
      let sides: [Item[], Item[]] | null = null, used: Motif[] = [];
      for (const pick of [(i: string) => motifFitting(i, trainLength)!, (i: string) => motifById(i)!]) {
        const spanOf = (ids: string[]) => ids.reduce((t, i) => t + pick(i).span, 0);
        const s1 = spanOf(near), s2 = spanOf(far), top = a * STEP;
        // the longest common side length both sides can be filled to
        for (let T = top; T >= Math.max(s1, s2) && !sides; T -= 2) {
          const f1 = fill(S, sums, T - s1), f2 = fill(S, sums, T - s2);
          if (!f1 || !f2) continue;
          // motifs in the middle of the side, straights either side
          const split = (ids: string[], f: string[]): Item[] => { const k = Math.floor(f.length / 2); return [...f.slice(0, k), ...ids.map(pick), ...f.slice(k)]; };
          sides = [split(near, f1), split(far, f2)];
        }
        if (sides) { used = [...near, ...far].map(pick); break; }
      }
      if (!sides) continue;
      const built = lay([sides[0], across, sides[1], across], C, q, x0, y0);
      push(`${label} ${suffix} (${tag})`, note + shortLoopNote(used, trainLength), built.pieces, built.scenery);
    }
  }
  return out;
}
