import { test } from 'node:test';
import assert from 'node:assert/strict';
import { C_TRACK } from '../src/c-track.ts';
import { shapedPath } from '../src/draw.ts';
import { angDiff, step } from '../src/close.ts';

const start = { x: 0, y: 0, heading: 0 };
const end = (moves: ReturnType<typeof shapedPath>) => moves.reduce(step, start);

test('Shift: only straight track, straight ahead, as far as the cursor', () => {
  const m = shapedPath(start, { x: 900, y: 300 }, 'straight');
  assert.ok(m.length > 0 && m.every((x) => C_TRACK[x.article].category === 'straight'));
  const e = end(m);
  assert.ok(Math.abs(e.y) < 0.01 && Math.abs(e.heading) < 0.01);
  assert.ok(Math.abs(e.x - 900) < 120, `ends at ${e.x.toFixed(0)}`);
  assert.equal(shapedPath(start, { x: -500, y: 0 }, 'straight').length, 0);
});

test('a 90° corner turns towards the side of the cursor and runs on to it', () => {
  for (const y of [900, -900]) {
    const e = end(shapedPath(start, { x: 1000, y }, 'corner'));
    assert.ok(Math.abs(angDiff(e.heading, y > 0 ? 90 : 270)) < 0.5, `heading ${e.heading}`);
    assert.ok(Math.hypot(e.x - 1000, e.y - y) < 150, `ends at ${e.x.toFixed(0)},${e.y.toFixed(0)}`);
  }
});

test('a U-turn comes back the other way, and curves only stays on one radius', () => {
  const u = end(shapedPath(start, { x: 800, y: 200 }, 'uturn'));
  assert.ok(Math.abs(angDiff(u.heading, 180)) < 0.5);
  const c = shapedPath(start, { x: 300, y: 300 }, 'curves');
  assert.ok(c.length > 0 && c.every((x) => C_TRACK[x.article].category === 'curve'));
  assert.equal(new Set(c.map((x) => x.article)).size, 1);
});

test('shapes keep to the pieces that are left', () => {
  const m = shapedPath(start, { x: 2000, y: 0 }, 'straight', undefined, { '24188': 2 });
  assert.deepEqual(m.map((x) => x.article), ['24188', '24188']);
});
