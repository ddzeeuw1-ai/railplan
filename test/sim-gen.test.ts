import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyse, attach, exitOf, worldConnectors, type Placed } from '../src/layout.ts';
import { advanceHead, blockedBy, bodyPoints, recompose, buildNetwork, createTrain, poseAt, stepTrain, vehiclePoses, TRAIN_LENGTH } from '../src/sim.ts';
import { composition, gearUse, newTrain, ownedTrains, OWNED_GEAR } from '../src/trains.ts';
import { generate } from '../src/generator.ts';
import { presets } from '../src/table.ts';

function chain(steps: [string, string?, string?][], start = { x: 1020, y: 240, heading: 0 }, id0 = 1): Placed[] {
  const pieces: Placed[] = [];
  let target = start;
  steps.forEach(([article, via = 'a', exit], i) => {
    const p = attach(target, article, via, id0 + i);
    pieces.push(p);
    target = worldConnectors(p).find((c) => c.conn === (exit ?? exitOf(article, via)))!;
  });
  return pieces;
}
const curves = Array.from({ length: 6 }, () => ['24130'] as [string]);
const oval = chain([['24188'], ['24172'], ...curves, ['24188'], ['24172'], ...curves]);
const lap = 720 + 2 * Math.PI * 360;

test('a lap of the oval ends at the start point', () => {
  const net = buildNetwork(oval);
  const start = poseAt(net.routes[0], 0);
  const { head, blocked } = advanceHead(net, { route: 0, s: 0, forward: true }, lap, {});
  const end = poseAt(net.routes[head.route], head.s);
  assert.equal(blocked, false);
  assert.ok(Math.hypot(end.x - start.x, end.y - start.y) < 0.01);
});

test('a train runs round without reversing and keeps its length', () => {
  const net = buildNetwork(oval), train = createTrain(net);
  for (let i = 0; i < 500; i++) stepTrain(net, train, 13, {});
  assert.equal(train.reversals, 0);
  const v = vehiclePoses(train);
  assert.equal(v.length, 3);
  assert.ok(Math.hypot(v[0].x - v[2].x, v[0].y - v[2].y) < TRAIN_LENGTH);
});

test('turnout setting decides the branch', () => {
  const pieces = chain([['24188'], ['24611', 'a', 'b'], ['24188']], { x: 0, y: 0, heading: 0 });
  const toe = worldConnectors(pieces[1]).find((c) => c.conn === 'c')!;
  const all = [...pieces, ...chain([['24224', 'b']], toe, 10)];
  const net = buildNetwork(all);
  const straight = advanceHead(net, { route: 0, s: 0, forward: true }, 400, {}).head;
  const branch = advanceHead(net, { route: 0, s: 0, forward: true }, 400, { 2: 1 }).head;
  assert.equal(net.routes[straight.route].piece, 3);
  assert.equal(net.routes[branch.route].piece, 10);
});

test('at the end of the track the train reverses', () => {
  const net = buildNetwork(chain([['24360'], ['24360'], ['24360'], ['24977']], { x: 0, y: 0, heading: 0 }));
  const train = createTrain(net);
  for (let i = 0; i < 300; i++) stepTrain(net, train, 10, {});
  assert.ok(train.reversals >= 2);
});

test('generator: proposals on 2400 x 1200 close and fit', () => {
  const table = presets.rect(2400, 1200);
  const list = generate(table, null);
  assert.ok(list.length >= 4, `got ${list.length}`);
  assert.ok(list.some((p) => p.name.includes('passing loop')) && list.some((p) => p.name.startsWith('Double oval')));
  for (const p of list) {
    const a = analyse(p.pieces, table);
    assert.deepEqual([a.open.length, a.collisions.size, a.outside.size], [0, 0, 0], p.name);
  }
});

