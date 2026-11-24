import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyse, attach } from '../src/layout.ts';
import { BUILT_IN, loopRoom, motifById, motifFrom, motifRoom, motifs, motifTries, placeMotif, shortLoopNote } from '../src/motifs.ts';
import { sceneryProblems } from '../src/scenery.ts';
import { allRoleMotifs } from '../src/role-motifs.ts';

const big = [{ x: -1e5, y: -1e5 }, { x: 1e5, y: -1e5 }, { x: 1e5, y: 1e5 }, { x: -1e5, y: 1e5 }];

test('every built-in motif is laid without collisions, its scenery clear of the track', () => {
  assert.equal(motifs().filter((m) => !m.closed).length, BUILT_IN.length + allRoleMotifs(BUILT_IN).length);
  for (const m of motifs()) {
    const a = analyse(m.pieces, big);
    assert.equal([...a.collisions].filter((id) => !a.lowClearance.has(id)).length, 0, m.id);
    if (m.closed) { assert.equal(a.open.length, 0, `${m.id} is closed`); continue; }
    assert.ok(m.ends.length >= 1, m.id);
    const e = m.ends[0];
    assert.ok(Math.hypot(e.x, e.y) < 0.5 && Math.abs(e.heading - 180) < 0.5, `${m.id}: entry at the origin`);
    if (m.inline) {
      const out = m.ends[1];
      assert.ok(Math.abs(out.y) < 0.5 && Math.abs(out.heading) < 0.5 && out.x > 100, `${m.id}: through exit straight ahead`);
      assert.ok(Math.abs(m.span - out.x) < 0.5);
    }
    const bad = sceneryProblems(m.scenery, m.pieces, big, []);
    assert.equal(bad.track.size, 0, `${m.id}: scenery clear of the track`);
  }
});

test('a passing loop closes: only its two through ends are open', () => {
  for (const id of ['passing-loop', 'station-2', 'station-long']) assert.equal(motifs().find((m) => m.id === id)!.ends.length, 2, id);
});

test('every system with roles gets a passing loop and a station that close', () => {
  for (const sys of ['marklin-k', 'roco-geoline', 'piko-a', 'trix-c']) {
    const pre = sys === 'trix-c' ? 'trix-' : `${sys}-`;
    for (const id of sys === 'trix-c' ? ['passing-loop', 'station-2'] : ['passing-loop', 'station']) {
      const m = motifs().find((x) => x.id === pre + id);
      assert.ok(m, pre + id);
      assert.equal(m.ends.length, 2, pre + id);
      assert.ok(m.pieces.every((p) => p.article !== '24188'), `${pre + id}: no Märklin C pieces`);
    }
  }
});

test('placing a motif at an open end joins it to the layout, from either of its ends', () => {
  const start = attach({ x: 500, y: 300, heading: 30 }, '24188', 'a', 1);
  const out = analyse([start], big).open.find((o) => o.conn === 'b')!;
  for (const m of motifs().filter((x) => !x.closed)) for (let end = 0; end < Math.min(2, m.ends.length); end++) {
    const placed = placeMotif(m, end, out, 10);
    const a = analyse([start, ...placed.pieces], big);
    assert.equal(a.collisions.size, 0, `${m.id} end ${end}`);
    assert.equal(a.open.length, m.ends.length, `${m.id} end ${end}: the joint is closed`);
  }
});

test('a selection becomes a motif that can be placed again', () => {
  const st = motifs().find((m) => m.id === 'station-2')!;
  const world = placeMotif(st, 0, { x: 1000, y: 200, heading: 77 }, 50);
  const mine = motifFrom('My station', world.pieces, world.scenery)!;
  assert.equal(mine.pieces.length, st.pieces.length);
  assert.equal(mine.ends.length, 2);
  assert.ok(Math.hypot(mine.ends[0].x, mine.ends[0].y) < 0.5);
  const again = placeMotif(mine, 0, { x: 0, y: 0, heading: 0 }, 1);
  assert.equal(analyse(again.pieces, big).collisions.size, 0);
});

test('the figure eights are in the library: one on the level, one over a viaduct', () => {
  const ids = motifs().filter((m) => m.closed).map((m) => m.id);
  assert.deepEqual(ids.sort(), ['eight-level', 'eight-viaduct']);
  const via = motifs().find((m) => m.id === 'eight-viaduct')!;
  assert.ok(via.pieces.some((p) => p.z && Object.values(p.z).some((z) => z > 70)));
});

test('passing loops and stations are stretched to hold the longest train, and still close', () => {
  for (const id of ['passing-loop', 'station-2', 'lego-station', 'piko-a-passing-loop']) {
    const def = [...BUILT_IN, ...allRoleMotifs(BUILT_IN)].find((d) => d.id === id)!;
    const tries = motifTries(id, 1015);
    assert.ok(tries.length > 1, `${id}: a longer version to try first`);
    assert.equal(tries[tries.length - 1].id, id, `${id}: the motif as drawn comes last`);
    const m = tries[0], room = motifRoom(m);
    assert.ok(room >= 1015 + 60 && loopRoom(def) < room, `${id}: ${room} mm holds the train`);
    const a = analyse(m.pieces, big);
    assert.equal(a.open.length, 2, `${id}: only the two ends of the through track are open`);
    assert.equal(a.collisions.size, 0);
    // platforms run along the longer tracks
    if (id.includes('station')) assert.ok(m.scenery.length > motifById(id)!.scenery.length);
  }
  // a train that fits already: the motif as it is
  assert.deepEqual(motifTries('station-long', 400).map((m) => m.id), ['station-long']);
  assert.match(shortLoopNote([motifById('passing-loop')!], 1015), /up to 548 mm/);
  assert.equal(shortLoopNote([motifTries('passing-loop', 1015)[0]], 1015), '');
});
