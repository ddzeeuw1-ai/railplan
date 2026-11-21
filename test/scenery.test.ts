import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sceneryCounts, sceneryProblems, type SceneryItem } from '../src/scenery.ts';
import { attach } from '../src/layout.ts';
import { presets } from '../src/table.ts';

test('decor te dicht op het spoor of buiten de tafel wordt gemeld', () => {
  const track = [attach({ x: 500, y: 500, heading: 0 }, '24188', 'a', 1)];
  const items: SceneryItem[] = [
    { id: 1, kind: 'loofboom', x: 600, y: 500, rot: 0 },   // op het spoor
    { id: 2, kind: 'loofboom', x: 600, y: 580, rot: 0 },   // vrij: 80 mm van het hart
    { id: 3, kind: 'huis', x: 600, y: 560, rot: 0 },       // gevel 20 mm van het hart: te dicht
    { id: 4, kind: 'huis', x: 600, y: 578, rot: 90 },      // gedraaid: de lange kant wijst naar het spoor
    { id: 5, kind: 'struik', x: 10, y: 10, rot: 0 },       // steekt over de tafelrand
    { id: 6, kind: 'station', x: 1500, y: 800, rot: 0 },
  ];
  const p = sceneryProblems(items, track, presets.rechthoek(2000, 1200), []);
  assert.deepEqual([...p.track].sort(), [1, 3, 4]);
  assert.deepEqual([...p.outside], [5]);
  assert.deepEqual([...sceneryCounts(items)], [['loofboom', 2], ['huis', 2], ['struik', 1], ['station', 1]]);
});
