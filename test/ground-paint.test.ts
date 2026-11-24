import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brushAmount, edgeDistance, fillSurface, makeSurface, paint, surfaceAt, surfaceSmooth } from '../src/terrain.ts';
import { presets } from '../src/table.ts';

const table = presets.rect(2400, 1200);

test('paint fills the table right up to its edge', () => {
  const sf = makeSurface(table), dist = edgeDistance(table, []);
  // the same rule the app uses: cells reaching over the edge count as on the table
  for (let x = 0; x <= 2400; x += 40) paint(sf, x, 20, 120, 1, (px, py) => dist(px, py) > -sf.cell * 0.72);
  // just inside the edge and just past the last cell centre: still grass, not the bare board
  for (const y of [1, 4, 8]) for (const x of [1, 600, 2399]) assert.equal(surfaceSmooth(sf, x, y), 1, `at ${x},${y}`);
  // beyond the grid the nearest cell is used, so the ground picture's wobble never shows bare board at the edge
  assert.equal(surfaceSmooth(sf, 300, -10), 1);
  assert.equal(surfaceAt(sf, 300, -10), 0);
});

test('a small round stroke has a round edge, not the staircase of its cells', () => {
  const sf = makeSurface(table);
  paint(sf, 1000, 600, 60, 3, () => true);
  // sample the border of the painted patch along many directions: its distance from the centre hardly varies
  const radii: number[] = [];
  for (let a = 0; a < 360; a += 5) {
    const ux = Math.cos((a * Math.PI) / 180), uy = Math.sin((a * Math.PI) / 180);
    let r = 0;
    while (r < 120 && surfaceSmooth(sf, 1000 + ux * r, 600 + uy * r) === 3) r += 0.5;
    radii.push(r);
  }
  const min = Math.min(...radii), max = Math.max(...radii);
  assert.ok(min > 40 && max < 80, `radius ${min}–${max}`);
  // with the nearest cell alone the border jumps about a whole cell (21 mm here); blended it stays within a few mm
  assert.ok(max - min < 10, `border varies ${(max - min).toFixed(1)} mm`);
});

test('brush strength scales the step, with 5 as the old default', () => {
  assert.equal(brushAmount('raise', 5), 7);
  assert.equal(brushAmount('smooth', 5), 12);
  assert.ok(brushAmount('lower', 1) < brushAmount('lower', 10));
  assert.equal(brushAmount('raise', 50), brushAmount('raise', 10));
});

test('the whole table can be covered in one surface, or left bare', () => {
  const sf = fillSurface(table, 2)!;
  assert.ok(sf.s.every((v) => v === 2));
  assert.equal(surfaceSmooth(sf, 5, 5), 2);
  assert.equal(surfaceSmooth(sf, 2395, 1195), 2);
  assert.equal(fillSurface(table, 0), null);
});
