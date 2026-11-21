import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clockText, mix, skyAt, sunPosition, SUNRISE, SUNSET } from '../src/sky.ts';

test('the sun rises in the east, stands in the south at midday and sets in the west', () => {
  assert.ok(Math.abs(sunPosition(SUNRISE).elevation) < 1e-9);
  assert.ok(Math.abs(sunPosition(SUNSET).elevation) < 1e-9);
  const noon = sunPosition((SUNRISE + SUNSET) / 2);
  assert.ok(noon.elevation > 50 && Math.abs(noon.azimuth - 180) < 1);
  assert.ok(sunPosition(7).azimuth < 120, 'morning sun in the east');
  assert.ok(sunPosition(20).azimuth > 240, 'evening sun in the west');
  assert.ok(sunPosition(1).elevation < -20, 'below the horizon at night');
});

test('day is bright without lamps; night is dark, with lamps and stars', () => {
  const day = skyAt(13), night = skyAt(1);
  assert.equal(day.lamps, 0); assert.equal(day.stars, 0);
  assert.ok(night.lamps > 0.99 && night.stars > 0.99);
  assert.ok(day.light.intensity > 4 * night.light.intensity);
  assert.ok(night.light.dir.z > 0, 'the moon lights from above');
});

test('the light changes smoothly through the whole day', () => {
  let prev = skyAt(0);
  for (let m = 5; m <= 24 * 60; m += 5) {
    const s = skyAt(m / 60);
    assert.ok(Math.abs(s.light.intensity - prev.light.intensity) < 0.25, `jump at ${clockText(m / 60)}`);
    assert.ok(Math.abs(s.lamps - prev.lamps) < 0.2, `lamps jump at ${clockText(m / 60)}`);
    prev = s;
  }
});

test('helpers', () => {
  assert.equal(mix('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(clockText(6.0833), '6:05');
  assert.equal(clockText(24), '0:00');
});
