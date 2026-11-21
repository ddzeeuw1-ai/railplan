import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LAYOUT_VERSION, migrateLayout } from '../src/migrate.ts';
import { AREAS, kindOf } from '../src/scenery.ts';

test('old Dutch scenery, area and loco names become the current ones', () => {
  const old = {
    scenery: [{ id: 1, kind: 'loofboom' }, { id: 2, kind: 'perronkap' }, { id: 3, kind: 'station' }, { id: 4, kind: 'loods' }],
    areas: [{ id: 1, kind: 'bos', pts: [] }, { id: 2, kind: 'weg', pts: [] }, { id: 3, kind: 'rivier', pts: [] }],
    trains: [{ id: 1, loco: 'eigen', cars: [] }, { id: 2, loco: 'br218', cars: [] }],
  };
  const d = migrateLayout(old) as typeof old & { version: number };
  assert.deepEqual(d.scenery.map((s) => s.kind), ['deciduous', 'platform-canopy', 'station', 'warehouse']);
  assert.deepEqual(d.areas.map((a) => a.kind), ['forest', 'road', 'river']);
  assert.deepEqual(d.trains.map((t) => t.loco), ['custom', 'br218']);
  assert.equal(d.version, LAYOUT_VERSION);
  for (const s of d.scenery) assert.ok(kindOf(s.kind), s.kind);
  for (const a of d.areas) assert.ok(a.kind in AREAS, a.kind);
});

test('migration leaves current layouts alone and survives junk', () => {
  const now = { scenery: [{ kind: 'house' }], areas: [{ kind: 'lake' }], trains: [{ loco: 'custom' }] };
  assert.deepEqual(migrateLayout(structuredClone(now)), { ...now, version: LAYOUT_VERSION });
  assert.equal(migrateLayout(null), null);
  assert.deepEqual(migrateLayout({ scenery: 'x', areas: [null, 3] }), { scenery: 'x', areas: [null, 3], version: LAYOUT_VERSION });
});
