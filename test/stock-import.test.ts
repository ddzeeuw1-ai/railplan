// Reading a pasted list of article numbers, and the track sets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { C_TRACK } from '../src/c-track.ts';
import { addStock, readStockList, TRACK_SETS } from '../src/stock-import.ts';

test('counts in the usual ways of writing them', () => {
  const f = readStockList('24188 x 12\n12x 24130\n24611;2\n24977\n24172,Straight 171.7 mm,8\n24224 Turnout counter-curve R2 24.3° 3');
  assert.deepEqual(f.track, { '24188': 12, '24130': 12, '24611': 2, '24977': 1, '24172': 8, '24224': 3 });
  assert.equal(f.unknown.length, 0);
});

test('several items on one line, separated by commas or semicolons', () => {
  assert.deepEqual(readStockList('24188 x 2, 24130 x 4; 24612').track, { '24188': 2, '24130': 4, '24612': 1 });
});

test('a set number adds the whole set, and newer LEGO part numbers count as the pieces they replace', () => {
  assert.deepEqual(readStockList('2 x 24900').track, { '24172': 4, '24224': 2, '24611': 2, '24977': 2 });
  assert.deepEqual(readStockList('17275 x 4\n18612\n18596').track, { '53401': 4, '53407': 1, '53404': 1 });
});

test('locomotives and wagons by article number, LEGO trains by set number', () => {
  const f = readStockList('Märklin 3526\nMärklin 43584 x 2\nLEGO 60197');
  assert.deepEqual(f.gear, { m3526: 1, m43584: 2, 'lego-60197': 1, 'lego-60197-c': 1 });
});

test('numbers the app does not know are listed, not added', () => {
  const f = readStockList('99999 something\nhello');
  assert.deepEqual(f.track, {}); assert.deepEqual(f.unknown, ['99999 something']);
});

test('every set holds only track pieces the app knows, and says where its contents come from', () => {
  for (const s of TRACK_SETS) {
    for (const a of Object.keys(s.pieces)) assert.ok(C_TRACK[a], `${s.id}: ${a}`);
    assert.ok(s.source, s.id);
  }
});

test('adding keeps what was there', () => {
  assert.deepEqual(addStock({ a: 1, b: 2 }, { b: 3, c: 1 }), { a: 1, b: 5, c: 1 });
});
