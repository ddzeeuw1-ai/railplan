// Your own sets and tables: saving, cleaning what is read back, merging an import, and file formats.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanLibrary, emptyLibrary, libraryFile, libraryFromFile, mergeLibrary, putSet, putTable, setSize } from '../src/library.ts';
import { presets } from '../src/table.ts';

test('a saved set keeps whole positive counts, gets an id and replaces one of the same name', () => {
  let lib = putSet(emptyLibrary(), ' My track ', 'marklin-c', { '24188': 60, '24130': 18.7, '24977': 0 });
  assert.equal(lib.sets.length, 1);
  assert.deepEqual(lib.sets[0].pieces, { '24188': 60, '24130': 18 });
  assert.equal(lib.sets[0].name, 'My track');
  const id = lib.sets[0].id;
  lib = putSet(lib, 'My track', 'marklin-c', { '24188': 2 });
  assert.equal(lib.sets.length, 1); assert.equal(lib.sets[0].id, id); assert.equal(setSize(lib.sets[0]), 2);
  lib = putSet(lib, 'My track', 'lego', { '53401': 4 });
  assert.equal(lib.sets.length, 2); assert.notEqual(lib.sets[1].id, id);
});

test('a saved table keeps its outline and holes', () => {
  const lib = putTable(emptyLibrary(), 'Attic', presets.l(3000, 2000), [{ id: 1, kind: 'circle', x: 500, y: 500, r: 300 }]);
  assert.equal(lib.tables[0].table.length, 6);
  assert.equal(lib.tables[0].holes.length, 1);
});

test('what is read back drops anything broken', () => {
  const lib = cleanLibrary({ sets: [{ name: 'ok', system: 'marklin-c', pieces: { '24188': 3, bad: 'x' } }, { name: '', system: 'x', pieces: { a: 1 } }, { name: 'empty', system: 'x', pieces: {} }, null],
    tables: [{ name: 't', table: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }, { name: 'u', table: presets.rect(10, 10), holes: [{ id: 1, kind: 'rect', x: 1 }] }] });
  assert.deepEqual(lib.sets.map((s) => [s.name, s.pieces]), [['ok', { '24188': 3 }]]);
  assert.deepEqual(lib.tables.map((t) => [t.name, t.holes.length]), [['u', 0]]);
  assert.deepEqual(cleanLibrary('nonsense'), emptyLibrary());
});

test('importing adds new entries, updates changed ones and never removes', () => {
  const mine = putTable(putSet(emptyLibrary(), 'A', 'marklin-c', { '24188': 1 }), 'T', presets.rect(100, 100), []);
  const other = putSet(putSet(emptyLibrary(), 'A', 'marklin-c', { '24188': 5 }), 'B', 'marklin-c', { '24130': 12 });
  const { lib, added } = mergeLibrary(mine, other);
  assert.equal(added, 2);
  assert.deepEqual(lib.sets.map((s) => [s.name, setSize(s)]), [['A', 5], ['B', 12]]);
  assert.equal(lib.tables.length, 1);
  assert.equal(new Set(lib.sets.map((s) => s.id)).size, 2);
  assert.equal(mergeLibrary(lib, other).added, 0);
});

test('an export file and a layout file that carries a library both read back', () => {
  const lib = putSet(emptyLibrary(), 'A', 'marklin-c', { '24188': 1 });
  assert.deepEqual(libraryFromFile(JSON.parse(JSON.stringify(libraryFile(lib))))?.sets[0].pieces, { '24188': 1 });
  assert.equal(libraryFromFile({ app: 'modelspoor', pieces: [], library: lib })?.sets.length, 1);
  assert.equal(libraryFromFile({ app: 'modelspoor', pieces: [] }), null);
  assert.equal(libraryFromFile({ hello: 1 }), null);
});
