import { test } from 'node:test';
import assert from 'node:assert/strict';
import { platformsBeside, populate, sceneryCounts, sceneryProblems, SCENERY, type SceneryItem } from '../src/scenery.ts';
import { attach } from '../src/layout.ts';
import { presets } from '../src/table.ts';

test('scenery too close to the track or off the table is reported', () => {
  const track = [attach({ x: 500, y: 500, heading: 0 }, '24188', 'a', 1)];
  const items: SceneryItem[] = [
    { id: 1, kind: 'deciduous', x: 600, y: 500, rot: 0 },   // on the track
    { id: 2, kind: 'deciduous', x: 600, y: 580, rot: 0 },   // clear: 80 mm from the centre line
    { id: 3, kind: 'house', x: 600, y: 560, rot: 0 },       // wall 20 mm from the centre line: too close
    { id: 4, kind: 'house', x: 600, y: 578, rot: 90 },      // turned: the long side faces the track
    { id: 5, kind: 'shrub', x: 10, y: 10, rot: 0 },       // sticks out over the table edge
    { id: 6, kind: 'station', x: 1500, y: 800, rot: 0 },
  ];
  const p = sceneryProblems(items, track, presets.rect(2000, 1200), []);
  assert.deepEqual([...p.track].sort(), [1, 3, 4]);
  assert.deepEqual([...p.outside], [5]);
  assert.deepEqual([...sceneryCounts(items)], [['deciduous', 2], ['house', 2], ['shrub', 1], ['station', 1]]);
});

test('platforms go beside the straight pieces of a run, on the side seen from A to B', () => {
  // two straights and a curve, running towards +x from (500, 500)
  const a = attach({ x: 500, y: 500, heading: 0 }, '24188', 'a', 1);
  const b = attach({ x: 688.3, y: 500, heading: 0 }, '24188', 'a', 2);
  const c = attach({ x: 876.6, y: 500, heading: 0 }, '24130', 'a', 3);
  const pieces = [a, b, c], run = [{ id: 1, entry: 'a' }, { id: 2, entry: 'a' }, { id: 3, entry: 'a' }];
  const left = platformsBeside(pieces, run, 'left');
  assert.equal(left.length, 2); // none beside the curve
  assert.ok(left.every((q) => q.y > 500 + 40), 'left of a run towards +x is towards +y');
  assert.ok(Math.abs(left[0].x - 594.15) < 0.5 && Math.abs(left[0].w - 188.3) < 0.1);
  const right = platformsBeside(pieces, run, 'right');
  assert.ok(right.every((q) => q.y < 500 - 40));
  // the same run walked the other way: left and right swap
  const back = platformsBeside(pieces, [{ id: 2, entry: 'b' }, { id: 1, entry: 'b' }], 'left');
  assert.ok(back.every((q) => q.y < 500 - 40));
});

test('forests mix broadleaf trees, birches, conifers and shrubs', () => {
  assert.ok(SCENERY.some((k) => k.id === 'birch') && SCENERY.some((k) => k.id === 'poplar'));
  const forest = populate({ id: 1, kind: 'forest', pts: [{ x: 0, y: 0 }, { x: 1200, y: 0 }, { x: 1200, y: 900 }, { x: 0, y: 900 }] }, []);
  const kinds = new Set(forest.map((t) => t.kind));
  for (const k of ['deciduous', 'birch', 'conifer', 'shrub']) assert.ok(kinds.has(k), k);
});
