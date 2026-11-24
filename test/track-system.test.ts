import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkSystem, loadSystem, type SystemData } from '../src/track-system.ts';

const dir = new URL('../systems/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.json') && !f.includes('schema'));
const read = (f: string) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as SystemData;

test('every track system in systems/ passes its own checks', () => {
  assert.ok(files.length >= 1);
  for (const f of files) assert.deepEqual(checkSystem(read(f)), [], f);
});

test('no two track systems share an article number', () => {
  const seen = new Map<string, string>();
  for (const f of files) for (const p of read(f).pieces) {
    assert.ok(!seen.has(p.article), `${p.article} is in ${seen.get(p.article)} and ${f}`);
    seen.set(p.article, f);
  }
});

test('the roles of each system name pieces of the right kind', () => {
  for (const f of files) {
    const d = read(f);
    if (d.roles) assert.ok(checkSystem(d).every((p) => !p.startsWith('roles.')), f);
  }
});

const tiny = (): SystemData => ({
  id: 'tiny', name: 'Tiny', scale: 'H0', gauge: 16.5, roadbed: { width: 30 }, radii: { R1: 400 },
  pieces: [
    { article: 's1', type: 'straight', length: 100 },
    { article: 'c1', type: 'curve', radius: 'R1', angle: 30 },
    { article: 'tl', type: 'turnout', hand: 'left', length: 200, radius: 'R1', angle: 20 },
    { article: 'tr', mirrorOf: 'tl' },
  ],
  checks: [{ name: 'circle', route: [['c1']], times: 12, closes: true }],
});

test('a minimal new system loads with generated names', () => {
  const sys = loadSystem(tiny());
  assert.equal(sys.pieces.s1.name, 'Straight 100 mm');
  assert.equal(sys.pieces.c1.name, 'Curve R1 30°');
  assert.equal(sys.pieces.tr.connectors.length, 3);
  assert.ok(sys.pieces.tr.connectors.some((c) => c.y < -1), 'mirrored turnout branches to the right');
  assert.deepEqual(checkSystem(tiny()), []);
});

test('the validator names what is wrong', () => {
  const bad = (f: (d: SystemData) => void) => { const d = tiny(); f(d); return checkSystem(d).join(' | '); };
  assert.match(bad((d) => { d.pieces.push({ article: 'x', type: 'curve', radius: 'R9', angle: 30 }); }), /unknown radius "R9"/);
  assert.match(bad((d) => { d.pieces.push({ article: 'y', mirrorOf: 'nope' }); }), /mirrorOf "nope"/);
  assert.match(bad((d) => { d.pieces.push({ article: 's1', type: 'straight', length: 50 }); }), /listed twice/);
  assert.match(bad((d) => { (d.pieces[0] as { length: number }).length = -5; }), /length must be positive/);
  assert.match(bad((d) => { d.checks![0].times = 11; }), /check "circle"/);
  assert.match(bad((d) => { d.gauge = 0; }), /gauge/);
});
