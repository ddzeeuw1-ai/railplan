import { test } from 'node:test';
import assert from 'node:assert/strict';
import { C_TRACK } from '../src/c-track.ts';
import { analyse, attach, exitOf, mirrorPieces, replacements, rotatePieces, snapGroup, worldConnectors, type Placed } from '../src/layout.ts';
import { presets } from '../src/table.ts';

function chain(steps: [string, string?][], start = { x: 1020, y: 240, heading: 0 }): Placed[] {
  const pieces: Placed[] = [];
  let target = start;
  steps.forEach(([article, via = 'a'], i) => {
    const p = attach(target, article, via, i + 1);
    pieces.push(p);
    target = worldConnectors(p).find((c) => c.conn === exitOf(article, via))!;
  });
  return pieces;
}
const curves = Array.from({ length: 6 }, () => ['24130'] as [string]);
const oval = chain([['24188'], ['24172'], ...curves, ['24188'], ['24172'], ...curves]);
const table = presets.rechthoek(2400, 1200);
const fits = (piece: Placed, pieces: Placed[]) =>
  Object.keys(C_TRACK).filter((a) => a !== piece.article && replacements(piece, pieces, a).length > 0).sort();

test('een recht stuk van 188,3 mm midden in de baan is te vervangen door wissels en kruisingen', () => {
  assert.deepEqual(fits(oval[0], oval), ['24611', '24612', '24624', '24630', '24640']);
  // wissel links kan er op twee manieren in: punt aan het begin of aan het eind
  assert.equal(replacements(oval[0], oval, '24611').length, 2);
});

test('een R1-bocht is te vervangen door een bochtwissel, een ander recht stuk niet', () => {
  assert.deepEqual(fits(oval[3], oval), ['24671', '24672']);
  assert.deepEqual(fits(oval[1], oval), []);
});

test('na vervangen door een wissel blijft de baan aangesloten, met een open aftakking', () => {
  const swapped = oval.map((p) => (p.id === 1 ? replacements(p, oval, '24611')[0] : p));
  const a = analyse(swapped, table);
  assert.equal(a.open.length, 1);
  assert.equal(a.open[0].conn, 'c');
});

test('een stuk aan een open eind is door alles te vervangen', () => {
  const open = oval.slice(0, 5);
  assert.equal(fits(open[4], open).length, Object.keys(C_TRACK).length - 1);
});

test('spiegelen houdt een baan met wissel gesloten en wisselt links en rechts', () => {
  const withTurnout = oval.map((p) => (p.id === 1 ? replacements(p, oval, '24611')[0] : p));
  const all = new Set(withTurnout.map((p) => p.id));
  const m = mirrorPieces(withTurnout, all);
  assert.equal(m.find((p) => p.id === 1)!.article, '24612');
  assert.equal(analyse(m, table).open.length, 1);
  assert.equal(analyse(mirrorPieces(oval, new Set(oval.map((p) => p.id))), table).open.length, 0);
});

test('een verplaatst deel klikt vast als het dicht bij een open uiteinde komt', () => {
  const ids = new Set(oval.slice(8).map((p) => p.id));
  const centre = { x: 1200, y: 600 };
  let moved = rotatePieces(oval, ids, 5, centre.x, centre.y).map((p) => (ids.has(p.id) ? { ...p, x: p.x + 12, y: p.y - 9 } : p));
  assert.ok(analyse(moved, table).open.length > 0);
  moved = snapGroup(moved, ids);
  assert.equal(analyse(moved, table).open.length, 0);
});
