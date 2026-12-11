import { test } from 'node:test';
import assert from 'node:assert/strict';
import { C_TRACK, SYSTEMS } from '../src/c-track.ts';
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
const table = presets.rect(2400, 1200);
const fits = (piece: Placed, pieces: Placed[]) =>
  Object.keys(SYSTEMS['marklin-c'].pieces).filter((a) => a !== piece.article && replacements(piece, pieces, a).length > 0).sort();

test('a 188.3 mm straight in the middle of the track can be replaced by turnouts and crossings', () => {
  assert.deepEqual(fits(oval[0], oval), ['24611', '24612', '24620', '24624', '24630', '24640']);
  // a left turnout fits in two ways: points at the start or at the end
  assert.equal(replacements(oval[0], oval, '24611').length, 2);
});

test('an R1 curve can be replaced by a curved turnout, a straight cannot', () => {
  assert.deepEqual(fits(oval[3], oval), ['24671', '24672']);
  assert.deepEqual(fits(oval[1], oval), []);
});

test('after replacing with a turnout the track stays joined, with an open branch', () => {
  const swapped = oval.map((p) => (p.id === 1 ? replacements(p, oval, '24611')[0] : p));
  const a = analyse(swapped, table);
  assert.equal(a.open.length, 1);
  assert.equal(a.open[0].conn, 'c');
});

test('a piece at an open end can be replaced by anything', () => {
  const open = oval.slice(0, 5);
  assert.equal(fits(open[4], open).length, Object.keys(SYSTEMS['marklin-c'].pieces).length - 1);
});

test('mirroring keeps a track with a turnout closed and swaps left and right', () => {
  const withTurnout = oval.map((p) => (p.id === 1 ? replacements(p, oval, '24611')[0] : p));
  const all = new Set(withTurnout.map((p) => p.id));
  const m = mirrorPieces(withTurnout, all);
  assert.equal(m.find((p) => p.id === 1)!.article, '24612');
  assert.equal(analyse(m, table).open.length, 1);
  assert.equal(analyse(mirrorPieces(oval, new Set(oval.map((p) => p.id))), table).open.length, 0);
});

test('a moved group snaps on when it comes close to an open end', () => {
  const ids = new Set(oval.slice(8).map((p) => p.id));
  const centre = { x: 1200, y: 600 };
  let moved = rotatePieces(oval, ids, 5, centre.x, centre.y).map((p) => (ids.has(p.id) ? { ...p, x: p.x + 12, y: p.y - 9 } : p));
  assert.ok(analyse(moved, table).open.length > 0);
  moved = snapGroup(moved, ids);
  assert.equal(analyse(moved, table).open.length, 0);
});
