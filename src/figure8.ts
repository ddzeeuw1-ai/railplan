// Figure eights: a loop that crosses itself, either on the level through a 24.3° crossing, or
// with one track over the other on a viaduct (the line climbing all the way round one half and
// coming down round the other, so the gradient stays gentle).
//
// The crossing's two tracks meet at 24.3°. Leaving it to the right, the line turns left by
// 180° + 24.3° and comes back into the crossing on its other track; the left half is the same
// turned through 180° about the crossing. Each half is: straights, a 90° curve, straights, a
// 114.3° curve (with the 24.3° piece), straights. The first two straights are solved exactly
// from the third; the third is tried over every length the straight pieces can make.
import { SYSTEM, C_TRACK } from './c-track.ts';
import { applyHeights, gradeStats, type Link, rampProfile, RULES } from './elevation.ts';
import { analyse, attach, exitOf, type Placed, worldConnectors } from './layout.ts';
import { bbox, type Hole, type Pt } from './table.ts';

type Stock = Record<string, number> | null;
type Pose = { x: number; y: number; heading: number };
export interface Eight { name: string; note: string; pieces: Placed[]; viaduct: boolean }

const STRAIGHTS = Object.values(SYSTEM.pieces).filter((p) => p.category === 'straight').map((p) => ({ a: p.article, len: p.routes[0].length }));
const CROSS_ANGLE = 24.3;
/** Radii to try: the 30° curve of each, with the 24.3° piece (R2) to make up the angle. */
const CURVES = ['24230', '24330', '24430', '24130'];

/** Every length 0–4 straight pieces can make (from stock, if given). */
function sums(stock: Stock): { len: number; combo: string[] }[] {
  const avail = STRAIGHTS.filter((x) => !stock || (stock[x.a] ?? 0) > 0);
  const out: { len: number; combo: string[] }[] = [{ len: 0, combo: [] }];
  const rec = (from: number, len: number, combo: string[]) => {
    if (combo.length) out.push({ len, combo });
    if (combo.length === 4) return;
    for (let i = from; i < avail.length; i++) rec(i, len + avail[i].len, [...combo, avail[i].a]);
  };
  rec(0, 0, []);
  return out;
}
/** Lays a run of pieces from a pose; returns the pieces and the end pose. */
function lay(start: Pose, steps: string[], id0: number): { pieces: Placed[]; end: Pose; links: Link[] } {
  const pieces: Placed[] = [], links: Link[] = [];
  let cur = start;
  steps.forEach((art, i) => {
    const via = 'a', p = attach(cur, art, via, id0 + i), exit = exitOf(art, via)!;
    pieces.push(p);
    links.push({ id: p.id, entry: via, exit, length: C_TRACK[art].routes[0].length, curve: C_TRACK[art].category === 'curve' });
    const c = worldConnectors(p).find((x) => x.conn === exit)!;
    cur = { x: c.x, y: c.y, heading: c.heading };
  });
  return { pieces, end: cur, links };
}
const rotate180 = (p: Placed, cx: number, cy: number): Placed => ({ ...p, x: 2 * cx - p.x, y: 2 * cy - p.y, rot: (p.rot + 180) % 360 });
const turnPlaced = (p: Placed, a: number, cx: number, cy: number, dx: number, dy: number): Placed => {
  const r = (a * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), x = p.x - cx, y = p.y - cy;
  return { ...p, x: cx + c * x - s * y + dx, y: cy + s * x + c * y + dy, rot: (p.rot + a + 360) % 360 };
};

interface Plan {
  viaduct: boolean;
  /** crossing angle (degrees) */
  theta: number;
  /** the level crossing piece, or none: two straights crossing in plan, one above the other */
  crossing?: string;
  /** the second curved stretch: 90° + theta */
  second: (curve: string) => string[];
}
const PLANS: Plan[] = [
  { viaduct: false, theta: 48.6, crossing: '24649', second: (c) => [c, c, c, '24224', '24224'] },
  { viaduct: false, theta: 24.3, crossing: '24640', second: (c) => [c, c, c, '24224'] },
  { viaduct: true, theta: 90, second: (c) => [c, c, c, c, c, c] },
  { viaduct: true, theta: 60, second: (c) => [c, c, c, c, c] },
];

