import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bodyPoints, buildNetwork, lengthOf, placeTrain } from '../src/sim.ts';
import { generate } from '../src/generator.ts';
import { presets } from '../src/table.ts';

const VEH = [{ len: 190, loc: true }, { len: 270, loc: false }, { len: 270, loc: false }];

test('a train is placed whole, never folded against a buffer, from any starting route', () => {
  const p = generate(presets.rect(2400, 1200), null, [], { seed: 7, wishes: ['sidings'] }).find((x) => x.pieces.some((q) => q.article === '24977'))!;
  assert.ok(p, 'a proposal with a buffer stop');
  const net = buildNetwork(p.pieces), len = lengthOf(VEH);
  for (let prefer = 0; prefer < net.routes.length; prefer++) {
    const t = placeTrain(net, VEH, [], prefer);
    assert.equal(t.reversals, 0);
    assert.ok(t.trail[t.trail.length - 1].cum - t.trail[0].cum >= len);
  }
});

test('trains are placed clear of each other', () => {
  const p = generate(presets.rect(2400, 1200), null, [], { seed: 3, wishes: ['station'] })[0];
  const net = buildNetwork(p.pieces);
  const placed: ReturnType<typeof placeTrain>[] = [];
  for (let i = 0; i < 4; i++) {
    const others = placed.flatMap((t) => bodyPoints(t, 10));
    placed.push(placeTrain(net, VEH, others, Math.floor((i * net.routes.length) / 4)));
  }
  for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++)
    assert.ok(bodyPoints(placed[i], 10).every((a) => bodyPoints(placed[j], 10).every((b) => Math.hypot(a.x - b.x, a.y - b.y) > 60)), `trains ${i + 1} and ${j + 1} overlap`);
});
