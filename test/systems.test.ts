import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SYSTEMS, useSystem } from '../src/c-track.ts';
import { generate } from '../src/generator.ts';
import { analyse } from '../src/layout.ts';
import { bodyPoints, buildNetwork, placeTrain } from '../src/sim.ts';
import { buildBlocks } from '../src/blocks.ts';
import { Dispatcher } from '../src/auto.ts';
import { composition } from '../src/trains.ts';
import { presets } from '../src/table.ts';

// Märklin K, Roco geoLINE and PIKO A have only their data; Trix C borrows Märklin C's generator
for (const sys of ['marklin-k', 'roco-geoline', 'piko-a', 'trix-c']) {
  test(`${SYSTEMS[sys].name}: proposals of its own pieces only, closed and on the table`, () => {
    useSystem(sys);
    try {
      const table = presets.rect(2400, 1200);
      const ps = generate(table, null, [], { system: sys });
      assert.ok(ps.length >= 4, `${ps.length} proposals`);
      assert.ok(ps.some((p) => /station/.test(p.name)), 'one with a station');
      for (const p of ps) {
        assert.ok(p.pieces.every((q) => SYSTEMS[sys].pieces[q.article]), `${p.name}: ${sys} pieces only`);
        const a = analyse(p.pieces, table, []);
        assert.equal(a.open.length + a.collisions.size + a.outside.size, 0, p.name);
        assert.deepEqual([...p.counts.keys()].filter((k) => !SYSTEMS[sys].pieces[k]), [], `${p.name}: parts list`);
      }
    } finally { useSystem('marklin-c'); }
  });
}

test('two H0 trains run round a PIKO A station layout without touching', () => {
  useSystem('piko-a');
  try {
    const table = presets.rect(2400, 1200);
    const p = generate(table, null, [], { system: 'piko-a' }).find((x) => /station/.test(x.name))!;
    const net = buildNetwork(p.pieces), blocks = buildBlocks(p.pieces, net, { scenery: p.scenery, split: 760 });
    const specs = [{ id: 1, loco: 'custom', customLen: 180, cars: [], speed: 250 }, { id: 2, loco: 'custom', customLen: 180, cars: [], speed: 220 }];
    const trains: ReturnType<typeof placeTrain>[] = [];
    for (const s of specs) trains.push(placeTrain(net, composition(s), trains.flatMap((t) => bodyPoints(t, 10)), trains.length * 9, {}, trains));
    const d = new Dispatcher(net, blocks), sw = {};
    const driven = trains.map((t, i) => ({ id: i + 1, train: t, speed: 250, auto: true, running: true }));
    let moved = 0;
    for (let k = 0; k < 4000; k++) {
      const before = trains.map((t) => t.trail[t.trail.length - 1].cum);
      d.step(driven, 0.05, sw);
      moved += trains.reduce((m, t, i) => m + Math.max(0, t.trail[t.trail.length - 1].cum - before[i]), 0);
      if (k % 5 === 0) { const [a, b] = trains.map((t) => bodyPoints(t, 20)); assert.ok(!a.some((x) => b.some((y) => Math.hypot(x.x - y.x, x.y - y.y) < 25)), 'trains touch'); }
    }
    assert.ok(moved > 20000, `the trains ran ${Math.round(moved)} mm`);
  } finally { useSystem('marklin-c'); }
});