/** Figure eights that fit the table, on the level and over a viaduct. */
export function figureEights(table: Pt[], holes: Hole[], stock: Stock, wantViaduct = true): Eight[] {
  const out: Eight[] = [];
  const S = sums(stock).sort((p, q) => p.len - q.len), has = (a: string, n: number) => !stock || (stock[a] ?? 0) >= n;
  const bb = bbox(table), centre = { x: bb.x + bb.w / 2, y: bb.y + bb.h / 2 };
  for (const plan of PLANS) {
    if (plan.viaduct && !wantViaduct) continue;
    if (plan.crossing && !has(plan.crossing, 1)) continue;
    if (!plan.crossing && !has('24188', 2)) continue;
    for (const curve of CURVES) {
      const second = plan.second(curve), per = [curve, curve, curve, ...second];
      const need = new Map<string, number>();
      for (const a of per) need.set(a, (need.get(a) ?? 0) + 2);
      if ([...need].some(([a, n]) => !has(a, n))) continue;
      // the crossing, centred on the origin; its first track along the x axis
      const L = plan.crossing ? C_TRACK[plan.crossing].routes[0].length : 188.3, t = (plan.theta * Math.PI) / 180;
      const b = { x: L / 2, y: 0 }, d = { x: (L / 2) * Math.cos(t), y: (L / 2) * Math.sin(t) };
      const A = lay({ x: 0, y: 0, heading: 0 }, [curve, curve, curve], 0).end;
      const B = lay({ x: 0, y: 0, heading: 0 }, second, 0).end;
      const h1 = ((90 + B.heading) * Math.PI) / 180, e1 = { x: Math.cos(h1), y: Math.sin(h1) };
      let done = false;
      for (const mid of S) {
        // b + s1·(1,0) + A + mid·(0,1) + B turned 90° + s2·e1 = d
        const rx = d.x - b.x - A.x + B.y, ry = d.y - b.y - A.y - mid.len - B.x;
        const s1 = rx - (ry * e1.x) / e1.y, s2 = ry / e1.y;
        if (s1 < -0.01 || s2 < -0.01) continue;
        const f1 = S.find((x) => Math.abs(x.len - s1) < 0.35), f2 = f1 && S.find((x) => Math.abs(x.len - s2) < 0.35);
        if (!f1 || !f2) continue;
        // the right half, from the crossing's right end round to the end of its other track
        const steps = [...f1.combo, curve, curve, curve, ...mid.combo, ...second, ...f2.combo];
        const half = lay({ x: b.x, y: b.y, heading: 0 }, steps, 10);
        if (Math.hypot(half.end.x - d.x, half.end.y - d.y) > 0.6) continue;
        const left = half.pieces.map((p, i) => ({ ...rotate180(p, 0, 0), id: 100 + i }));
        let middle: Placed[];
        if (plan.crossing) middle = [attach({ x: -L / 2, y: 0, heading: 0 }, plan.crossing, 'a', 1)];
        else middle = [attach({ x: -L / 2, y: 0, heading: 0 }, '24188', 'a', 1), attach({ x: -d.x, y: -d.y, heading: plan.theta }, '24188', 'a', 2)];
        let pieces = [...middle, ...half.pieces, ...left];
        // too big for the table whichever way round: longer ones will be too
        // the eight's long axis runs between the two tracks of the crossing: measure along it
        const base = -plan.theta / 2;
        const cs = pieces.map((p) => turnPlaced(p, base, 0, 0, 0, 0)).flatMap(worldConnectors), w = Math.max(...cs.map((c) => c.x)) - Math.min(...cs.map((c) => c.x)) + 120, hh = Math.max(...cs.map((c) => c.y)) - Math.min(...cs.map((c) => c.y)) + 120;
        const fits = (w <= bb.w && hh <= bb.h) || (w <= bb.h && hh <= bb.w);
        if (Math.min(w, hh) > Math.max(bb.w, bb.h)) break;
        if (!fits) continue;
        if (plan.viaduct) {
          const v = raise(pieces, half.links, left.map((p) => p.id), STEEP);
          if (!v) continue; // too steep: try a longer one
          pieces = v;
        }
        // put it on the table: centred, turned to fit
        for (const angle of (w <= bb.w && hh <= bb.h ? [0, 180] : [90, 270]).map((x) => x + base)) {
          const placed = pieces.map((p) => turnPlaced(p, angle, 0, 0, centre.x, centre.y));
          const an = analyse(placed, table, holes);
          const clash = [...an.collisions].filter((id) => !an.lowClearance.has(id)).length;
          if (an.open.length || clash || an.lowClearance.size || an.outside.size) continue;
          if (stock && [...an.counts].some(([a, n]) => (stock[a] ?? 0) < n)) continue;
          const radius = `R${['24130', '24230', '24330', '24430'].indexOf(curve) + 1}`;
          out.push(plan.viaduct
            ? { name: `Figure eight over a viaduct ${radius}`, note: `One track passes over the other on a viaduct, ${CLEAR} mm higher. The line climbs all the way round one half and comes down round the other (steepest grade ${(gradeStats(placed).steepest * 100).toFixed(1)}%${gradeStats(placed).steepest > RULES.maxGrade + 0.002 ? ': steeper than the 3% Märklin recommends, so for short trains' : ''}).`, pieces: placed, viaduct: true }
            : { name: `Figure eight ${radius}`, note: `The line crosses itself on the level, through a ${plan.theta}° crossing (${plan.crossing}): one train runs round it endlessly, through the crossing twice per lap.`, pieces: placed, viaduct: false });
          // a level eight: the first that fits; over a viaduct: go on until the grade is gentle enough
          done = !plan.viaduct || gradeStats(placed).steepest <= RULES.maxGrade + 0.002;
          break;
        }
        if (done) break;
      }
    }
  }
  // one of each name: the gentlest, then the smallest that fits
  const rank = (e: Eight) => Math.max(RULES.maxGrade, gradeStats(e.pieces).steepest) * 1e4 + e.pieces.length;
  const best = new Map<string, Eight>();
  for (const e of out) if (!best.has(e.name) || rank(best.get(e.name)!) > rank(e)) best.set(e.name, e);
  return [...best.values()];
}

/** Steepest grade accepted on a viaduct: Märklin's limit for short trains is 5%, ordinary trains 3%. */
const STEEP = 0.045;
/** Clearance under the viaduct: enough for trains without overhead wire, and a little more. */
const CLEAR = RULES.clearance + 5;

/** Heights for the viaduct: both halves rise from the low straight (id 1) to the high one (id 2). */
function raise(pieces: Placed[], halfLinks: Link[], leftIds: number[], maxGrade: number): Placed[] | null {
  const joints = rampProfile(halfLinks, 0, CLEAR, RULES.maxGrade);
  let out = applyHeights(pieces, halfLinks, joints);
  out = applyHeights(out, halfLinks.map((l, i) => ({ ...l, id: leftIds[i] })), joints);
  out = out.map((p) => (p.id === 2 ? { ...p, z: { a: CLEAR, b: CLEAR } } : p));
  return gradeStats(out).steepest > maxGrade + 0.002 ? null : out;
}
export { CROSS_ANGLE };
