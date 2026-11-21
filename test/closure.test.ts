import { test } from 'node:test';
import assert from 'node:assert/strict';
import { C_TRACK, RADIUS } from '../src/c-track.ts';
import { traverse, type Pose } from '../src/geometry.ts';

type Step = [article: string, from?: string, to?: string];
const run = (steps: Step[], start: Pose = { x: 0, y: 0, heading: 0 }) =>
  steps.reduce((p, [a, from = 'a', to = 'b']) => traverse(p, C_TRACK[a], from, to), start);
const times = (n: number, s: Step): Step[] => Array.from({ length: n }, () => s);
const near = (actual: number, expected: number, tol = 0.5, msg = '') =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg} verwacht ${expected}, kreeg ${actual.toFixed(3)}`);
const closed = (p: Pose, tol = 0.5) => {
  near(p.x, 0, tol, 'x'); near(p.y, 0, tol, 'y');
  near(Math.abs(((p.heading + 180) % 360) - 180), 0, 0.01, 'richting');
};

test('volle cirkels sluiten voor R1 t/m R5', () => {
  for (const a of ['24130', '24230', '24330', '24430', '24530']) closed(run(times(12, [a])), 0.001);
});

test('deelbochten tellen op tot een 30°-bocht', () => {
  const full = run([['24130']]);
  for (const combo of [times(2, ['24115'] as Step), times(4, ['24107'] as Step)]) {
    const p = run(combo); near(p.x, full.x, 0.001); near(p.y, full.y, 0.001);
  }
  const r2 = run([['24230']]);
  const p = run([['24224'], ['24206']]); near(p.x, r2.x, 0.001); near(p.y, r2.y, 0.001);
});

test('startset C1 (12x 24130, 2x 24188, 2x 24172) vormt een gesloten ovaal', () => {
  const half: Step[] = [['24188'], ['24172'], ...times(6, ['24130'] as Step)];
  closed(run([...half, ...half]), 0.001);
});

test('radiusverschillen: 77,5 mm (R1-R2-R3) en 64,3 mm (R3-R4-R5)', () => {
  near(RADIUS.R2 - RADIUS.R1, 77.5, 0.01); near(RADIUS.R3 - RADIUS.R2, 77.5, 0.01);
  near(RADIUS.R4 - RADIUS.R3, 64.3, 0.01); near(RADIUS.R5 - RADIUS.R4, 64.3, 0.01);
});

test('wissel 24611 + tegenboog 24224 geeft parallelspoor op 77,5 mm', () => {
  const p = run([['24611', 'a', 'c'], ['24224', 'b', 'a']]);
  near(p.heading, 0, 0.01); near(p.y, 77.5, 0.1);
  const r = run([['24612', 'a', 'c'], ['24224', 'a', 'b']]);
  near(r.heading, 0, 0.01); near(r.y, -77.5, 0.1);
});

test('beide takken van wissel 24611 eindigen op dezelfde hoogte', () => {
  near(run([['24611', 'a', 'c']]).x, run([['24611', 'a', 'b']]).x, 0.01);
});

test('bochtwissel 24671: na 90° liggen beide sporen parallel op 77,5 mm', () => {
  const rest = times(2, ['24130'] as Step);
  const inner = run([['24671', 'a', 'b'], ...rest]);
  const outer = run([['24671', 'a', 'c'], ...rest]);
  near(inner.heading, 90, 0.01); near(outer.heading, 90, 0.01);
  near(outer.x - inner.x, 77.5, 0.01);
});

test('slanke wissel 24711 + 24071 + tegenboog 24912 geeft 64,3 mm', () => {
  const p = run([['24711', 'a', 'c'], ['24071'], ['24912', 'b', 'a']]);
  near(p.heading, 0, 0.01); near(p.y, 64.3, 0.2);
});

test('kruisingen: sporen kruisen in het midden onder de juiste hoek', () => {
  for (const [a, len, angle] of [['24640', 188.3, 24.3], ['24649', 103.3, 48.6], ['24624', 188.3, 24.3]] as const) {
    const p = run([[a, 'c', 'd']], { x: C_TRACK[a].connectors[2].x, y: C_TRACK[a].connectors[2].y, heading: angle });
    near(p.heading, angle, 0.01);
    near((p.x + C_TRACK[a].connectors[2].x) / 2, len / 2, 0.01);
    near((p.y + C_TRACK[a].connectors[2].y) / 2, 0, 0.01);
  }
});

test('dubbele kruiswissel 24624 gedraagt zich als wissel met tegenboog', () => {
  assert.equal(C_TRACK['24624'].connectors.length, 4);
  const p = run([['24624', 'a', 'd'], ['24224', 'b', 'a']]);
  near(p.heading, 0, 0.01); near(p.y, 77.5, 0.1);
});

test('aantal aansluitpunten per type klopt', () => {
  const n = (a: string) => C_TRACK[a].connectors.length;
  assert.deepEqual([n('24188'), n('24611'), n('24630'), n('24640'), n('24977')], [2, 3, 4, 4, 1]);
});
