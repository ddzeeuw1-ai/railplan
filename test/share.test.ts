import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OWNED_STOCK } from '../src/c-track.ts';
import { generate } from '../src/generator.ts';
import { analyse } from '../src/layout.ts';
import { decodeLayout, encodeLayout, shareUrl, trimForShare } from '../src/share.ts';
import { presets } from '../src/table.ts';

const table = presets.rect(2400, 1200);
const pieces = generate(table, OWNED_STOCK)[0].pieces;
const cols = 96, rows = 48;
const design = {
  app: 'modelspoor', version: 3, name: 'Test layout', table, holes: [], pieces, nextId: pieces.length + 1,
  trains: [{ id: 1, loco: 'br218', cars: ['g115'] }], signals: [], scenery: [{ id: 1, kind: 'house', x: 100.123456, y: 50, rot: 0 }], areas: [],
  terrain: { cell: 25, x0: 0, y0: 0, cols, rows, h: Array.from({ length: cols * rows }, (_, i) => Math.max(0, Math.sin(i / 37) * 60)) },
  surface: { cell: 25, x0: 0, y0: 0, cols, rows, s: Array.from({ length: cols * rows }, (_, i) => (i % 500 < 40 ? 2 : 0)) },
  rules: { clearance: 75, grade: 3 }, digital: { url: 'ws://192.168.1.20:8731', turnouts: { 3: 12 } },
  inventory: { enabled: true, stock: { '24188': 60 } }, gear: { br218: 1 },
};

test('a layout survives the trip through a link', async () => {
  const code = await encodeLayout(design);
  assert.match(code, /^[A-Za-z0-9_-]+$/);
  const back = await decodeLayout(shareUrl('https://example.org/app/index.html#debug', code));
  assert.equal(back.name, 'Test layout');
  assert.equal((back.pieces as unknown[]).length, pieces.length);
  const a = analyse(pieces, table, [], 75), b = analyse(back.pieces as typeof pieces, table, [], 75);
  assert.equal(b.open.length, a.open.length);
  assert.equal(b.collisions.size, a.collisions.size); assert.equal(b.outside.size, a.outside.size);
  assert.ok(Math.abs(b.length - a.length) < 1);
});

test('personal stock and the bridge address stay out of the link', async () => {
  const back = await decodeLayout(await encodeLayout(design));
  assert.equal(back.inventory, undefined); assert.equal(back.gear, undefined);
  assert.deepEqual(back.digital, { turnouts: { 3: 12 } });
  assert.equal((back.scenery as { x: number }[])[0].x, 100.12);
});

test('links stay short enough to paste for a typical layout', async () => {
  const code = await encodeLayout(design);
  const raw = JSON.stringify(trimForShare(design)).length;
  assert.ok(code.length < raw / 3, `code ${code.length} vs json ${raw}`);
});

test('junk is refused', async () => {
  await assert.rejects(decodeLayout('#layout=not*valid'));
  await assert.rejects(decodeLayout('AAAA'));
});
