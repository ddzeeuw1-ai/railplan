import { test } from 'node:test';
import assert from 'node:assert/strict';
import { area, bbox, isSimple, perimeter, presets, resizeEdge } from '../src/table.ts';
import { C_TRACK } from '../src/c-track.ts';
import { place, traverse } from '../src/geometry.ts';

test('oppervlak en omtrek van de standaardvormen', () => {
  assert.equal(area(presets.rechthoek(2400, 1200)), 2400 * 1200);
  assert.equal(perimeter(presets.rechthoek(2400, 1200)), 7200);
  assert.equal(area(presets.l(2400, 1200)), 2400 * 1200 * 0.75);
  assert.equal(area(presets.u(2400, 1200)), 2400 * 1200 - 800 * 600);
});

test('zijde verlengen houdt een rechthoek haaks, ook de onderzijde', () => {
  for (const i of [0, 1, 2, 3]) {
    const r = resizeEdge(presets.rechthoek(2000, 1000), i, i % 2 ? 1500 : 2600);
    const b = bbox(r);
    assert.equal(area(r), b.w * b.h);
    assert.deepEqual([b.w, b.h], i % 2 ? [2000, 1500] : [2600, 1000]);
  }
});

test('zijde van een L-vorm aanpassen houdt de vorm haaks', () => {
  const l = resizeEdge(presets.l(2400, 1200), 2, 900); // binnenzijde, liep naar links
  assert.ok(l.every((p, i) => { const q = l[(i + 1) % l.length]; return p.x === q.x || p.y === q.y; }));
  assert.ok(isSimple(l));
});

test('zelfkruising wordt herkend', () => {
  assert.ok(isSimple(presets.u(2400, 1200)));
  assert.equal(isSimple([{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 100, y: 0 }, { x: 0, y: 100 }]), false);
});

test('plaatsing klopt met doorrijden: het uitgaande punt ligt waar traverse het zegt', () => {
  const start = { x: 120, y: -40, heading: 75 };
  const piece = C_TRACK['24611'];
  const pl = place(start, piece, 'a');
  const c = piece.connectors.find((k) => k.id === 'c')!;
  const r = (pl.rot * Math.PI) / 180;
  const wx = pl.x + Math.cos(r) * c.x - Math.sin(r) * c.y;
  const wy = pl.y + Math.sin(r) * c.x + Math.cos(r) * c.y;
  const t = traverse(start, piece, 'a', 'c');
  assert.ok(Math.hypot(wx - t.x, wy - t.y) < 1e-9);
});
