import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Station, accessoryId, decode, encode, frame, hex, locoId, makeHash, toCsSpeed } from '../src/digital.ts';

test('berichten zijn 13 bytes en volgen de indeling van de Central Station', () => {
  // wisseldecoder DCC adres 30: bericht-ID 00 16, Loc-ID 00 00 38 1d (uit een opname van een CS2)
  const acc = encode({ kind: 'accessory', protocol: 'dcc', address: 30, position: 1 }, 0x775e);
  assert.equal(hex(acc), '00 16 77 5e 06 00 00 38 1d 01 01 00 00');
  assert.equal(accessoryId('mm2', 1), 0x3000);
  // snelheid: opdracht 0x04, zes databytes, snelheid 0..1000 in twee bytes
  const speed = encode({ kind: 'speed', loco: { protocol: 'mm2', address: 24 }, speed: 500 }, 0x4711);
  assert.equal(hex(speed), '00 08 47 11 06 00 00 00 18 01 f4 00 00');
  assert.equal(locoId({ protocol: 'dcc', address: 3 }), 0xc003);
  assert.equal(locoId({ protocol: 'mfx', address: 5 }), 0x4005);
  assert.equal(hex(encode({ kind: 'power', on: false }, 0x4711)), '00 00 47 11 05 00 00 00 00 00 00 00 00');
  assert.equal(encode({ kind: 'direction', loco: { protocol: 'mm2', address: 1 }, forward: false })[9], 2);
  for (const uid of [1, 0x12345678, 0xffffffff]) assert.equal(makeHash(uid) & 0x0380, 0x0300);
  assert.deepEqual([toCsSpeed(0), toCsSpeed(300), toCsSpeed(900)], [0, 500, 1000]);
});

test('binnenkomende berichten: terugmelder en stop', () => {
  const s88 = frame(0x11, 0x4711, [0, 0, 0, 5, 0, 1, 0, 0], true);
  assert.deepEqual(decode(s88), { kind: 'feedback', device: 0, contact: 5, occupied: true });
  assert.deepEqual(decode(encode({ kind: 'power', on: true })), { kind: 'power', on: true });
  assert.equal(decode(encode({ kind: 'speed', loco: { protocol: 'mm2', address: 1 }, speed: 0 })), null);
});

test('zonder verbinding logt het station opdrachten en geeft het gebeurtenissen door', () => {
  const st = new Station();
  st.send({ kind: 'accessory', protocol: 'mm2', address: 4, position: 0 });
  assert.equal(st.state, 'simulatie');
  assert.equal(st.log.length, 1);
  assert.equal(st.log[0].sent, false);
  const seen: unknown[] = [];
  st.onEvent((e) => seen.push(e));
  st.receive(frame(0x11, 0x4711, [0, 0, 0, 2, 1, 0, 0, 0], true));
  assert.deepEqual(seen, [{ kind: 'feedback', device: 0, contact: 2, occupied: false }]);
});
