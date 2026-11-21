import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyse, attach, exitOf, worldConnectors, type Placed } from '../src/layout.ts';
import { suggestClosures } from '../src/close.ts';
import { clearOf, presets, type Hole } from '../src/table.ts';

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
const curves = (n: number) => Array.from({ length: n }, () => ['24130'] as [string]);
const table = presets.rect(2400, 1200);

test('closing aid fills a gap of two pieces', () => {
  const open = chain([['24188'], ['24172'], ...curves(6), ['24188'], ['24172'], ...curves(4)]);
  const s = suggestClosures(open, { piece: open.at(-1)!.id, conn: 'b' }, table, [], null, 1000);
  assert.ok(s.length > 0);
  assert.equal(s[0].removed, 0);
  assert.deepEqual(s[0].added, ['24130', '24130']);
  assert.equal(analyse(s[0].pieces, table).open.length, 0);
});

test('closing aid fixes a wrong last piece by replacing it', () => {
  // oval whose last piece is an R2 curve: does not close, must be replaced
  const wrong = chain([['24188'], ['24172'], ...curves(6), ['24188'], ['24172'], ...curves(5), ['24230']]);
  assert.equal(analyse(wrong, table).open.length, 2);
  const s = suggestClosures(wrong, { piece: wrong.at(-1)!.id, conn: 'b' }, table, [], null, 1000);
  assert.ok(s.length > 0, 'no proposal');
  for (const x of s) assert.equal(analyse(x.pieces, table).open.length, 0);
  assert.ok(s.some((x) => x.removed === 1 && x.added.join() === '24130'));
});

test('closing aid respects the stock', () => {
  const open = chain([['24188'], ['24172'], ...curves(6), ['24188'], ['24172'], ...curves(4)]);
  const s = suggestClosures(open, { piece: open.at(-1)!.id, conn: 'b' }, table, [], { '24130': 10, '24188': 2, '24172': 2, '24115': 4 }, 1000);
  assert.ok(s.length > 0);
  assert.ok(s.every((x) => x.pieces.filter((p) => p.article === '24130').length <= 10));
});

test('holes in the table: a point in or too close to a hole is not free', () => {
  const holes: Hole[] = [{ id: 1, kind: 'rect', x: 1200, y: 600, w: 600, h: 400 }, { id: 2, kind: 'circle', x: 400, y: 600, r: 200 }];
  assert.equal(clearOf({ x: 1200, y: 600 }, table, holes, 20), false);
  assert.equal(clearOf({ x: 1510, y: 600 }, table, holes, 20), false);
  assert.equal(clearOf({ x: 1530, y: 600 }, table, holes, 20), true);
  assert.equal(clearOf({ x: 400, y: 810 }, table, holes, 20), false);
  assert.equal(clearOf({ x: 400, y: 830 }, table, holes, 20), true);
  const oval = chain([['24188'], ['24172'], ...curves(6), ['24188'], ['24172'], ...curves(6)]);
  assert.equal(analyse(oval, table, [{ id: 1, kind: 'rect', x: 1200, y: 600, w: 300, h: 300 }]).outside.size, 0);
  assert.ok(analyse(oval, table, [{ id: 1, kind: 'rect', x: 1200, y: 300, w: 300, h: 300 }]).outside.size > 0);
});
