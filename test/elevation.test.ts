import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyse, attach, exitOf, worldConnectors, type Placed } from '../src/layout.ts';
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

test('helling: hooguit 3%, per stuk hooguit 1% verschil, vlak begin en eind, precies op hoogte', () => {
  const links = Array.from({ length: 22 }, () => ({ length: 188.3, curve: false }));
  const h = climb(links, RULES.clearance);
  const g = grades(h, links.map((l) => l.length));
  assert.ok(Math.abs(h.at(-1)! - 75) < 0.01, `eindhoogte ${h.at(-1)}`);
  assert.ok(Math.max(...g) <= 0.03 + 1e-9);
  assert.ok(g[0] <= 0.01 + 1e-9 && g.at(-1)! <= 0.01 + 1e-9);
  for (let i = 1; i < g.length; i++) assert.ok(Math.abs(g[i] - g[i - 1]) <= 0.01 + 1e-9, `sprong bij ${i}`);
});

test('te korte helling haalt de hoogte toch, en wordt dan steiler dan 3%', () => {
  const pieces = chain(straights(6));
  const links = chainOf(pieces, new Set(pieces.map((p) => p.id)))!;
  const up = rampProfile(links, 0, 75);
  assert.ok(Math.abs(up[0]) < 0.01 && Math.abs(up.at(-1)! - 75) < 0.01);
  assert.ok(steepestOf(links, up) > 0.05);
  for (let i = 1; i < up.length; i++) assert.ok(up[i] >= up[i - 1] - 1e-9);
  // omlaag van A naar B is het spiegelbeeld, en gelijke hoogtes geven een vlak stuk
  const down = rampProfile(links, 75, 20);
  assert.ok(Math.abs(down[0] - 75) < 0.01 && Math.abs(down.at(-1)! - 20) < 0.01);
  assert.deepEqual(rampProfile(links, 40, 40), Array(7).fill(40));
  // een enkel stuk: gewoon van de ene naar de andere hoogte
  assert.deepEqual(rampProfile(links.slice(0, 1), 0, 10), [0, 10]);
});

test('viaduct: op, vlak, af, en in een bocht minder steil', () => {
  const pieces = chain([...straights(16), ...Array.from({ length: 6 }, () => ["24130"] as [string]), ...straights(16)], { x: 200, y: 200, heading: 0 });
  const links = chainOf(pieces, new Set(pieces.map((p) => p.id)))!;
  assert.equal(links.length, 38);
  const joints = viaductProfile(links, 0, 75, 0);
  assert.ok(Math.abs(Math.max(...joints) - 75) < 0.01);
  assert.ok(Math.abs(joints[0]) < 0.01 && Math.abs(joints.at(-1)!) < 0.01);
  const g = grades(joints, links.map((l) => l.length));
  links.forEach((l, i) => assert.ok(Math.abs(g[i]) <= (l.curve ? 0.03 * RULES.curveFactor : 0.03) + 1e-9, `stuk ${i}: ${g[i]}`));
  const lifted = applyHeights(pieces, links, joints);
  const s = gradeStats(lifted);
  assert.ok(Math.abs(s.highest - 75) < 0.01 && s.steepest <= 0.03 + 1e-9 && s.piers > 10);
  assert.equal(analyse(lifted, presets.rechthoek(9000, 3000)).steps.size, 0);
  // een viaduct mag ook op verschillende hoogtes beginnen en eindigen
  const skew = viaductProfile(links, 20, 95, 0);
  assert.deepEqual([skew[0], Math.max(...skew), skew.at(-1)].map(Math.round), [20, 95, 0]);
});

test('pijlers wijken uit voor spoor dat eronderdoor loopt', () => {
  const upper = chain(straights(4), { x: 200, y: 500, heading: 0 }).map((p) => ({ ...p, z: { a: 75, b: 75 } }));
  const free = pierSpots(upper);
  assert.equal(free.piers.length, 5);
  assert.ok(free.piers.every((p) => !p.moved));
  // een spoor op de tafel, dwars onder de middelste naad door
  const joint = worldConnectors(upper[1]).find((c) => c.conn === 'b')!;
  const lower = chain(straights(2), { x: joint.x, y: joint.y - 188.3, heading: 90 }, 20);
  const { piers, dropped } = pierSpots([...upper, ...lower]);
  assert.equal(dropped, 0);
  assert.equal(piers.filter((p) => p.moved).length, 1);
  for (const p of piers) assert.ok(Math.abs(p.x - joint.x) > 40, `pijler op x=${p.x} staat op het onderste spoor`);
});

test('kruisend spoor: botsing op gelijke hoogte, brug bij 75 mm, te laag daartussen', () => {
  const table = presets.rechthoek(3000, 3000);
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

test('helling sluit aan op de hoogte van het spoor ervoor, en een losse sprong wordt gemeld', () => {
  const pieces = chain(straights(4));
  const lifted = pieces.map((p, i) => (i === 0 ? { ...p, z: { a: 20, b: 20 } } : p));
  const rest = chainOf(lifted, new Set([2, 3, 4]))!;
  assert.equal(baseHeight(lifted, rest), 20);
  assert.ok(analyse(lifted, presets.rechthoek(3000, 3000)).steps.size > 0);
  assert.equal(chainOf(pieces, new Set([1, 3])), null);
});
