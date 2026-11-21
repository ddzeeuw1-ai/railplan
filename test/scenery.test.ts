import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sceneryCounts, sceneryProblems, type SceneryItem } from '../src/scenery.ts';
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
