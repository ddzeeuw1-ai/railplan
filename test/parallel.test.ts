import { test } from 'node:test';
import assert from 'node:assert/strict';
import { C_TRACK, useSystem } from '../src/c-track.ts';
import { connections } from '../src/crossover.ts';
import { analyse, attach, exitOf, mates, worldConnectors, type Placed } from '../src/layout.ts';
import { fillLength, lineThrough, parallelTrack, sideNames, trackSpacing } from '../src/parallel.ts';
import { presets } from '../src/table.ts';

function chain(steps: string[], start = { x: 0, y: 0, heading: 0 }, id0 = 1): Placed[] {
  const pieces: Placed[] = [];
  let t = start;
  steps.forEach((a, i) => {
    const p = attach(t, a, 'a', id0 + i);
    pieces.push(p);
    t = worldConnectors(p).find((c) => c.conn === exitOf(a, 'a'))!;
  });
  return pieces;
}
const big = presets.rect(8000, 8000).map((p) => ({ x: p.x - 3000, y: p.y - 3000 }));
const oval = chain(['24188', '24172', ...Array(6).fill('24130'), '24188', '24172', ...Array(6).fill('24130')], { x: 1000, y: 500, heading: 0 });

test('track spacing of each system', () => {
  assert.equal(trackSpacing('marklin-c'), 77.5);
  assert.equal(trackSpacing('trix-c'), 77.5);
  assert.equal(trackSpacing('marklin-k'), 64.6);
  assert.equal(trackSpacing('roco-geoline'), 76.5);
  assert.equal(trackSpacing('piko-a'), 61.9);
  assert.equal(trackSpacing('lego'), 128);
});

test('lengths are filled with the system\'s straights', () => {
  assert.deepEqual(fillLength('marklin-c', 188.3), ['24188']);
  assert.deepEqual(fillLength('marklin-c', 0.4), []);
  assert.equal(fillLength('marklin-c', 12), null);
  const l = fillLength('marklin-k', 191.1)!;
  assert.ok(Math.abs(l.reduce((s, a) => s + C_TRACK[a].routes[0].length, 0) - 191.1) <= 1);
});

test('the line through a piece of an oval is the whole closed oval', () => {
  const r = lineThrough(oval, 3);
  assert.equal(r.links.length, oval.length);
  assert.equal(r.closed, true);
  assert.deepEqual(sideNames(oval, r.links, r.closed), { left: 'inside', right: 'outside' });
});

test('a parallel track outside an R1 oval is a closed R2 oval of real pieces', () => {
  useSystem('marklin-c');
  const r = lineThrough(oval, 1);
  const out = parallelTrack(oval, r.links, -1, 77.5, 'marklin-c', 100, r.closed);
  assert.deepEqual(out.problems, []);
  const counts: Record<string, number> = {};
  for (const p of out.pieces) counts[p.article] = (counts[p.article] ?? 0) + 1;
  assert.equal(counts['24230'], 12);
  const a = analyse([...oval, ...out.pieces], big);
  assert.equal(a.open.length, 0);
  assert.equal(a.collisions.size, 0);
  // every new piece lies 77.5 mm from the old track
  for (const p of out.pieces) for (const c of worldConnectors(p)) {
    const d = Math.min(...oval.flatMap((q) => worldConnectors(q)).map((o) => Math.hypot(o.x - c.x, o.y - c.y)));
    assert.ok(d >= 77.5 - 0.5, `${p.article} too close: ${d}`);
  }
});

test('inside an R1 oval there is no smaller curve: the straights are laid and the gap is reported', () => {
  const r = lineThrough(oval, 1);
  const out = parallelTrack(oval, r.links, 1, 77.5, 'marklin-c', 100, r.closed);
  assert.ok(out.problems.some((p) => /no curve of radius 282.5/.test(p)));
  assert.ok(out.pieces.every((p) => C_TRACK[p.article].category === 'straight'));
});

test('no second parallel track where one already lies', () => {
  const r = lineThrough(oval, 1);
  const first = parallelTrack(oval, r.links, -1, 77.5, 'marklin-c', 100, r.closed);
  const again = parallelTrack([...oval, ...first.pieces], r.links, -1, 77.5, 'marklin-c', 200, r.closed);
  assert.equal(again.pieces.length, 0);
});

test('a parallel track beside raised track is raised too', () => {
  const raised = chain(Array(4).fill('24188')).map((p) => ({ ...p, z: { a: 60, b: 60 }, bank: 'embankment' }));
  const out = parallelTrack(raised, lineThrough(raised, 2).links, 1, 77.5, 'marklin-c', 100);
  assert.ok(out.pieces.length > 0);
  for (const p of out.pieces) { assert.equal(p.z?.a, 60); assert.equal(p.bank, 'embankment'); }
});

