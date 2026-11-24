import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyse, attach, exitOf, inheritLevel, worldConnectors, type Placed } from '../src/layout.ts';
import { applyHeights, baseHeight, chainOf, climb, gradeStats, pierSpots, rampProfile, steepestOf, viaductProfile, RULES } from '../src/elevation.ts';
import { presets } from '../src/table.ts';

function chain(steps: [string, string?][], start = { x: 200, y: 300, heading: 0 }, id0 = 1): Placed[] {
  const pieces: Placed[] = [];
  let target = start;
  steps.forEach(([article, via = 'a'], i) => {
    const p = attach(target, article, via, id0 + i);
    pieces.push(p);
    target = worldConnectors(p).find((c) => c.conn === exitOf(article, via))!;
  });
  return pieces;
}
const straights = (n: number) => Array.from({ length: n }, () => ['24188'] as [string]);
const grades = (h: number[], len: number[]) => h.slice(1).map((x, i) => (x - h[i]) / len[i]);

test('gradient: at most 3%, at most 1% change per piece, level start and end, exactly at height', () => {
  const links = Array.from({ length: 22 }, () => ({ length: 188.3, curve: false }));
  const h = climb(links, RULES.clearance);
  const g = grades(h, links.map((l) => l.length));
  assert.ok(Math.abs(h.at(-1)! - 75) < 0.01, `eindhoogte ${h.at(-1)}`);
  assert.ok(Math.max(...g) <= 0.03 + 1e-9);
  assert.ok(g[0] <= 0.01 + 1e-9 && g.at(-1)! <= 0.01 + 1e-9);
  for (let i = 1; i < g.length; i++) assert.ok(Math.abs(g[i] - g[i - 1]) <= 0.01 + 1e-9, `step at ${i}`);
});

test('a gradient that is too short still reaches the height, and then gets steeper than 3%', () => {
  const pieces = chain(straights(6));
  const links = chainOf(pieces, new Set(pieces.map((p) => p.id)))!;
  const up = rampProfile(links, 0, 75);
  assert.ok(Math.abs(up[0]) < 0.01 && Math.abs(up.at(-1)! - 75) < 0.01);
  assert.ok(steepestOf(links, up) > 0.05);
  for (let i = 1; i < up.length; i++) assert.ok(up[i] >= up[i - 1] - 1e-9);
  // down from A to B is the mirror image, and equal heights give a level stretch
  const down = rampProfile(links, 75, 20);
  assert.ok(Math.abs(down[0] - 75) < 0.01 && Math.abs(down.at(-1)! - 20) < 0.01);
  assert.deepEqual(rampProfile(links, 40, 40), Array(7).fill(40));
  // a single piece: simply from one height to the other
  assert.deepEqual(rampProfile(links.slice(0, 1), 0, 10), [0, 10]);
});

test('viaduct: up, level, down, and less steep on a curve', () => {
  const pieces = chain([...straights(16), ...Array.from({ length: 6 }, () => ["24130"] as [string]), ...straights(16)], { x: 200, y: 200, heading: 0 });
  const links = chainOf(pieces, new Set(pieces.map((p) => p.id)))!;
  assert.equal(links.length, 38);
  const joints = viaductProfile(links, 0, 75, 0);
  assert.ok(Math.abs(Math.max(...joints) - 75) < 0.01);
  assert.ok(Math.abs(joints[0]) < 0.01 && Math.abs(joints.at(-1)!) < 0.01);
  const g = grades(joints, links.map((l) => l.length));
  links.forEach((l, i) => assert.ok(Math.abs(g[i]) <= (l.curve ? 0.03 * RULES.curveFactor : 0.03) + 1e-9, `piece ${i}: ${g[i]}`));
  const lifted = applyHeights(pieces, links, joints);
  const s = gradeStats(lifted);
  assert.ok(Math.abs(s.highest - 75) < 0.01 && s.steepest <= 0.03 + 1e-9 && s.piers > 10);
  assert.equal(analyse(lifted, presets.rect(9000, 3000)).steps.size, 0);
  // a viaduct may also start and end at different heights
  const skew = viaductProfile(links, 20, 95, 0);
  assert.deepEqual([skew[0], Math.max(...skew), skew.at(-1)!].map(Math.round), [20, 95, 0]);
});

