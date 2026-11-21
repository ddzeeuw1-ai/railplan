import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyse, attach, exitOf, worldConnectors, type Placed } from '../src/layout.ts';
import { presets } from '../src/table.ts';

type Step = [article: string, via?: string, exit?: string];
function chain(steps: Step[], start = { x: 1020, y: 240, heading: 0 }): Placed[] {
  const pieces: Placed[] = [];
  let target = start;
  steps.forEach(([article, via = 'a', exit], i) => {
    const p = attach(target, article, via, i + 1);
    pieces.push(p);
    const out = worldConnectors(p).find((c) => c.conn === (exit ?? exitOf(article, via)))!;
    target = out;
  });
  return pieces;
}
const curves = (n: number): Step[] => Array.from({ length: n }, () => ['24130'] as Step);
const oval: Step[] = [['24188'], ['24172'], ...curves(6), ['24188'], ['24172'], ...curves(6)];

test('C1-ovaal: gesloten, geen botsingen, past op 2400 x 1200', () => {
  const a = analyse(chain(oval), presets.rechthoek(2400, 1200));
  assert.equal(a.open.length, 0);
  assert.equal(a.collisions.size, 0);
  assert.equal(a.outside.size, 0);
  assert.equal(a.counts.get('24130'), 12);
  assert.ok(Math.abs(a.length - (720 + 2 * Math.PI * 360)) < 0.01);
});

test('ovaal steekt buiten een te kleine tafel', () => {
  assert.ok(analyse(chain(oval), presets.rechthoek(1400, 700)).outside.size > 0);
});

test('onvolledige baan heeft twee open uiteinden', () => {
  assert.equal(analyse(chain(oval.slice(0, 5)), presets.rechthoek(2400, 1200)).open.length, 2);
});

test('twee stukken op dezelfde plek botsen', () => {
  const p = chain([['24188']]);
  const a = analyse([...p, { ...p[0], id: 99, y: p[0].y + 10 }], presets.rechthoek(2400, 1200));
  assert.deepEqual([...a.collisions].sort(), [1, 99]);
});

test('bocht naar rechts: binnenrijden via b', () => {
  const [p] = chain([['24130', 'b']], { x: 0, y: 0, heading: 0 });
  const out = worldConnectors(p).find((c) => c.conn === 'a')!;
  assert.ok(Math.abs(out.heading - 330) < 1e-6 && out.y < 0);
});

test('parallelspoor via wissel en tegenboog botst niet', () => {
  const main = chain([['24611', 'a', 'b'], ['24188'], ['24188']], { x: 200, y: 300, heading: 0 });
  const toe = worldConnectors(main[0]).find((c) => c.conn === 'c')!;
  const side = chain([['24224', 'b'], ['24188'], ['24188']], toe).map((p, i) => ({ ...p, id: 10 + i }));
  const a = analyse([...main, ...side], presets.rechthoek(2400, 1200));
  assert.equal(a.collisions.size, 0);
  assert.equal(a.open.length, 3);
});

test('slanke wissel: stukken aan beide uitgangen tellen niet als botsing', () => {
  const main = chain([['24711', 'a', 'b'], ['24188']], { x: 200, y: 300, heading: 0 });
  const toe = worldConnectors(main[0]).find((c) => c.conn === 'c')!;
  const side = chain([['24071'], ['24912', 'b']], toe).map((p, i) => ({ ...p, id: 10 + i }));
  assert.equal(analyse([...main, ...side], presets.rechthoek(2400, 1200)).collisions.size, 0);
});
