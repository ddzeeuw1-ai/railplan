// The example layouts on the start page: they load as designs, their track is whole and on the
// table, and data/examples.json holds one for every recipe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import examples from '../data/examples.json' with { type: 'json' };
import { C_TRACK } from '../src/c-track.ts';
import { analyse } from '../src/layout.ts';
import { RECIPES } from '../src/examples.ts';
import { pointInPolygon } from '../src/table.ts';

test('there is an example for every recipe, in the same order', () => {
  assert.deepEqual(examples.map((d) => d.example), RECIPES.map((r) => r.id));
});

for (const d of examples as any[]) {
  test(`example "${d.name}" is a valid design`, () => {
    assert.equal(d.app, 'modelspoor');
    assert.ok(d.table.length >= 3);
    assert.ok(d.pieces.length > 10);
    assert.ok(d.pieces.every((p: any) => C_TRACK[p.article]), 'only known track pieces');
    assert.equal(new Set(d.pieces.map((p: any) => p.id)).size, d.pieces.length, 'unique piece ids');
    assert.ok(d.nextId > Math.max(...d.pieces.map((p: any) => p.id)));
    assert.ok(d.trains.length >= 1);
    assert.ok(d.signals.every((s: any) => d.pieces.some((p: any) => p.id === s.piece)), 'signals stand on track');
  });
  test(`example "${d.name}" has whole track on the table`, () => {
    const a = analyse(d.pieces, d.table, d.holes);
    assert.equal(a.collisions.size, 0, 'no collisions');
    assert.equal(a.outside.size, 0, 'no track off the table');
    assert.equal(a.open.length, 0, 'no open ends except buffers');
  });
  test(`example "${d.name}" keeps its landscape on the table`, () => {
    for (const ar of d.areas) for (const p of ar.pts) assert.ok(pointInPolygon(p, d.table), `${ar.kind} on the table`);
  });
}