test('piers move aside for track running underneath', () => {
  const upper = chain(straights(4), { x: 200, y: 500, heading: 0 }).map((p) => ({ ...p, z: { a: 75, b: 75 } }));
  const free = pierSpots(upper);
  assert.equal(free.piers.length, 5);
  assert.ok(free.piers.every((p) => !p.moved));
  // a track on the table, crossing under the middle joint
  const joint = worldConnectors(upper[1]).find((c) => c.conn === 'b')!;
  const lower = chain(straights(2), { x: joint.x, y: joint.y - 188.3, heading: 90 }, 20);
  const { piers, dropped } = pierSpots([...upper, ...lower]);
  assert.equal(dropped, 0);
  assert.equal(piers.filter((p) => p.moved).length, 1);
  for (const p of piers) assert.ok(Math.abs(p.x - joint.x) > 40, `pier at x=${p.x} stands on the lower track`);
});

test('crossing track: collision at equal height, bridge at 75 mm, too low in between', () => {
  const table = presets.rect(3000, 3000);
  const lower = chain(straights(3), { x: 500, y: 1000, heading: 0 });
  const upper = chain(straights(3), { x: 780, y: 720, heading: 90 }, 10);
  assert.ok(analyse([...lower, ...upper], table).collisions.size > 0);
  const lift = (z: number) => upper.map((p) => ({ ...p, z: { a: z, b: z } }));
  const bridge = analyse([...lower, ...lift(75)], table);
  assert.deepEqual([bridge.collisions.size, bridge.lowClearance.size], [0, 0]);
  const low = analyse([...lower, ...lift(40)], table);
  assert.ok(low.collisions.size > 0 && low.lowClearance.size > 0);
  assert.ok(analyse([...lower, ...lift(75)], table, [], 105).lowClearance.size > 0);
});

test('a gradient joins the height of the track before it, and a loose step is reported', () => {
  const pieces = chain(straights(4));
  const lifted = pieces.map((p, i) => (i === 0 ? { ...p, z: { a: 20, b: 20 } } : p));
  const rest = chainOf(lifted, new Set([2, 3, 4]))!;
  assert.equal(baseHeight(lifted, rest), 20);
  assert.ok(analyse(lifted, presets.rect(3000, 3000)).steps.size > 0);
  assert.equal(chainOf(pieces, new Set([1, 3])), null);
});

test('track laid on to raised track carries on at its height, on the same embankment or bridge', () => {
  const [a, b] = chain([['24188'], ['24188']]);
  const raised: Placed = { ...a, z: { a: 40, b: 60 }, bank: 'brick', bridge: 'truss' };
  const end = worldConnectors(raised).find((c) => c.conn === 'b')!;
  // a straight and a curve laid on from the raised end, the curve joined only through the straight
  const s = attach(end, '24188', 'a', 10), c = attach(worldConnectors(s).find((k) => k.conn === 'b')!, '24130', 'a', 11);
  const out = inheritLevel([raised, b, s, c], new Set([10, 11]));
  for (const id of [10, 11]) {
    const p = out.find((q) => q.id === id)!;
    assert.deepEqual(Object.values(p.z!), [60, 60]);
    assert.equal(p.bank, 'brick'); assert.equal(p.bridge, 'truss');
  }
  // laid on to track on the table, a new piece stays on the table
  const flat = inheritLevel([a, attach(worldConnectors(a).find((k) => k.conn === 'b')!, '24188', 'a', 12)], new Set([12]));
  assert.equal(flat[1].z, undefined);
});
