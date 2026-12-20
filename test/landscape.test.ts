import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crossings, outline, populate, sceneryProblems, snapPlatform, type Area } from '../src/scenery.ts';
import { fitTerrain, heightAt, isFlat, makeTerrain, sculpt, shownHeight, trackSamples, tunnels } from '../src/terrain.ts';
import { attach, exitOf, worldConnectors, type Placed } from '../src/layout.ts';
import { bbox, presets, pointInPolygon } from '../src/table.ts';

const line = (n: number, start = { x: 300, y: 600, heading: 0 }): Placed[] => {
  const out: Placed[] = []; let cur = start;
  for (let i = 0; i < n; i++) { const p = attach(cur, '24188', 'a', i + 1); out.push(p); cur = worldConnectors(p).find((c) => c.conn === exitOf('24188', 'a'))!; }
  return out;
};
const table = presets.rect(2400, 1200);

test('a platform snaps beside a straight piece, on the cursor side, clear of the track', () => {
  const track = line(3);
  const up = snapPlatform('platform', { x: 400, y: 660 }, track)!, down = snapPlatform('platform', { x: 600, y: 560 }, track)!;
  assert.deepEqual([Math.round(up.x), Math.round(up.y), up.rot, up.w], [394, 654, 0, 188.3]);
  assert.deepEqual([Math.round(down.x), Math.round(down.y), down.rot], [582, 546, 180]);
  assert.equal(snapPlatform('platform', { x: 400, y: 900 }, track), null);
  assert.equal(snapPlatform('house', { x: 400, y: 660 }, track), null);
  const end = snapPlatform('platform-end', { x: 310, y: 650 }, track)!;
  assert.deepEqual([Math.round(end.x), end.w], [347, 94.2]);
  const items = [up, down, end].map((s, i) => ({ id: i + 1, kind: i === 2 ? 'platform-end' : 'platform', ...s }));
  assert.equal(sceneryProblems(items, track, table, []).track.size, 0);
});

test('forest and village fill their area, keep clear of the track and are repeatable', () => {
  const track = line(6);
  const forest: Area = { id: 1, kind: 'forest', pts: [{ x: 200, y: 300 }, { x: 1400, y: 300 }, { x: 1400, y: 900 }, { x: 200, y: 900 }] };
  const trees = populate(forest, track);
  assert.ok(trees.length > 60);
  assert.ok(trees.every((t) => pointInPolygon(t, forest.pts)));
  assert.equal(sceneryProblems(trees, track, table, []).track.size, 0);
  assert.deepEqual(populate(forest, track), trees);
  const village = populate({ ...forest, id: 2, kind: 'village' }, track);
  assert.ok(village.length >= 6 && village.every((h) => h.kind === 'house' || h.kind === 'shed'));
  // no two buildings stand inside each other
  const box = (h: (typeof village)[number]) => { const b = bbox(outline(h)); return b; };
  for (let i = 0; i < village.length; i++) for (let j = i + 1; j < village.length; j++) {
    const p = box(village[i]), q = box(village[j]);
    assert.ok(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y, `buildings ${i} and ${j} overlap`);
  }
  assert.equal(populate({ id: 3, kind: 'lake', pts: forest.pts }, track).length, 0);
});

test('forest and village keep off roads, rivers and lakes', () => {
  const forest: Area = { id: 1, kind: 'forest', pts: [{ x: 200, y: 300 }, { x: 1400, y: 300 }, { x: 1400, y: 900 }, { x: 200, y: 900 }] };
  const road: Area = { id: 2, kind: 'road', pts: [{ x: 100, y: 450 }, { x: 1500, y: 450 }] };
  const river: Area = { id: 3, kind: 'river', pts: [{ x: 800, y: 200 }, { x: 800, y: 1000 }] };
  const lake: Area = { id: 4, kind: 'lake', pts: [{ x: 1000, y: 650 }, { x: 1300, y: 650 }, { x: 1300, y: 850 }, { x: 1000, y: 850 }] };
  const all = populate(forest, []), trees = populate(forest, [], [], [road, river, lake]);
  assert.ok(trees.length > 40 && trees.length < all.length);
  for (const t of trees) for (const p of [...outline(t), t]) {
    assert.ok(Math.abs(p.y - 450) > 45 / 2, 'a tree stands on the road');
    assert.ok(Math.abs(p.x - 800) > 70 / 2, 'a tree stands in the river');
    assert.ok(!pointInPolygon(p, lake.pts), 'a tree stands in the lake');
  }
  // trees by a road do grow when the road is somewhere else
  assert.ok(all.some((t) => Math.abs(t.y - 450) < 20));
  const houses = populate({ ...forest, kind: 'village' }, [], [], [road]);
  assert.ok(houses.every((h) => outline(h).every((p) => Math.abs(p.y - 450) > 45 / 2)));
});

