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

test('een rondje over de ovaal eindigt op het beginpunt', () => {
  const net = buildNetwork(oval);
  const start = poseAt(net.routes[0], 0);
  const { head, blocked } = advanceHead(net, { route: 0, s: 0, forward: true }, lap, {});
  const end = poseAt(net.routes[head.route], head.s);
  assert.equal(blocked, false);
  assert.ok(Math.hypot(end.x - start.x, end.y - start.y) < 0.01);
});

test('trein rijdt rond zonder om te keren en blijft op lengte', () => {
  const net = buildNetwork(oval), train = createTrain(net);
  for (let i = 0; i < 500; i++) stepTrain(net, train, 13, {});
  assert.equal(train.reversals, 0);
  const v = vehiclePoses(train);
  assert.equal(v.length, 3);
  assert.ok(Math.hypot(v[0].x - v[2].x, v[0].y - v[2].y) < TRAIN_LENGTH);
});

test('wisselstand bepaalt de tak', () => {
  const pieces = chain([['24188'], ['24611', 'a', 'b'], ['24188']], { x: 0, y: 0, heading: 0 });
  const toe = worldConnectors(pieces[1]).find((c) => c.conn === 'c')!;
  const all = [...pieces, ...chain([['24224', 'b']], toe, 10)];
  const net = buildNetwork(all);
  const straight = advanceHead(net, { route: 0, s: 0, forward: true }, 400, {}).head;
  const branch = advanceHead(net, { route: 0, s: 0, forward: true }, 400, { 2: 1 }).head;
  assert.equal(net.routes[straight.route].piece, 3);
  assert.equal(net.routes[branch.route].piece, 10);
});

test('aan het eind van het spoor keert de trein om', () => {
  const net = buildNetwork(chain([['24360'], ['24360'], ['24360'], ['24977']], { x: 0, y: 0, heading: 0 }));
  const train = createTrain(net);
  for (let i = 0; i < 300; i++) stepTrain(net, train, 10, {});
  assert.ok(train.reversals >= 2);
});

test('generator: voorstellen op 2400 x 1200 sluiten en passen', () => {
  const table = presets.rechthoek(2400, 1200);
  const list = generate(table, null);
  assert.ok(list.length >= 4, `kreeg ${list.length}`);
  assert.ok(list.some((p) => p.name.includes('passing loop')) && list.some((p) => p.name.startsWith('Double oval')));
  for (const p of list) {
    const a = analyse(p.pieces, table);
    assert.deepEqual([a.open.length, a.collisions.size, a.outside.size], [0, 0, 0], p.name);
  }
});

test('generator: met alleen startset C1 blijft elk voorstel binnen de voorraad', () => {
  const stock: Record<string, number> = { '24130': 12, '24188': 2, '24172': 2 };
  const list = generate(presets.rechthoek(2400, 1200), stock);
  assert.ok(list.some((p) => p.name === 'Oval R1'));
  for (const p of list) for (const [a, n] of p.counts) assert.ok(n <= (stock[a] ?? 0), `${p.name}: ${n}x ${a}`);
});

test('generator: L-tafel en te kleine tafel', () => {
  const l = presets.l(2400, 1800);
  for (const p of generate(l, null)) assert.equal(analyse(p.pieces, l).outside.size, 0, p.name);
  assert.ok(generate(l, null).length > 0);
  assert.equal(generate(presets.rechthoek(600, 600), null).length, 0);
});

test('generator: lus volgt een U-tafel en een tafel met gat, dubbelspoor krijgt overloopwissels', () => {
  const u = presets.u(2400, 1200);
  const onU = generate(u, null, [], { seed: 3 });
  const edge = onU.find((p) => p.name === 'Along the table edge');
  assert.ok(edge, 'geen lus langs de rand van de U-tafel');
  assert.ok(edge!.length > 6000);
  for (const p of onU) { const a = analyse(p.pieces, u); assert.deepEqual([a.open.length, a.collisions.size, a.outside.size], [0, 0, 0], p.name); }

  const table = presets.rechthoek(2400, 1400);
  const holes = [{ id: 1, kind: 'circle' as const, x: 1200, y: 700, r: 300 }];
  const list = generate(table, null, holes, { seed: 5 });
  assert.ok(list.length >= 4);
  for (const p of list) { const a = analyse(p.pieces, table, holes); assert.deepEqual([a.open.length, a.collisions.size, a.outside.size], [0, 0, 0], p.name); }
  const double = list.find((p) => p.name.includes('crossovers'));
  assert.ok(double && double.counts.get('24611') === 2 && double.counts.get('24612') === 2);
  assert.ok(list.some((p) => p.name.includes('siding') && p.counts.has('24977')));
});