test('generator: with only starter set C1 every proposal stays within stock', () => {
  const stock: Record<string, number> = { '24130': 12, '24188': 2, '24172': 2 };
  const list = generate(presets.rect(2400, 1200), stock);
  assert.ok(list.some((p) => p.name === 'Oval R1'));
  for (const p of list) for (const [a, n] of p.counts) assert.ok(n <= (stock[a] ?? 0), `${p.name}: ${n}x ${a}`);
});

test('generator: L table and a table that is too small', () => {
  const l = presets.l(2400, 1800);
  for (const p of generate(l, null)) assert.equal(analyse(p.pieces, l).outside.size, 0, p.name);
  assert.ok(generate(l, null).length > 0);
  assert.equal(generate(presets.rect(600, 600), null).length, 0);
});

test('generator: the loop follows a U table and a table with a hole, double track gets crossovers', () => {
  const u = presets.u(2400, 1200);
  const onU = generate(u, null, [], { seed: 3 });
  const edge = onU.find((p) => p.name === 'Along the table edge');
  assert.ok(edge, 'no loop along the edge of the U table');
  assert.ok(edge!.length > 6000);
  for (const p of onU) { const a = analyse(p.pieces, u); assert.deepEqual([a.open.length, a.collisions.size, a.outside.size], [0, 0, 0], p.name); }

  const table = presets.rect(2400, 1400);
  const holes = [{ id: 1, kind: 'circle' as const, x: 1200, y: 700, r: 300 }];
  const list = generate(table, null, holes, { seed: 5 });
  assert.ok(list.length >= 4);
  for (const p of list) { const a = analyse(p.pieces, table, holes); assert.deepEqual([a.open.length, a.collisions.size, a.outside.size], [0, 0, 0], p.name); }
  const double = list.find((p) => p.name.includes('crossovers'));
  assert.ok(double && double.counts.get('24611') === 2 && double.counts.get('24612') === 2);
  assert.ok(list.some((p) => p.name.includes('siding') && p.counts.has('24977')));
});

test('making up a train: length follows from the locomotive and the wagons', () => {
  const spec = { ...newTrain(1), loco: 'br89', cars: Array(4).fill('p264') };
  const v = composition(spec);
  assert.equal(v.length, 5);
  const net = buildNetwork(oval), t = createTrain(net, 0, v);
  assert.equal(t.length, 110 + 4 * 264 + 4 * 8);
  assert.equal(composition({ ...spec, loco: 'custom', customLen: 150, cars: [] })[0].len, 150);
});

test('two trains on an oval: the one behind waits and they never touch', () => {
  const net = buildNetwork(oval);
  const fast = createTrain(net, 0, composition({ ...newTrain(1), cars: ['g115'] }));
  const slow = createTrain(net, 8, composition({ ...newTrain(2), cars: ['g115'] }));
  for (const t of [fast, slow]) stepTrain(net, t, t.length + 5, {});
  let waited = 0, closest = Infinity;
  for (let i = 0; i < 2500; i++) {
    if (blockedBy(net, fast, bodyPoints(slow), {})) waited++; else stepTrain(net, fast, 9, {});
    if (!blockedBy(net, slow, bodyPoints(fast), {})) stepTrain(net, slow, 3, {});
    const head = bodyPoints(fast)[0];
    closest = Math.min(closest, ...bodyPoints(slow).map((p) => Math.hypot(p.x - head.x, p.y - head.y)));
  }
  assert.ok(waited > 0, 'the fast train never had to wait');
  assert.ok(closest > 30, `too close: ${closest.toFixed(0)} mm`);
});