test('track over a river gives a bridge, over a road a level crossing', () => {
  const track = line(6);
  const river: Area = { id: 1, kind: 'river', pts: [{ x: 700, y: 200 }, { x: 700, y: 1000 }] };
  const road: Area = { id: 2, kind: 'road', pts: [{ x: 1100, y: 200 }, { x: 1150, y: 1000 }] };
  const c = crossings([river, road, { id: 3, kind: 'river', pts: [{ x: 1800, y: 200 }, { x: 1800, y: 1000 }] }], track);
  assert.deepEqual(c.map((x) => [x.kind, Math.round(x.x / 10) * 10]), [['bridge', 700], ['level', 1120]]);
});

test('sculpting terrain, and a tunnel where the hill covers the track', () => {
  const t = makeTerrain(table);
  assert.ok(isFlat(t));
  for (let i = 0; i < 12; i++) sculpt(t, 800, 600, 250, 15, 'raise');
  assert.ok(Math.abs(heightAt(t, 800, 600) - 180) < 1);
  assert.ok(heightAt(t, 800, 800) > 5 && heightAt(t, 800, 800) < 60);
  assert.equal(heightAt(t, 800, 900), 0);
  assert.equal(heightAt(t, -50, 600), 0);
  const track = line(8);
  const tn = tunnels(track, t);
  assert.equal(tn.portals.length, 2);
  assert.ok(tn.length > 200 && tn.length < 500);
  assert.ok(tn.pieces.size >= 2);
  // beside open track the terrain is cut away, above the tunnel it stays
  const samples = trackSamples(track, t);
  const open = samples.find((s) => !s.tunnel && heightAt(t, s.x, s.y) > 10)!;
  assert.ok(shownHeight(t, open.x, open.y + 10, samples) <= 0.01);
  assert.ok(shownHeight(t, 800, 600, samples) > 150);
  // lowering and smoothing
  for (let i = 0; i < 30; i++) sculpt(t, 800, 600, 300, 15, 'lower');
  assert.ok(isFlat(t));
  sculpt(t, 800, 600, 60, 100, 'raise');
  const peak = heightAt(t, 800, 600);
  sculpt(t, 800, 600, 200, 20, 'smooth');
  assert.ok(heightAt(t, 800, 600) < peak);
  // a different table size: heights stay in place
  const wide = fitTerrain(t, presets.rect(3000, 1500));
  assert.ok(Math.abs(heightAt(wide, 800, 600) - heightAt(t, 800, 600)) < 0.01);
  assert.equal(tunnels(track, makeTerrain(table)).portals.length, 0);
});

test('terrain stays on the table, a dip over a tunnel keeps it closed, and ground can be painted', async () => {
  const { edgeLimit, clampTerrain, paint, makeSurface, surfaceAt, fitSurface, isBlank } = await import('../src/terrain.ts');
  const t = makeTerrain(table), limit = edgeLimit(table, [{ id: 1, kind: 'circle', x: 1800, y: 600, r: 150 }]);
  for (let i = 0; i < 20; i++) sculpt(t, 30, 600, 250, 20, 'raise', limit);   // a hill right at the left edge
  for (let i = 0; i < 20; i++) sculpt(t, 1800, 600, 250, 20, 'raise', limit); // and one around the hole
  // the hill runs right up to the table edge (a fascia closes it off), but not into the hole
  assert.ok(heightAt(t, 0, 600) > 150);
  assert.ok(heightAt(t, 150, 600) > 150);
  assert.equal(heightAt(t, 1800, 600), 0);
  // a smaller table cuts the hill off at its new edge
  const small = presets.rect(1200, 1200);
  for (let i = 0; i < 10; i++) sculpt(t, 1200, 600, 250, 20, 'raise', limit);
  clampTerrain(t, edgeLimit(small, []));
  assert.ok(heightAt(t, 1200, 600) > 100);
  assert.equal(heightAt(t, 1250, 600), 0);
  // two peaks with a saddle between them over one straight line: one tunnel, two mouths
  const ridge = makeTerrain(table);
  for (let i = 0; i < 14; i++) { sculpt(ridge, 720, 600, 220, 15, 'raise'); sculpt(ridge, 1080, 600, 220, 15, 'raise'); }
  const track = line(10, { x: 200, y: 600, heading: 0 });
  assert.equal(tunnels(track, ridge).portals.length, 2);
  // painting
  const sf = makeSurface(table);
  assert.ok(isBlank(sf));
  paint(sf, 500, 500, 100, 3, (x, y) => limit(x, y) > 0);
  assert.equal(surfaceAt(sf, 500, 500), 3);
  assert.equal(surfaceAt(sf, 700, 500), 0);
  paint(sf, 0, 500, 100, 3, (x, y) => limit(x, y) > 0);
  assert.equal(surfaceAt(sf, -10, 500), 0);
  assert.equal(surfaceAt(fitSurface(sf, presets.rect(3000, 1500)), 500, 500), 3);
});
