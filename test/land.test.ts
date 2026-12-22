import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGround, PORTAL } from '../src/land.ts';
import { heightAt, makeTerrain, sculpt, tunnels } from '../src/terrain.ts';
import { attach, exitOf, worldConnectors, type Placed } from '../src/layout.ts';
import { presets } from '../src/table.ts';
import { crossings, groundLines, onGroundLine, type Area } from '../src/scenery.ts';
import { bridgeSites } from '../src/supports.ts';
import { pierSpots } from '../src/elevation.ts';

const line = (n: number, start = { x: 300, y: 600, heading: 0 }): Placed[] => {
  const out: Placed[] = []; let cur = start;
  for (let i = 0; i < n; i++) { const p = attach(cur, '24188', 'a', i + 1); out.push(p); cur = worldConnectors(p).find((c) => c.conn === exitOf('24188', 'a'))!; }
  return out;
};
const table = presets.rect(2400, 1200);
const hill = (x: number, y: number, times = 12) => {
  const t = makeTerrain(table);
  for (let i = 0; i < times; i++) sculpt(t, x, y, 250, 15, 'raise');
  return t;
};

test('the portal block sits in the hill: ground down in front, up to the block top behind it', () => {
  const t = hill(800, 600), track = line(8);
  const g = buildGround({ terrain: t, pieces: track, areas: [], table, holes: [] });
  assert.equal(g.gates.length, 2);
  for (const gt of g.gates) {
    const front = { x: gt.x - gt.ix * 6, y: gt.y - gt.iy * 6 };
    // in front of the face, across the whole block, the ground is at track level
    for (const lat of [gt.lo + 12, 0, gt.hi - 12]) assert.ok(g.at(front.x + gt.nx * lat, front.y + gt.ny * lat) <= gt.z + 1, 'apron in front');
    // behind the block the hill is at least as high as the block, so there is no gap above it
    const behind = { x: gt.x + gt.ix * (PORTAL.depth - 4), y: gt.y + gt.iy * (PORTAL.depth - 4) };
    assert.ok(g.at(behind.x, behind.y) >= gt.z + gt.top - 4, 'hill meets the block top');
    assert.ok(gt.top >= PORTAL.minTop && gt.top <= PORTAL.maxTop);
  }
  // over the middle of the tunnel the mountain is untouched
  assert.ok(Math.abs(g.at(800, 600) - heightAt(t, 800, 600)) < 2);
});

test('rivers and lakes carve their bed; roads are levelled and keep their height', () => {
  const t = hill(1200, 600, 10);
  const river: Area = { id: 1, kind: 'river', pts: [{ x: 1200, y: 200 }, { x: 1200, y: 1000 }], width: 70 };
  const road: Area = { id: 2, kind: 'road', pts: [{ x: 700, y: 650 }, { x: 1700, y: 650 }], width: 40, climb: true };
  const lake: Area = { id: 3, kind: 'lake', pts: [{ x: 1300, y: 450 }, { x: 1400, y: 450 }, { x: 1400, y: 520 }, { x: 1300, y: 520 }] };
  const g = buildGround({ terrain: t, pieces: [], areas: [river, road, lake], table, holes: [] });
  assert.ok(heightAt(t, 1200, 560) > 100);
  assert.equal(g.at(1200, 560), 0, 'river bed at the table');
  assert.equal(g.at(1350, 485), 0, 'lake bed at the table');
  assert.ok(g.at(1200, 850) <= 1);
  // the road crosses the river at its own level, as on a bridge, and the ground under it is level across
  const r = g.roads[0], mid = r.pts.reduce((a, p) => (Math.abs(p.x - 1200) < Math.abs(a.x - 1200) ? p : a));
  assert.ok(mid.z > 100, `road stays up over the river (${mid.z})`);
  const at = r.pts.find((p) => Math.abs(p.x - 950) < 5)!;
  assert.ok(Math.abs(g.at(950, 650 + 15) - g.at(950, 650 - 15)) < 3, 'level across the road');
  assert.ok(Math.abs(at.z - g.at(950, 650)) < 3, 'the road lies on its ground');
});

test('without terrain the ground is the flat table, and tunnels need a hill', () => {
  const g = buildGround({ terrain: null, pieces: line(4), areas: [{ id: 1, kind: 'road', pts: [{ x: 100, y: 100 }, { x: 600, y: 100 }] }], table, holes: [] });
  assert.equal(g.at(500, 500), 0);
  assert.equal(g.gates.length, 0);
  assert.ok(g.roads[0].pts.every((p) => p.z === 0));
  assert.equal(tunnels(line(4), makeTerrain(table)).portals.length, 0);
});

test('a long straight can be replaced by a turnout and a shorter straight', async () => {
  const { pairReplacements } = await import('../src/layout.ts');
  const { C_TRACK } = await import('../src/c-track.ts');
  // 24360 between two 24188s
  const a = line(1)[0];
  const mid = attach(worldConnectors(a).find((c) => c.conn === 'b')!, '24360', 'a', 2);
  const b = attach(worldConnectors(mid).find((c) => c.conn === 'b')!, '24188', 'a', 3);
  const pairs = pairReplacements(mid, [a, mid, b], Object.keys(C_TRACK), 4);
  const names = pairs.map(([p, q]) => [p.article, q.article].sort().join('+'));
  assert.ok(names.includes('24172+24611'), names.join(' '));
  assert.ok(names.includes('24172+24188'));
  // the pair joins both neighbours: one keeps the old id, the other gets the new one
  for (const [p, q] of pairs) assert.deepEqual([p.id, q.id], [2, 4]);
  // no doubles
  assert.equal(new Set(pairs.map(([p, q]) => JSON.stringify([p.article, Math.round(p.x), Math.round(p.y), q.article, Math.round(q.x), Math.round(q.y)]))).size, pairs.length);
});

test('raised track over a road is a bridge, not a level crossing: the road stays on the ground', () => {
  const high = line(6).map((p) => ({ ...p, z: { a: 80, b: 80 } }));
  const road: Area = { id: 1, kind: 'road', pts: [{ x: 400, y: 300 }, { x: 600, y: 600 }, { x: 900, y: 900 }] };
  assert.equal(crossings([road], high).length, 0, 'no level crossing under raised track');
  const g = buildGround({ terrain: null, pieces: high, areas: [road], table, holes: [] });
  assert.ok(g.roads[0].pts.every((p) => p.z === 0), 'the road keeps to the table');
  // the raised track gets a bridge over the road, and no pier stands on it
  const lines = groundLines([road]);
  assert.ok(bridgeSites(high, lines).length > 0, 'a bridge over the road');
  for (const pr of pierSpots(high, (x, y) => onGroundLine(lines, x, y, 8)).piers) assert.ok(!onGroundLine(lines, pr.x, pr.y), 'pier on the road');
});

test('a road climbs evenly to a level crossing and back down, without steps', () => {
  const low = line(6);
  const road: Area = { id: 1, kind: 'road', pts: [{ x: 300, y: 300 }, { x: 600, y: 600 }, { x: 700, y: 900 }] };
  assert.equal(crossings([road], low).filter((c) => c.kind === 'level').length, 1);
  const g = buildGround({ terrain: null, pieces: low, areas: [road], table, holes: [] });
  const pts = g.roads[0].pts;
  assert.ok(Math.max(...pts.map((p) => p.z)) > 7, 'rises to the rails');
  for (let i = 1; i < pts.length; i++) assert.ok(Math.abs(pts[i].z - pts[i - 1].z) <= Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) * 0.13, `step at ${i}`);
});