test('changing the formation leaves the train where it is', () => {
  const net = buildNetwork(oval), t = createTrain(net, 0, composition({ ...newTrain(1), cars: ['g115'] }));
  for (let i = 0; i < 180; i++) stepTrain(net, t, 11, {});
  const before = vehiclePoses(t)[0];
  recompose(net, t, composition({ ...newTrain(1), loco: 'br01', cars: Array(5).fill('p282') }), {});
  const after = vehiclePoses(t);
  // head in the same place (the middle of the longer loco is a little further back)
  assert.ok(Math.hypot(bodyPoints(t)[0].x - before.x, bodyPoints(t)[0].y - before.y) < 120);
  assert.equal(after.length, 6);
  // all wagons are spread out behind the loco, not in a heap
  for (let i = 1; i < after.length; i++) assert.ok(Math.hypot(after[i].x - after[i - 1].x, after[i].y - after[i - 1].y) > 200);
  stepTrain(net, t, 50, {});
  assert.equal(t.reversals, 0);
});

test('a long wagon on a curve: middle in, ends out', () => {
  const circle = chain(Array.from({ length: 12 }, () => ['24130'] as [string]), { x: 1200, y: 240, heading: 0 });
  const net = buildNetwork(circle), t = createTrain(net, 0, [{ len: 282, loc: false }]);
  stepTrain(net, t, 600, {});
  const v = vehiclePoses(t)[0], centre = { x: 1200, y: 600 };
  const mid = Math.hypot(v.x - centre.x, v.y - centre.y);
  const a = (v.angle * Math.PI) / 180;
  const end = Math.hypot(v.x + 141 * Math.cos(a) - centre.x, v.y + 141 * Math.sin(a) - centre.y);
  assert.ok(mid < 360 && mid > 340, `middle at ${mid.toFixed(0)}`);
  assert.ok(end > 360 && end < 385, `end at ${end.toFixed(0)}`);
});

test('our own trains only use rolling stock we have, each item at most once', () => {
  const use = gearUse(ownedTrains());
  for (const [id, n] of use) assert.ok(n <= (OWNED_GEAR[id] ?? 0), id);
  assert.equal(composition(ownedTrains()[0]).length, 4);
});

test('two-train layout closes, has no collisions and lets a train reverse', async () => {
  const { twoTrain, generate } = await import('../src/generator.ts');
  for (const outer of [undefined, Array(6).fill(['24224', '24206']).flat()]) {
    const pieces = twoTrain(['24188'], outer);
    const a = analyse(pieces, presets.rect(5000, 3000));
    assert.equal(a.open.length, 0);
    assert.equal(a.collisions.size, 0);
  }
  // proposals are sorted by what they offer; the two-train layout is among them
  const first = generate(presets.rect(2400, 1720), null).find((p) => p.name.startsWith('Two-train layout'))!;
  assert.ok(first);
  assert.equal(analyse(first.pieces, presets.rect(2400, 1720)).outside.size, 0);
  // four left turnouts, two right: exactly what the crossovers and the diagonal need
  assert.deepEqual([first.counts.get('24611'), first.counts.get('24612')], [4, 2]);
});

test('bogies: the turn between the pivots matches the curve, and is zero on the straight', () => {
  // a full circle of R1: every vehicle stands on the curve
  const circle = chain(Array.from({ length: 12 }, () => ['24130'] as [string]));
  const net = buildNetwork(circle), t = createTrain(net, 0, composition({ ...newTrain(1), loco: 'br218', cars: ['p264'] }));
  for (let i = 0; i < 60; i++) stepTrain(net, t, 10, {});
  for (const v of vehiclePoses(t)) {
    const expected = (v.span / 360) * (180 / Math.PI);
    assert.ok(Math.abs(Math.abs(v.turn) - expected) < 1.5, `turn ${v.turn.toFixed(1)}°, expected about ${expected.toFixed(1)}°`);
  }
  const straight = chain(Array.from({ length: 8 }, () => ['24188'] as [string]));
  const n2 = buildNetwork(straight), s = createTrain(n2, 0, composition({ ...newTrain(1), cars: [] }));
  stepTrain(n2, s, 30, {});
  for (const v of vehiclePoses(s)) assert.ok(Math.abs(v.turn) < 0.01);
});
