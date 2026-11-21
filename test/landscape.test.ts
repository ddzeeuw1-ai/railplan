import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crossings, populate, sceneryProblems, snapPlatform, type Area } from '../src/scenery.ts';
import { fitTerrain, heightAt, isFlat, makeTerrain, sculpt, shownHeight, trackSamples, tunnels } from '../src/terrain.ts';
import { attach, exitOf, worldConnectors, type Placed } from '../src/layout.ts';
import { presets, pointInPolygon } from '../src/table.ts';

const line = (n: number, start = { x: 300, y: 600, heading: 0 }): Placed[] => {
  const out: Placed[] = []; let cur = start;
  for (let i = 0; i < n; i++) { const p = attach(cur, '24188', 'a', i + 1); out.push(p); cur = worldConnectors(p).find((c) => c.conn === exitOf('24188', 'a'))!; }
  return out;
};
const table = presets.rechthoek(2400, 1200);

test('perron klikt naast een recht railstuk, aan de kant van de cursor, en staat vrij van het spoor', () => {
  const track = line(3);
  const up = snapPlatform('perron', { x: 400, y: 660 }, track)!, down = snapPlatform('perron', { x: 600, y: 560 }, track)!;
  assert.deepEqual([Math.round(up.x), Math.round(up.y), up.rot, up.w], [394, 654, 0, 188.3]);
  assert.deepEqual([Math.round(down.x), Math.round(down.y), down.rot], [582, 546, 180]);
  assert.equal(snapPlatform('perron', { x: 400, y: 900 }, track), null);
  assert.equal(snapPlatform('huis', { x: 400, y: 660 }, track), null);
  const end = snapPlatform('perroneind', { x: 310, y: 650 }, track)!;
  assert.deepEqual([Math.round(end.x), end.w], [347, 94.2]);
  const items = [up, down, end].map((s, i) => ({ id: i + 1, kind: i === 2 ? 'perroneind' : 'perron', ...s }));
  assert.equal(sceneryProblems(items, track, table, []).track.size, 0);
});

test('bos en dorp vullen hun vlak, wijken voor het spoor en zijn herhaalbaar', () => {
  const track = line(6);
  const bos: Area = { id: 1, kind: 'bos', pts: [{ x: 200, y: 300 }, { x: 1400, y: 300 }, { x: 1400, y: 900 }, { x: 200, y: 900 }] };
  const trees = populate(bos, track);
  assert.ok(trees.length > 60);
  assert.ok(trees.every((t) => pointInPolygon(t, bos.pts)));
  assert.equal(sceneryProblems(trees, track, table, []).track.size, 0);
  assert.deepEqual(populate(bos, track), trees);
  const dorp = populate({ ...bos, id: 2, kind: 'dorp' }, track);
  assert.ok(dorp.length >= 6 && dorp.every((h) => h.kind === 'huis' || h.kind === 'schuur'));
  assert.equal(populate({ id: 3, kind: 'meer', pts: bos.pts }, track).length, 0);
});

test('spoor over een rivier geeft een brug, over een weg een overweg', () => {
  const track = line(6);
  const river: Area = { id: 1, kind: 'rivier', pts: [{ x: 700, y: 200 }, { x: 700, y: 1000 }] };
  const road: Area = { id: 2, kind: 'weg', pts: [{ x: 1100, y: 200 }, { x: 1150, y: 1000 }] };
  const c = crossings([river, road, { id: 3, kind: 'rivier', pts: [{ x: 1800, y: 200 }, { x: 1800, y: 1000 }] }], track);
  assert.deepEqual(c.map((x) => [x.kind, Math.round(x.x / 10) * 10]), [['brug', 700], ['overweg', 1120]]);
});