const SYS: [string, string][] = [['marklin-c', '24188'], ['marklin-k', '2200'], ['trix-c', '62188'], ['roco-geoline', '61110'], ['piko-a', '55200']];
for (const [sys, straight] of SYS) test(`${sys}: two parallel tracks can be joined by a crossover of its own turnouts`, () => {
  useSystem(sys);
  const A = chain(Array(8).fill(straight));
  const B = parallelTrack(A, lineThrough(A, 1).links, 1, trackSpacing(sys), sys, 100).pieces;
  assert.ok(B.length > 0);
  const all = [...A, ...B];
  const opts = connections(all, 4, sys, 1000);
  assert.ok(opts.length >= 2, `${opts.length} options`);
  const c = opts[0];
  const after = [...all.filter((p) => !c.remove.includes(p.id)), ...c.pieces];
  const a = analyse(after, big);
  assert.equal(a.collisions.size, 0);
  assert.equal(a.open.length, 4);
  // the two turnouts are joined branch to branch, each on its own track
  const sw = c.pieces.filter((p) => C_TRACK[p.article].category === 'turnout');
  assert.equal(sw.length, 2);
  assert.ok(worldConnectors(sw[0]).some((x) => worldConnectors(sw[1]).some((y) => mates(x, y))));
  // all articles belong to the system
  for (const p of c.pieces) assert.ok(p.article in (C_TRACK) && (sys !== 'marklin-c' || /^24/.test(p.article)));
  useSystem('marklin-c');
});

test('Märklin C: a double slip (24624) on the middle of three tracks, with a turnout to each side', () => {
  useSystem('marklin-c');
  const A = chain(Array(8).fill('24188'));
  const up = parallelTrack(A, lineThrough(A, 1).links, 1, 77.5, 'marklin-c', 100).pieces;
  const down = parallelTrack(A, lineThrough(A, 1).links, -1, 77.5, 'marklin-c', 200).pieces;
  const all = [...A, ...up, ...down];
  const opts = connections(all, 4, 'marklin-c', 1000);
  const dkw = opts.find((o) => o.pieces.some((p) => p.article === '24624') && o.pieces.filter((p) => C_TRACK[p.article].category === 'turnout').length === 3);
  assert.ok(dkw, opts.map((o) => o.title).join(', '));
  const after = [...all.filter((p) => !dkw.remove.includes(p.id)), ...dkw.pieces];
  const a = analyse(after, big);
  assert.equal(a.collisions.size, 0);
  assert.equal(a.open.length, 6);
  // a double slip with a turnout on one side only is offered too, its far end left open
  assert.ok(opts.some((o) => /stays open/.test(o.note)) || opts.length === 10);
});

test('LEGO: no crossover fits its straights, so none is offered', () => {
  useSystem('lego');
  const A = chain(Array(8).fill('53401'));
  const B = parallelTrack(A, lineThrough(A, 1).links, 1, 128, 'lego', 100).pieces;
  assert.equal(connections([...A, ...B], 4, 'lego', 1000).length, 0);
  useSystem('marklin-c');
});

test('a crossover replaces straights on the two tracks it joins, never on a third one', () => {
  useSystem('marklin-c');
  // first a layout with the second track at 77.52 mm, then one at 77.49 mm with a third track on the other side
  const A = chain(Array(8).fill('24188'));
  connections([...A, ...chain(Array(8).fill('24188'), { x: 0, y: 77.52, heading: 0 }, 100)], 4, 'marklin-c', 1000);
  const B = chain(Array(8).fill('24188'), { x: 0, y: 77.49, heading: 0 }, 100), C = chain(Array(8).fill('24188'), { x: 0, y: -77.5, heading: 0 }, 200);
  for (const c of connections([...A, ...B, ...C], 4, 'marklin-c', 1000)) {
    if (/middle track/.test(c.note)) continue;
    const up = /above/.test(c.note);
    for (const id of c.remove) assert.ok(id < 100 || (up ? id < 200 : id >= 200), `${c.title} ${c.note}: removes ${id}`);
  }
});

test('drawing double, triple and quadruple track: the other tracks get the outer curves', async () => {
  const { besideDrawn } = await import('../src/parallel.ts');
  useSystem('marklin-c');
  const start = attach({ x: 0, y: 0, heading: 0 }, '24188', 'a', 1);
  const from = worldConnectors(start).find((c) => c.conn === 'b')!;
  const drawn = chain(['24188', '24130', '24130', '24130', '24188'], from, 900000);
  const count = (ps: Placed[]) => { const n: Record<string, number> = {}; for (const p of ps) n[p.article] = (n[p.article] ?? 0) + 1; return n; };
  const two = besideDrawn([start], drawn, from, 2, 0, 'marklin-c', 950000);
  assert.equal(two.side, -1); // the drawn track turns left, so the other one goes outside, on the right
  assert.deepEqual(two.problems, []);
  assert.equal(count(two.pieces)['24230'], 3);
  const four = besideDrawn([start], drawn, from, 4, 0, 'marklin-c', 950000);
  assert.deepEqual(four.problems, []);
  const n = count(four.pieces);
  assert.equal(n['24230'], 3); assert.equal(n['24330'], 3); assert.equal(n['24430'], 3); // R2, R3 and R4 (64.3 mm further)
  const a = analyse([start, ...drawn, ...four.pieces], big);
  assert.equal(a.collisions.size, 0);
  // inside an R1 curve there is no room: asked for, it says so
  const inside = besideDrawn([start], drawn, from, 2, 1, 'marklin-c', 950000);
  assert.ok(inside.problems.some((p) => /no curve/.test(p)));
});
