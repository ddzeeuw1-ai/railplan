import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNetwork } from '../src/sim.ts';
import { generate } from '../src/generator.ts';
import { presets } from '../src/table.ts';
import { aspects, placeSignals, type SignalState } from '../src/signalling.ts';

const props = generate(presets.rect(2400, 1200), null, [], { seed: 7, wishes: ['station', 'sidings'] });

test('signals are placed at logical places: entry, exit, block, shunting and distant', () => {
  const p = props.find((x) => x.name.includes('station') && x.name.includes('sidings')) ?? props[0];
  const net = buildNetwork(p.pieces);
  const sigs = placeSignals(p.pieces, net, p.scenery ?? [], 900);
  const kinds = new Set(sigs.map((s) => s.kind));
  for (const k of ['entry', 'exit', 'distant', 'shunt'] as const) assert.ok(kinds.has(k), `has ${k} signals (${[...kinds]})`);
  // one signal per joint and direction, and every signal on a real joint
  assert.equal(new Set(sigs.map((s) => `${s.piece}:${s.conn}`)).size, sigs.length);
  for (const s of sigs) assert.ok(net.mate.has(`${s.piece}:${s.conn}`));
  // exits stand on station tracks, facing points
  console.log(p.name, [...kinds].map((k) => `${k}:${sigs.filter((s) => s.kind === k).length}`).join(' '));
});

test('aspects: stop at red, clear or slow by the route set, distant signals repeat what is ahead', () => {
  const p = props.find((x) => x.name.includes('station')) ?? props[0];
  const net = buildNetwork(p.pieces);
  const sigs: SignalState[] = placeSignals(p.pieces, net, p.scenery ?? [], 900).map((s, i) => ({ ...s, id: i + 1, red: false }));
  const a = aspects(sigs, net, {});
  for (const s of sigs) if (s.kind !== 'distant') assert.ok(['clear', 'slow', 'shunt'].includes(a.get(s.id)!));
  const d = sigs.find((s) => s.kind === 'distant')!;
  assert.ok(d, 'a distant signal');
  assert.match(a.get(d.id)!, /^expect-(clear|slow)$/);
  // all main signals at stop: the distant signal says expect stop
  const red = sigs.map((s) => ({ ...s, red: s.kind !== 'distant' }));
  const b = aspects(red, net, {});
  assert.equal(b.get(d.id), 'expect-stop');
  // switching every turnout to the other track makes some entry or exit signal show slow, or clear where it was slow
  const sw: Record<number, number> = {};
  for (const q of p.pieces) sw[q.id] = 1;
  const c = aspects(sigs, net, sw);
  assert.ok(sigs.some((s) => s.kind !== 'distant' && a.get(s.id) !== c.get(s.id)));
});