test('terrein boetseren, en een tunnel waar de berg over het spoor ligt', () => {
  const t = makeTerrain(table);
  assert.ok(isFlat(t));
  for (let i = 0; i < 12; i++) sculpt(t, 800, 600, 250, 15, 'op');
  assert.ok(Math.abs(heightAt(t, 800, 600) - 180) < 1);
  assert.ok(heightAt(t, 800, 800) > 5 && heightAt(t, 800, 800) < 60);
  assert.equal(heightAt(t, 800, 900), 0);
  assert.equal(heightAt(t, -50, 600), 0);
  const track = line(8);
  const tn = tunnels(track, t);
  assert.equal(tn.portals.length, 2);
  assert.ok(tn.length > 200 && tn.length < 500);
  assert.ok(tn.pieces.size >= 2);
  // naast open spoor is het terrein afgegraven, boven de tunnel blijft het staan
  const samples = trackSamples(track, t);
  const open = samples.find((s) => !s.tunnel && heightAt(t, s.x, s.y) > 10)!;
  assert.ok(shownHeight(t, open.x, open.y + 10, samples) <= 0.01);
  assert.ok(shownHeight(t, 800, 600, samples) > 150);
  // afgraven en gladstrijken
  for (let i = 0; i < 30; i++) sculpt(t, 800, 600, 300, 15, 'af');
  assert.ok(isFlat(t));
  sculpt(t, 800, 600, 60, 100, 'op');
  const peak = heightAt(t, 800, 600);
  sculpt(t, 800, 600, 200, 20, 'glad');
  assert.ok(heightAt(t, 800, 600) < peak);
  // een andere tafelmaat: hoogtes blijven op hun plek
  const wide = fitTerrain(t, presets.rechthoek(3000, 1500));
  assert.ok(Math.abs(heightAt(wide, 800, 600) - heightAt(t, 800, 600)) < 0.01);
  assert.equal(tunnels(track, makeTerrain(table)).portals.length, 0);
});

test('terrain stays on the table, a dip over a tunnel keeps it closed, and ground can be painted', async () => {
  const { edgeLimit, clampTerrain, paint, makeSurface, surfaceAt, fitSurface, isBlank } = await import('../src/terrain.ts');
  const t = makeTerrain(table), limit = edgeLimit(table, [{ id: 1, kind: 'circle', x: 1800, y: 600, r: 150 }]);
  for (let i = 0; i < 20; i++) sculpt(t, 30, 600, 250, 20, 'op', limit);   // a hill right at the left edge
  for (let i = 0; i < 20; i++) sculpt(t, 1800, 600, 250, 20, 'op', limit); // and one around the hole
  assert.equal(heightAt(t, 0, 600), 0);
  assert.ok(heightAt(t, 50, 600) <= 50 * 1.4 + 0.01);
  assert.equal(heightAt(t, 1800, 600), 0);
  assert.ok(heightAt(t, 150, 600) > 150);
  // a smaller table cuts the hill back
  const small = presets.rechthoek(1200, 1200);
  clampTerrain(t, edgeLimit(small, []));
  assert.ok(heightAt(t, 1150, 600) <= 50 * 1.4 + 0.01);
  // two peaks with a saddle between them over one straight line: one tunnel, two mouths
  const ridge = makeTerrain(table);
  for (let i = 0; i < 14; i++) { sculpt(ridge, 720, 600, 220, 15, 'op'); sculpt(ridge, 1080, 600, 220, 15, 'op'); }
  const track = line(10, { x: 200, y: 600, heading: 0 });
  assert.equal(tunnels(track, ridge).portals.length, 2);
  // painting
  const sf = makeSurface(table);
  assert.ok(isBlank(sf));
  paint(sf, 500, 500, 100, 3, (x, y) => limit(x, y) > 0);
  assert.equal(surfaceAt(sf, 500, 500), 3);
  assert.equal(surfaceAt(sf, 700, 500), 0);
  paint(sf, 0, 500, 100, 3, (x, y) => limit(x, y) > 0);
  assert.equal(surfaceAt(sf, -10, 500), 0);
  assert.equal(surfaceAt(fitSurface(sf, presets.rechthoek(3000, 1500)), 500, 500), 3);
});