test('trein samenstellen: lengte volgt uit locomotief en aantal wagens', () => {
  const spec = { ...newTrain(1), loco: 'br89', cars: Array(4).fill('p264') };
  const v = composition(spec);
  assert.equal(v.length, 5);
  const net = buildNetwork(oval), t = createTrain(net, 0, v);
  assert.equal(t.length, 110 + 4 * 264 + 4 * 8);
  assert.equal(composition({ ...spec, loco: 'eigen', customLen: 150, cars: [] })[0].len, 150);
});

test('twee treinen op een ovaal: de achterste wacht en ze raken elkaar niet', () => {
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
  assert.ok(waited > 0, 'de snelle trein heeft nooit hoeven wachten');
  assert.ok(closest > 30, `te dichtbij: ${closest.toFixed(0)} mm`);
});

test('samenstelling wijzigen laat de trein staan waar hij is', () => {
  const net = buildNetwork(oval), t = createTrain(net, 0, composition({ ...newTrain(1), cars: ['g115'] }));
  for (let i = 0; i < 180; i++) stepTrain(net, t, 11, {});
  const before = vehiclePoses(t)[0];
  recompose(net, t, composition({ ...newTrain(1), loco: 'br01', cars: Array(5).fill('p282') }), {});
  const after = vehiclePoses(t);
  // kop op dezelfde plek (het midden van de langere loc ligt iets verder naar achteren)
  assert.ok(Math.hypot(bodyPoints(t)[0].x - before.x, bodyPoints(t)[0].y - before.y) < 120);
  assert.equal(after.length, 6);
  // alle wagens liggen uitgespreid achter de loc, niet op een hoop
  for (let i = 1; i < after.length; i++) assert.ok(Math.hypot(after[i].x - after[i - 1].x, after[i].y - after[i - 1].y) > 200);
  stepTrain(net, t, 50, {});
  assert.equal(t.reversals, 0);
});

test('lange wagen in een bocht: midden naar binnen, uiteinden naar buiten', () => {
  const circle = chain(Array.from({ length: 12 }, () => ['24130'] as [string]), { x: 1200, y: 240, heading: 0 });
  const net = buildNetwork(circle), t = createTrain(net, 0, [{ len: 282, loc: false }]);
  stepTrain(net, t, 600, {});
  const v = vehiclePoses(t)[0], centre = { x: 1200, y: 600 };
  const mid = Math.hypot(v.x - centre.x, v.y - centre.y);
  const a = (v.angle * Math.PI) / 180;
  const end = Math.hypot(v.x + 141 * Math.cos(a) - centre.x, v.y + 141 * Math.sin(a) - centre.y);
  assert.ok(mid < 360 && mid > 340, `midden op ${mid.toFixed(0)}`);
  assert.ok(end > 360 && end < 385, `uiteinde op ${end.toFixed(0)}`);
});

test('eigen treinen gebruiken alleen materieel dat we hebben, elk stuk hooguit eenmaal', () => {
  const use = gearUse(ownedTrains());
  for (const [id, n] of use) assert.ok(n <= (OWNED_GEAR[id] ?? 0), id);
  assert.equal(composition(ownedTrains()[0]).length, 4);
});

test('tweetreinenbaan sluit, botst niet en laat een trein keren', async () => {
  const { twoTrain, generate } = await import('../src/generator.ts');
  for (const outer of [undefined, Array(6).fill(['24224', '24206']).flat()]) {
    const pieces = twoTrain(['24188'], outer);
    const a = analyse(pieces, presets.rechthoek(5000, 3000));
    assert.equal(a.open.length, 0);
    assert.equal(a.collisions.size, 0);
  }
  const first = generate(presets.rechthoek(2400, 1720), null)[0];
  assert.match(first.name, /^Two-train layout/);
  assert.equal(analyse(first.pieces, presets.rechthoek(2400, 1720)).outside.size, 0);
  // vier wissels links, twee rechts: precies wat de wisselverbindingen en de diagonaal vragen
  assert.deepEqual([first.counts.get('24611'), first.counts.get('24612')], [4, 2]);
});
