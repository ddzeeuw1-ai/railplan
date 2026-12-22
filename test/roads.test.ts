import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attach, exitOf, type Placed, worldConnectors } from '../src/layout.ts';
import { buildGround } from '../src/land.ts';
import { Buckets } from '../src/near.ts';
import { crossingPosts, followRoad, joinRoadEnds, junctions, nearestOn, POST_CLEAR, roadPortals, roadProfiles, roadTunnelRuns, snapRoadEnd } from '../src/roads.ts';
import { type Area, populate } from '../src/scenery.ts';
import { signalSpot, type SignalPose, type Yard } from '../src/signal-spot.ts';
import { presets } from '../src/table.ts';
import { edgeDistance, heightAt, makeTerrain, sculpt, trackSamples } from '../src/terrain.ts';
import { pointInPolygon } from '../src/table.ts';

const table = presets.rect(2400, 1200);
const road = (id: number, ...pts: [number, number][]): Area => ({ id, kind: 'road', pts: pts.map(([x, y]) => ({ x, y })) });
const line = (n: number, y: number, first = 1, x = 300): Placed[] => {
  const out: Placed[] = []; let cur = { x, y, heading: 0 };
  for (let i = 0; i < n; i++) { const p = attach(cur, '24188', 'a', first + i); out.push(p); cur = worldConnectors(p).find((c) => c.conn === exitOf('24188', 'a'))!; }
  return out;
};
const hill = () => { const t = makeTerrain(table); for (let i = 0; i < 12; i++) sculpt(t, 1200, 600, 300, 15, 'raise'); return t; };

test('a road end let go near another road joins it, and moves along with it', () => {
  const main = road(1, [200, 600], [2200, 600]);
  const p = snapRoadEnd({ x: 1000, y: 585 }, [main], 2);
  assert.deepEqual(p, { x: 1000, y: 600 });
  assert.deepEqual(snapRoadEnd({ x: 1000, y: 400 }, [main], 2), { x: 1000, y: 400 }, 'not from far off');
  const side = { ...road(2, [1000, 100], [1000, 590]) };
  side.pts = joinRoadEnds(side.pts, [main, side], 2);
  assert.equal(side.pts[1].y, 600);
  assert.equal(side.pts[0].y, 100);
  const js = junctions(roadProfiles([main, side], null, []));
  assert.equal(js.length, 1);
  assert.ok(Math.hypot(js[0].x - 1000, js[0].y - 600) < 2);
  // the main road moves: the side road stays attached
  const before = { ...main, pts: main.pts.slice() };
  main.pts = main.pts.map((q) => ({ x: q.x, y: q.y + 80 }));
  followRoad(before, [main, side]);
  assert.ok(Math.abs(side.pts[1].y - 680) < 2);
});

test('two roads that cross make one junction', () => {
  assert.equal(junctions(roadProfiles([road(1, [200, 600], [2200, 600]), road(2, [900, 100], [1100, 1100])], null, [])).length, 1);
});

test('a road goes through a hill in a tunnel, or over it when asked', () => {
  const t = hill(), r = road(1, [100, 600], [2300, 600]);
  const [through] = roadProfiles([r], t, []);
  assert.equal(roadTunnelRuns(through).length, 1);
  assert.equal(roadPortals([through]).length, 2);
  assert.ok(Math.max(...through.pts.map((q) => q.z)) < 30, 'stays low');
  const [over] = roadProfiles([{ ...r, climb: true }], t, []);
  assert.equal(roadTunnelRuns(over).length, 0);
  assert.ok(Math.max(...over.pts.map((q) => q.z)) > heightAt(t, 1200, 600) - 30, 'climbs the hill');
  // the hill above the tunnel is left alone, and there is a portal at each end
  const g = buildGround({ terrain: t, pieces: [], areas: [r], table, holes: [] });
  assert.equal(g.gates.length, 2);
  assert.ok(g.at(1200, 600) > heightAt(t, 1200, 600) - 5);
  // flat ground: no tunnel
  assert.equal(roadPortals(roadProfiles([r], null, [])).length, 0);
});

test('level crossing signs stand beside the road, off every track, one for each side', () => {
  const single = line(8, 600), double = [...line(8, 600), ...line(8, 677.5, 20)];
  for (const pieces of [single, double]) for (const lean of [0, 150, 400]) {
    const roads = roadProfiles([road(1, [1000 - lean, 200], [1000 + lean, 1050])], null, pieces);
    const posts = crossingPosts(roads, pieces);
    assert.equal(posts.length, 2, `lean ${lean}`);
    const track = trackSamples(pieces, null, 10);
    for (const q of posts) {
      assert.ok(track.every((s) => Math.hypot(s.x - q.x, s.y - q.y) >= POST_CLEAR - 1), `on the track, lean ${lean}`);
      assert.ok(nearestOn(roads[0].pts, q.x, q.y).d > roads[0].half, `on the road, lean ${lean}`);
    }
    // one on each side of the track
    assert.ok(Math.min(...posts.map((q) => q.y)) < 600 && Math.max(...posts.map((q) => q.y)) > 600);
  }
});

test('forests and villages stay on the table and follow their density', () => {
  const wood: Area = { id: 1, kind: 'forest', pts: [{ x: -300, y: -300 }, { x: 900, y: -300 }, { x: 900, y: 700 }, { x: -300, y: 700 }] };
  const trees = populate(wood, [], [], [], table);
  assert.ok(trees.length > 20);
  assert.ok(trees.every((q) => pointInPolygon(q, table)));
  const thin = populate({ ...wood, density: 0.4 }, [], [], [], table), thick = populate({ ...wood, density: 2 }, [], [], [], table);
  assert.ok(thin.length < trees.length * 0.7 && thick.length > trees.length * 1.3, `${thin.length} < ${trees.length} < ${thick.length}`);
  assert.ok(populate({ ...wood, kind: 'village' }, [], [], [], table).every((q) => pointInPolygon(q, table)));
});

test('signals never stand on a track, on a road, on each other or off the table', () => {
  const pieces = [...line(8, 30), ...line(8, 107.5, 20), ...line(2, 184, 40)];
  // a turnout in the middle track
  pieces.push(attach({ x: 300, y: 400, heading: 0 }, '24611', 'a', 60));
  const roads = roadProfiles([road(1, [1050, 0], [1050, 900])], null, pieces);
  const yard: Yard = { pieces, table, holes: [], roads, lego: false, track: new Buckets(trackSamples(pieces, null, 10)) };
  const done: SignalPose[] = [], samples = trackSamples(pieces, null, 5), edge = edgeDistance(table, []);
  for (const p of pieces) for (const c of worldConnectors(p)) {
    const s = signalSpot({ piece: p.id, conn: c.conn }, yard, done)!;
    const where = `${p.id}:${c.conn}`;
    assert.ok(samples.every((q) => Math.hypot(q.x - s.x, q.y - s.y) > 23), `${where} on a track`);
    assert.ok(nearestOn(roads[0].pts, s.x, s.y).d > roads[0].half, `${where} on the road`);
    assert.ok(edge(s.x, s.y) > 0, `${where} off the table`);
    assert.ok(done.every((q) => Math.hypot(q.x - s.x, q.y - s.y) > 10), `${where} on another signal`);
    done.push(s);
  }
});
