import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attach, exitOf, worldConnectors, type Placed } from '../src/layout.ts';
import { bodyPoints, buildNetwork, createTrain, lengthOf, stepTrain } from '../src/sim.ts';
import { buildBlocks, findPath, underTrain } from '../src/blocks.ts';
import { Dispatcher } from '../src/auto.ts';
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
const oval = chain([['24188'], ['24188'], ['24188'], ['24188'], ...curves, ['24188'], ['24188'], ['24188'], ['24188'], ...curves]);
const VEH = [{ len: 190, loc: true }, { len: 140, loc: false }];

test('a plain oval is one block, cut by signals and by automatic blocks', () => {
  const net = buildNetwork(oval);
  assert.equal(buildBlocks(oval, net).sections.length, 1);
  const two = buildBlocks(oval, net, { signals: [{ piece: 1, conn: 'a' }, { piece: 11, conn: 'a' }] });
  assert.equal(two.sections.length, 2);
  const auto = buildBlocks(oval, net, { split: 600 });
  assert.ok(auto.sections.length >= 4);
  // every piece in exactly one section, and the lengths add up
  const total = buildBlocks(oval, net).sections[0].length;
  assert.ok(Math.abs(auto.sections.reduce((s, x) => s + x.length, 0) - total) < 0.01);
  assert.equal(auto.of.size, oval.length);
});

test('turnouts are sections of their own; platforms and buffers make stops', () => {
  const p = generate(presets.rect(2400, 1200), null, [], { seed: 7, wishes: ['station', 'sidings'] }).find((x) => x.name.includes('station') && x.name.includes('sidings'))!;
  const net = buildNetwork(p.pieces), b = buildBlocks(p.pieces, net, { scenery: p.scenery });
  const turnouts = p.pieces.filter((x) => x.article === '24611' || x.article === '24612').length;
  assert.equal(b.sections.filter((s) => s.points).length, turnouts);
  assert.ok(b.sections.some((s) => s.stop === 'station'));
  assert.ok(b.sections.some((s) => s.stop === 'siding'));
});

test('a path runs to the nearest free block and sets the turnouts it needs', () => {
  const net = buildNetwork(oval), b = buildBlocks(oval, net, { split: 600 });
  const t = createTrain(net, 0, VEH); stepTrain(net, t, t.length + 5, {});
  const mine = underTrain(net, b, t);
  const path = findPath(net, b, t.head, () => true, (s) => !mine.has(s))!;
  assert.ok(path && path.length > 0);
  assert.ok(!mine.has(path.target));
  assert.equal(path.sections[path.sections.length - 1], path.target);
});

test('automatic running: several trains for ten minutes without collision or deadlock', () => {
  const table = presets.rect(2400, 1200);
  const props = generate(table, null, [], { seed: 7, wishes: ['station', 'sidings'] }).slice(0, 4);
  assert.ok(props.length >= 3);
  for (const p of props) {
    const net = buildNetwork(p.pieces), len = lengthOf(VEH);
    const blocks = buildBlocks(p.pieces, net, { scenery: p.scenery, split: len + 80 });
    const trains = [0, 1, 2].map((i) => {
      const t = createTrain(net, Math.floor((i * net.routes.length) / 3), VEH);
      stepTrain(net, t, t.length + 5, {});
      return { id: i + 1, train: t, speed: 250, auto: true, running: true };
    });
    const d = new Dispatcher(net, blocks), sw = {};
    const moved = [0, 0, 0];
    let still = 0, longest = 0;
    for (let k = 0; k < 12000; k++) {
      const before = trains.map((x) => x.train.trail[x.train.trail.length - 1].cum);
      d.step(trains, 0.05, sw);
      let any = false;
      trains.forEach((x, i) => {
        const dd = x.train.trail[x.train.trail.length - 1].cum - before[i];
        moved[i] += Math.max(0, dd);
        if (dd > 0 || d.states.get(x.id)!.dwell > 0) any = true;
      });
      still = any ? 0 : still + 0.05; longest = Math.max(longest, still);
      if (k % 4 === 0) {
        const bodies = trains.map((x) => bodyPoints(x.train, 20));
        for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++)
          assert.ok(!bodies[i].some((a) => bodies[j].some((c) => Math.hypot(a.x - c.x, a.y - c.y) < 25)), `${p.name}: trains ${i + 1} and ${j + 1} collide`);
      }
    }
    // every train got somewhere, and the layout never stood still for long
    for (const m of moved) assert.ok(m > 20000, `${p.name}: a train ran only ${Math.round(m)} mm`);
    assert.ok(longest < 30, `${p.name}: all trains stood still for ${longest.toFixed(1)} s`);
  }
});

test('only the track along a platform is a station stop, not a track near it', async () => {
  const { snapPlatform } = await import('../src/scenery.ts');
  const a = chain([['24188'], ['24188'], ['24188']], { x: 0, y: 0, heading: 0 }, 1);
  // a second line 128 mm away on the platform side, and one 77.5 mm away on the other side
  const b = chain([['24188'], ['24188'], ['24188']], { x: 0, y: 128, heading: 0 }, 11);
  const c = chain([['24188'], ['24188'], ['24188']], { x: 0, y: -77.5, heading: 0 }, 21);
  const pieces = [...a, ...b, ...c];
  const plat = snapPlatform('platform', { x: 280, y: 60 }, [a[1]])!;
  assert.ok(plat);
  const net = buildNetwork(pieces), bl = buildBlocks(pieces, net, { scenery: [{ id: 1, kind: 'platform', ...plat }] });
  const stopOf = (id: number) => bl.sections[bl.of.get(id)!].stop; // (loose ends make the other lines sidings)
  assert.equal(stopOf(2), 'station');
  assert.notEqual(stopOf(12), 'station');
  assert.notEqual(stopOf(22), 'station');
  // an island platform serves the tracks on both its faces
  const d = chain([['24188'], ['24188'], ['24188']], { x: 0, y: 108, heading: 0 }, 31);
  const both = [...a, ...d], bn = buildBlocks(both, buildNetwork(both), { scenery: [{ id: 1, kind: 'platform', ...plat }] });
  assert.equal(bn.sections[bn.of.get(32)!].stop, 'station');
});
