import assert from 'node:assert/strict';
import { test } from 'node:test';
import { skyAt } from '../src/sky.ts';
import { weatherOf, WEATHERS, withWeather } from '../src/weather.ts';

test('clear weather changes nothing', () => {
  const s = skyAt(13);
  assert.deepEqual(withWeather(s, WEATHERS.clear), s);
});

test('cloud, rain and fog dim the sun and grey the sky', () => {
  const s = skyAt(13);
  let prev = s.light.intensity;
  for (const k of ['clouds', 'overcast', 'rain'] as const) {
    const w = withWeather(s, WEATHERS[k]);
    assert.ok(w.light.intensity < prev, k);
    prev = w.light.intensity;
  }
  const rain = withWeather(s, WEATHERS.rain);
  assert.ok(rain.light.intensity < 0.3 * s.light.intensity);
  assert.ok(rain.ambient.intensity > 0.5 * s.ambient.intensity, 'still light enough to see by day');
  assert.ok(rain.lamps > 0.3, 'lamps on in daytime rain');
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(rain.zenith.slice(i, i + 2), 16));
  assert.ok(Math.max(r, g, b) - Math.min(r, g, b) < 30, `grey sky, got ${rain.zenith}`);
});

test('clouds hide the stars; unknown weather falls back to clear', () => {
  assert.equal(withWeather(skyAt(1), WEATHERS.overcast).stars < 0.1, true);
  assert.equal(weatherOf('hail').kind, 'clear');
  assert.equal(WEATHERS.snow.cover > 0, true);
});
