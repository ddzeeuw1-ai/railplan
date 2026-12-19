import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyse, attach, exitOf, worldConnectors, type Placed, type WorldConn } from '../src/layout.ts';
import { suggestClosures } from '../src/close.ts';
import { describeGap, drawVia, gapBetween, landingSpots, runEnd, spotRun } from '../src/landing.ts';
import { presets } from '../src/table.ts';

function chain(steps: [string, string?][], start = { x: 1020, y: 240, heading: 0 }, id0 = 1): Placed[] {
  const pieces: Placed[] = [];
  let target = start;
  steps.forEach(([article, via = 'a'], i) => {
    const p = attach(target, article, via, id0 + i);
    pieces.push(p);
    target = worldConnectors(p).find((c) => c.conn === exitOf(article, via))!;
  });
  return pieces;
}
const curves = (n: number) => Array.from({ length: n }, () => ['24130'] as [string]);
const table = presets.rect(2400, 1200);
const ends = (pieces: Placed[]) => analyse(pieces, table).open;
// an oval (C1: 2 × 188.3 + 2 × 171.7 + 12 × R1) with its last `missing` curves left out
const oval = (missing: number) => chain([['24188'], ['24172'], ...curves(6), ['24188'], ['24172'], ...curves(6 - missing)]);
const pair = (pieces: Placed[]) => {
  const open = ends(pieces), last = pieces.at(-1)!.id;
  return { from: open.find((c) => c.piece === last)!, to: open.find((c) => c.piece !== last)! };
};

test('gap: ends that close with the pieces there are have no miss', () => {
  const { from, to } = pair(oval(2));
  const g = gapBetween(from, to);
  assert.equal(Math.round(g.apart), 60);
  assert.ok(g.nearest != null && g.nearest < 0.5);
});

test('gap: ends a few millimetres out of line miss, and say why', () => {
  const pieces = oval(2);
  const { from, to } = pair(pieces);
  const off: WorldConn = { ...to, y: to.y + 20 };
  const g = gapBetween(from, off);
  assert.ok(g.nearest != null && g.nearest > 5, `nearest ${g.nearest}`);
  const text = describeGap(g);
  assert.match(text, /^Does not close here: the ends point 60° apart/);
  assert.match(text, /misses by \d+ mm/);
});

test('landing spots: one curve on from the open end is a spot, and drawing through it closes the loop', () => {
  const pieces = oval(3);
  const { from, to } = pair(pieces);
  const spots = landingSpots(to, pieces, table, []);
  // where the next R1 curve from `from` ends, travelling on
  const next = attach(from, '24130', 'a', 99);
  const exit = worldConnectors(next).find((c) => c.conn === exitOf('24130', 'a'))!;
  const spot = spots.find((s) => Math.hypot(s.x - exit.x, s.y - exit.y) < 1 && Math.abs(s.heading - exit.heading) < 1);
  assert.ok(spot, 'no spot one curve on');
  assert.equal(spot.moves.length, 2);
  // the spot's own run joins the target end
  assert.equal(spotRun(spot, to, 500).length, 2);
  const d = drawVia(pieces, from, exit, spot, to, table, [], '24130', 900000);
  assert.ok(d.connected && d.clean);
  assert.equal(ends([...pieces, ...d.pieces]).length, 0);
});

test('landing spots stay on the table and off existing track', () => {
  const pieces = oval(3);
  const { to } = pair(pieces);
  for (const s of landingSpots(to, pieces, table, [])) {
    assert.ok(s.x > 0 && s.x < 2400 && s.y > 0 && s.y < 1200);
    assert.ok(s.moves.length >= 1 && s.moves.length <= 3);
  }
  assert.equal(landingSpots(to, pieces, table, [], Object.fromEntries(['24130', '24188', '24172'].map((a) => [a, 0]))).length, 0, 'owning nothing leaves no spots');
});

test('run end: the open end of the last drawn piece, travelling on', () => {
  const pieces = oval(3);
  const { from } = pair(pieces);
  assert.deepEqual(runEnd(from, []), { x: from.x, y: from.y, heading: from.heading });
  const drawn = chain([['24188']], from, 50);
  const e = runEnd(from, drawn);
  assert.ok(Math.hypot(e.x - from.x, e.y - from.y) > 180);
  assert.equal(Math.round(e.heading), Math.round(from.heading));
});

test('closing aid can be aimed at a given open end instead of the nearest', () => {
  const pieces = oval(2);
  const { from, to } = pair(pieces);
  // a loose straight lies inside the oval near the gap, so its ends are nearer than the oval's own end
  const stray = attach({ x: 560, y: 520, heading: 90 }, '24188', 'a', 77);
  const nearest = ends([...pieces, stray]).filter((c) => c.piece !== from.piece)
    .sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y))[0];
  assert.equal(nearest.piece, 77, 'the stray piece should be nearest');
  const all = [...pieces, stray];
  const aimed = suggestClosures(all, { piece: from.piece, conn: from.conn }, table, [], null, 1000, { piece: to.piece, conn: to.conn });
  assert.ok(aimed.length > 0);
  assert.ok(aimed[0].pieces.some((p) => p.id === 77), 'the stray piece stays');
  assert.equal(ends(aimed[0].pieces).length, 2, 'only the stray piece is left open');
});
