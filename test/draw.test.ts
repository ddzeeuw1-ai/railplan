import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyse, attach, exitOf, worldConnectors, type Placed } from '../src/layout.ts';
import { drawPath, greedyPath, snapPlacement, turnoutConnect } from '../src/draw.ts';
import { step } from '../src/close.ts';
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
const curves = (n: number) => Array.from({ length: n }, () => ['24130'] as [string]);
const table = presets.rechthoek(2400, 1200);
const openEnds = (pieces: Placed[]) => analyse(pieces, table).open;

test('sturen naar een punt komt er dichtbij uit, ook opzij en schuin achter', () => {
  for (const target of [{ x: 900, y: 0 }, { x: 600, y: 500 }, { x: 300, y: -700 }, { x: -400, y: 600 }]) {
    const end = greedyPath({ x: 0, y: 0, heading: 0 }, target).reduce(step, { x: 0, y: 0, heading: 0 });
    assert.ok(Math.hypot(end.x - target.x, end.y - target.y) < 110, `${target.x},${target.y}: ${Math.hypot(end.x - target.x, end.y - target.y).toFixed(0)}`);
  }
});

test('trekken naar een ander open uiteinde sluit een klein gat precies', () => {
  const open = chain([['24188'], ['24172'], ...curves(6), ['24188'], ['24172'], ...curves(4)]);
  const [a, b] = [openEnds(open).find((c) => c.piece === open.at(-1)!.id)!, openEnds(open).find((c) => c.piece === 1)!];
  const d = drawPath(open, a, b, b, table, [], '24130', 500);
  assert.ok(d.connected && d.clean);
  assert.equal(analyse([...open, ...d.pieces], table).open.length, 0);
});

test('trekken sluit ook een groot gat (halve ovaal ontbreekt)', () => {
  const half = chain([['24188'], ['24172'], ...curves(6), ['24188']]);
  const ends = openEnds(half);
  const a = ends.find((c) => c.piece === half.at(-1)!.id)!, b = ends.find((c) => c.piece === 1)!;
  const d = drawPath(half, a, b, b, table, [], '24130', 500);
  assert.ok(d.connected, 'niet aangesloten');
  const after = analyse([...half, ...d.pieces], table);
  assert.deepEqual([after.open.length, after.collisions.size], [0, 0]);
});

test('zonder doel volgt het spoor de cursor en blijft het einde open', () => {
  const start = chain([['24188']]);
  const a = openEnds(start).find((c) => c.conn === 'b')!;
  const d = drawPath(start, a, { x: 1900, y: 700 }, null, table, [], '24130', 500);
  assert.equal(d.connected, false);
  assert.ok(d.pieces.length >= 3);
  assert.equal(analyse([...start, ...d.pieces], table).open.length, 2);
});

test('een bocht boven een open uiteinde klikt vast aan de kant van de cursor', () => {
  const start = chain([['24188']], { x: 1000, y: 600, heading: 0 });
  const open = openEnds(start), end = open.find((c) => c.conn === 'b')!;
  const left = snapPlacement('24130', { x: end.x + 90, y: end.y + 40 }, 0, open, 150, 9);
  const right = snapPlacement('24130', { x: end.x + 90, y: end.y - 40 }, 0, open, 150, 9);
  assert.deepEqual([left.via, right.via], ['a', 'b']);
  assert.equal(analyse([...start, left.placed], table).open.length, 2);
  const loose = snapPlacement('24130', { x: 300, y: 300 }, 30, open, 150, 9);
  assert.equal(loose.target, null);
  assert.equal(analyse([...start, loose.placed], table).open.length, 4);
});

test('met alleen eigen stukken gebruikt het tekenen niets wat er niet (meer) is', () => {
  const half = chain([['24188'], ['24172'], ...curves(6), ['24188']]);
  const ends = openEnds(half);
  const a = ends.find((c) => c.piece === half.at(-1)!.id)!, b = ends.find((c) => c.piece === 1)!;
  const left = { '24130': 6, '24188': 3, '24172': 1, '24077': 2 };
  const d = drawPath(half, a, b, b, table, [], '24130', 500, left);
  assert.ok(d.connected && d.clean, 'sluit niet met de eigen stukken');
  const n = new Map<string, number>();
  for (const p of d.pieces) n.set(p.article, (n.get(p.article) ?? 0) + 1);
  for (const [art, k] of n) assert.ok(k <= (left as Record<string, number>)[art], `${k}x ${art}`);
  // zonder bochten in voorraad komt er alleen recht spoor
  const straightOnly = drawPath(half, a, { x: 300, y: 300 }, null, table, [], '24130', 500, { '24188': 5 });
  assert.ok(straightOnly.pieces.every((p) => p.article === '24188'));
});

test('tekenen naar bestaand spoor zet daar een wissel in en sluit op de aftakking aan', () => {
  const big = presets.rechthoek(3000, 1600);
  const main = chain(Array.from({ length: 12 }, () => ['24188'] as [string]), { x: 200, y: 300, heading: 0 });
  const loose = attach({ x: 600, y: 800, heading: 330 }, '24188', 'a', 500);
  const from = worldConnectors(loose).find((c) => c.conn === 'b')!;
  const cursor = { x: from.x + 520, y: 300 };
  const over = main.reduce((p, q) => (Math.abs(q.x + 94 - cursor.x) < Math.abs(p.x + 94 - cursor.x) ? q : p));
  const r = turnoutConnect([...main, loose], over, from, cursor, big, [], '24130');
  assert.ok(r && r.clean, 'geen wissel gevonden');
  assert.ok(['24611', '24612'].includes(r!.swap.article));
  assert.ok(r!.pieces.every((p) => !['24330', '24430', '24530'].includes(p.article)), 'vreemde stralen');
  const after = [...main.map((p) => (p.id === r!.swap.id ? r!.swap : p)), loose, ...r!.pieces];
  const a = analyse(after, big);
  // open blijven alleen de twee einden van de hoofdlijn en het begin van het losse stuk
  assert.deepEqual([a.open.length, a.collisions.size], [3, 0]);
});

test('tekenen naar een punt opzij of binnen de draaicirkel maakt geen lus', () => {
  const start = { x: 1000, y: 1000, heading: 0 };
  for (const target of [{ x: 1000, y: 1250 }, { x: 1050, y: 1300 }, { x: 900, y: 1200 }, { x: 1100, y: 800 }, { x: 700, y: 1000 }, { x: 1000, y: 1700 }, { x: 1150, y: 1200 }, { x: 950, y: 1350 }]) {
    const moves = greedyPath(start, target);
    const turn = moves.reduce((s, m) => s + Math.min(m.dh, 360 - m.dh), 0);
    assert.ok(turn <= 215, `doel ${target.x},${target.y}: ${turn}° gedraaid`);
    assert.ok(moves.length <= 9, `doel ${target.x},${target.y}: ${moves.length} stukken`);
  }
});
