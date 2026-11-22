import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OWNED_STOCK } from '../src/c-track.ts';
import { features, generate, gridOutline, trimSteps } from '../src/generator.ts';
import { analyse } from '../src/layout.ts';
import { sceneryProblems } from '../src/scenery.ts';
import { presets, signedArea } from '../src/table.ts';

const slanted = [{ x: 0, y: 0 }, { x: 2600, y: 0 }, { x: 2300, y: 1300 }, { x: 0, y: 1300 }];

test('a slanted table gets a right-angled outline that stays on the table', () => {
  const g = gridOutline(slanted, [], 200)!;
  assert.ok(g && g.length >= 4);
  for (let i = 0; i < g.length; i++) { const a = g[i], b = g[(i + 1) % g.length]; assert.ok(Math.abs(a.x - b.x) < 0.5 || Math.abs(a.y - b.y) < 0.5, 'right angles only'); }
  assert.ok(signedArea(g) > 0.75 * 2450 * 1300, 'most of the table is used');
});

test('small steps are trimmed away, keeping the outline inside', () => {
  const stair = [{ x: 0, y: 0 }, { x: 2000, y: 0 }, { x: 2000, y: 600 }, { x: 1800, y: 600 }, { x: 1800, y: 1200 }, { x: 0, y: 1200 }];
  const t = trimSteps(stair, 760);
  assert.equal(t.length, 4);
  assert.ok(Math.abs(signedArea(t)) <= Math.abs(signedArea(stair)));
});

test('proposals are valid, carry their platforms, and the best ones have stations or passing places', () => {
  for (const [table, stock] of [[presets.rect(2400, 1200), null], [presets.rect(2400, 1200), OWNED_STOCK], [presets.l(2400, 1600), null], [slanted, null]] as const) {
    const ps = generate(table, stock, [], { seed: 5, wishes: ['station'] });
    assert.ok(ps.length >= 3);
    assert.equal(new Set(ps.map((p) => p.name)).size, ps.length, 'names are unique');
    for (const p of ps) {
      const a = analyse(p.pieces, table, []);
      assert.equal(a.open.length + a.collisions.size + a.outside.size, 0, p.name);
      if (p.scenery?.length) assert.equal(sceneryProblems(p.scenery, p.pieces, table, []).track.size, 0, `${p.name}: platforms clear of the track`);
      if (stock) for (const [art, n] of p.counts) assert.ok((stock[art] ?? 0) >= n, `${p.name}: ${art} within stock`);
    }
    assert.ok(ps.slice(0, 3).some((p) => (p.features?.passing ?? 0) + (p.features?.sidings ?? 0) > 0), 'the top proposals offer more than a plain loop');
  }
  const free = generate(presets.rect(2400, 1200), null, [], { seed: 5, wishes: ['station'] });
  assert.ok(free.some((p) => p.features!.stations > 0 && p.scenery!.some((q) => q.kind === 'platform')), 'a station with platforms when the stock is not limited');
});

test('features: a plain oval is for one train, a station adds a passing place', () => {
  const ps = generate(presets.rect(2400, 1200), null, [], { seed: 5 });
  const oval = ps.find((p) => /^Oval R\\d$/.test(p.name) || p.name.startsWith('Oval R'))!;
  const f = features(oval.pieces, presets.rect(2400, 1200));
  assert.ok(f.trains >= 1);
  const st = ps.find((p) => p.features!.stations > 0);
  if (st) assert.ok(st.features!.passing >= 1);
});

test('figure eights: on the level through a crossing, and over a viaduct with a gentle enough grade', async () => {
  const { figureEights } = await import('../src/figure8.ts');
  const { gradeStats } = await import('../src/elevation.ts');
  const table = presets.rect(3000, 1500);
  const es = figureEights(table, [], null);
  assert.ok(es.some((e) => !e.viaduct), 'a level figure eight');
  assert.ok(es.some((e) => e.viaduct), 'a figure eight over a viaduct');
  for (const e of es) {
    const a = analyse(e.pieces, table, []);
    assert.equal(a.open.length, 0, e.name);
    assert.equal([...a.collisions].filter((id) => !a.lowClearance.has(id)).length, 0, e.name);
    assert.equal(a.lowClearance.size, 0, `${e.name}: enough room under the viaduct`);
    assert.equal(a.outside.size, 0, e.name);
    assert.ok(gradeStats(e.pieces).steepest <= 0.047, `${e.name}: grade`);
  }
});
