import { test } from 'node:test';
import assert from 'node:assert/strict';
import { C_TRACK, SYSTEMS, useSystem } from '../src/c-track.ts';
import { checkSystem } from '../src/track-system.ts';
import { analyse } from '../src/layout.ts';
import { legoProposals } from '../src/lego-gen.ts';
import { bodyPoints, buildNetwork, placeTrain } from '../src/sim.ts';
import { buildBlocks } from '../src/blocks.ts';
import { Dispatcher } from '../src/auto.ts';
import { composition, legoTrains } from '../src/trains.ts';
import { presets } from '../src/table.ts';
import lego from '../systems/lego.json' with { type: 'json' };

test('LEGO track: the data passes its own checks, and its pieces sit beside Märklin C', () => {
  assert.deepEqual(checkSystem(lego as never), []);
  assert.ok(C_TRACK['53401'] && C_TRACK['24188']);
  assert.equal(SYSTEMS.lego.pieces['53400'].routes[0].length.toFixed(1), (320 * Math.PI / 8).toFixed(1));
});

test('LEGO layouts: loops round the table, with stations, passing loops and sidings', () => {
  useSystem('lego');
  try {
    const table = presets.rect(2400, 1200);
    const ps = legoProposals(table, []);
    assert.ok(ps.length >= 4);
    assert.ok(ps.some((p) => p.name.includes('station')));
    for (const p of ps) {
      assert.ok(p.pieces.every((q) => SYSTEMS.lego.pieces[q.article]), `${p.name}: LEGO pieces only`);
      const a = analyse(p.pieces, table, []);
      assert.equal(a.open.length + a.collisions.size + a.outside.size, 0, p.name);
    }
    // two LEGO trains run automatically for five minutes without touching
    const p = ps.find((x) => x.name.includes('station'))!;
    const net = buildNetwork(p.pieces), blocks = buildBlocks(p.pieces, net, { scenery: p.scenery, split: 760 });
    const specs = legoTrains(), trains: ReturnType<typeof placeTrain>[] = [];
    for (const s of specs) trains.push(placeTrain(net, composition(s), trains.flatMap((t) => bodyPoints(t, 10)), trains.length * 9, {}, trains));
    const d = new Dispatcher(net, blocks), sw = {};
    const driven = trains.map((t, i) => ({ id: i + 1, train: t, speed: 300, auto: true, running: true }));
    let moved = 0;
    for (let k = 0; k < 6000; k++) {
      const before = trains.map((t) => t.trail[t.trail.length - 1].cum);
      d.step(driven, 0.05, sw);
      moved += trains.reduce((m, t, i) => m + Math.max(0, t.trail[t.trail.length - 1].cum - before[i]), 0);
      if (k % 5 === 0) { const [a, b] = trains.map((t) => bodyPoints(t, 20)); assert.ok(!a.some((x) => b.some((y) => Math.hypot(x.x - y.x, x.y - y.y) < 30)), 'trains touch'); }
    }
    assert.ok(moved > 30000, `the trains ran ${Math.round(moved)} mm`);
  } finally { useSystem('marklin-c'); }
});
