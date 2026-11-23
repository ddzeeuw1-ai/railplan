import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attach, exitOf, worldConnectors, type Placed } from '../src/layout.ts';
import { pierSpots } from '../src/elevation.ts';
import { bankRuns, bridgeSites, BANKS, SUPPORT } from '../src/supports.ts';

function chain(n: number, start: { x: number; y: number; heading: number }, id0 = 1): Placed[] {
  const pieces: Placed[] = [];
  let target = start;
  for (let i = 0; i < n; i++) {
    const p = attach(target, '24188', 'a', id0 + i);
    pieces.push(p);
    target = worldConnectors(p).find((c) => c.conn === exitOf('24188', 'a'))!;
  }
  return pieces;
}
const lift = (ps: Placed[], z: number, extra: Partial<Placed> = {}) => ps.map((p) => ({ ...p, z: { a: z, b: z }, ...extra }));

test('raised track over other track gets one bridge where it crosses', () => {
  const upper = lift(chain(4, { x: 200, y: 500, heading: 0 }), 75);
  const lower = chain(3, { x: 500, y: 200, heading: 90 }, 20);
  assert.equal(bridgeSites(upper).length, 0);
  const bridges = bridgeSites([...upper, ...lower]);
  assert.equal(bridges.length, 1);
  const b = bridges[0];
  assert.equal(b.model, 'girder');
  // the span covers the lower track (at x = 500) with room for abutments on both sides
  assert.ok(Math.min(b.x0, b.x1) < 500 - SUPPORT.lower - 10 && Math.max(b.x0, b.x1) > 500 + SUPPORT.lower + 10, `span ${b.x0}..${b.x1}`);
  assert.ok(Math.abs(b.y0 - 500) < 1 && Math.abs(b.y1 - 500) < 1);
  assert.ok(Math.hypot(b.x1 - b.x0, b.y1 - b.y0) < 200, 'a square crossing needs only a short span');
  // track that is only a little lower is not crossed on a bridge
  assert.equal(bridgeSites([...lift(upper, 20), ...lower]).length, 0);
});

test('a run given a bridge model is a bridge from end to end', () => {
  const upper = lift(chain(4, { x: 200, y: 500, heading: 0 }), 75, { bridge: 'truss' });
  const lower = chain(3, { x: 500, y: 200, heading: 90 }, 20);
  // also without any track underneath, and the straight pieces make one span
  for (const pieces of [upper, [...upper, ...lower]]) {
    const bridges = bridgeSites(pieces);
    assert.equal(bridges.length, 1);
    const b = bridges[0], ends = worldConnectors(upper[0]).concat(worldConnectors(upper[3])).map((c) => c.x);
    assert.equal(b.model, 'truss');
    assert.ok(Math.abs(Math.min(b.x0, b.x1) - Math.min(...ends)) < 5 && Math.abs(Math.max(b.x0, b.x1) - Math.max(...ends)) < 5, `span ${b.x0}..${b.x1}`);
  }
  // no piers under it
  assert.equal(pierSpots(upper).piers.length, 0);
  // a curve becomes short straight spans that stay on the track
  const curve: Placed[] = [];
  let target = { x: 300, y: 300, heading: 0 };
  for (let i = 0; i < 3; i++) {
    const p = attach(target, '24130', 'a', 60 + i);
    curve.push({ ...p, z: { a: 80, b: 80 }, bridge: 'girder' });
    target = worldConnectors(p).find((c) => c.conn === exitOf('24130', 'a'))!;
  }
  const spans = bridgeSites(curve);
  assert.ok(spans.length > 3, `${spans.length} spans`);
  assert.ok(spans.every((b) => b.model === 'girder' && Math.hypot(b.x1 - b.x0, b.y1 - b.y0) < 150));
});

test('an embankment replaces the piers and has sides at the usual slope', () => {
  const run = lift(chain(3, { x: 200, y: 500, heading: 0 }), 60, { bank: 'grass' });
  assert.equal(pierSpots(run).piers.length, 0);
  const runs = bankRuns(run);
  assert.ok(runs.length >= 3);
  const q = runs[0].pts[5];
  assert.ok(Math.abs(q.left - (SUPPORT.top + 60 * BANKS.grass.slope)) < 0.01);
  assert.equal(q.left, q.right);
  // a wall is far narrower at the foot
  const wall = bankRuns(lift(run, 60, { bank: 'brick' }))[0].pts[5];
  assert.ok(wall.left < SUPPORT.top + 10);
});

test('the embankment stops at a bridge and steepens beside lower track', () => {
  const upper = lift(chain(4, { x: 200, y: 500, heading: 0 }), 75, { bank: 'grass' });
  const lower = chain(3, { x: 500, y: 200, heading: 90 }, 20);
  const all = [...upper, ...lower];
  const pts = bankRuns(all).flatMap((r) => r.pts);
  assert.ok(pts.length > 0);
  assert.ok(pts.every((q) => Math.abs(q.x - 500) > SUPPORT.lower), 'no embankment on the lower track');
  // a track alongside on the table: the near side stops short of it
  const beside = chain(4, { x: 200, y: 500 - 120, heading: 0 }, 40);
  const side = bankRuns([...upper, ...beside]).flatMap((r) => r.pts);
  assert.ok(side.every((q) => q.right <= 120 - SUPPORT.lower + 0.01 && q.left > 120));
});
