// Weather: how much cloud, rain, snow and fog, and what that does to the sky and the light.
// Pure numbers, like sky.ts: `withWeather` takes the clear-sky state for an hour and returns
// the same sky under this weather. view3d.ts draws the clouds, the falling rain or snow and the
// snow lying on the ground.
import { mix, type SkyState } from './sky.ts';

export type WeatherKind = 'clear' | 'clouds' | 'overcast' | 'rain' | 'snow' | 'fog';
export interface Weather {
  kind: WeatherKind; name: string;
  /** Share of the sky covered by cloud, 0–1. */
  clouds: number;
  /** How thick the clouds are: 0 white fair-weather clouds, 1 a dark grey ceiling. */
  dark: number;
  rain: number; snow: number;
  /** 0 clear air, 1 thick fog. */
  fog: number;
  /** Snow lying on the ground, 0–1. */
  cover: number;
}

export const WEATHERS: Record<WeatherKind, Weather> = {
  clear: { kind: 'clear', name: 'Clear', clouds: 0, dark: 0, rain: 0, snow: 0, fog: 0, cover: 0 },
  clouds: { kind: 'clouds', name: 'Some clouds', clouds: 0.45, dark: 0.1, rain: 0, snow: 0, fog: 0, cover: 0 },
  overcast: { kind: 'overcast', name: 'Overcast', clouds: 0.95, dark: 0.55, rain: 0, snow: 0, fog: 0.1, cover: 0 },
  rain: { kind: 'rain', name: 'Rain', clouds: 1, dark: 0.85, rain: 1, snow: 0, fog: 0.25, cover: 0 },
  snow: { kind: 'snow', name: 'Snow', clouds: 1, dark: 0.45, rain: 0, snow: 1, fog: 0.3, cover: 0.85 },
  fog: { kind: 'fog', name: 'Fog', clouds: 0.7, dark: 0.3, rain: 0, snow: 0, fog: 1, cover: 0 },
};
export const weatherOf = (k: string | undefined): Weather => WEATHERS[(k ?? 'clear') as WeatherKind] ?? WEATHERS.clear;

const lum = (c: string) => { const n = parseInt(c.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
const grey = (c: string, darker: number) => { const v = Math.round(Math.min(255, lum(c) * 255 * (1 - darker))); return `#${[v, v, v + 4].map((x) => Math.min(255, x).toString(16).padStart(2, '0')).join('')}`; };

/** The sky of `s` under weather `w`: greyer, with less direct sun and softer, more even light. */
export function withWeather(s: SkyState, w: Weather): SkyState {
  const cover = w.clouds * (0.5 + 0.5 * w.dark); // how much the cloud deck hides the sun
  const haze = Math.max(cover, w.fog);
  const toGrey = (c: string, k: number) => mix(c, grey(c, 0.12 + 0.3 * w.dark), Math.min(1, k));
  return {
    ...s,
    zenith: toGrey(s.zenith, haze * 1.1), horizon: toGrey(s.horizon, haze), ground: toGrey(s.ground, haze * 0.8),
    light: { ...s.light, colour: mix(s.light.colour, '#e9edf2', haze * 0.7), intensity: s.light.intensity * (1 - 0.82 * cover) * (1 - 0.5 * w.fog) },
    ambient: { ...s.ambient, sky: mix(s.ambient.sky, '#c7ccd2', haze * 0.8), intensity: s.ambient.intensity * (1 + 0.15 * cover) * (1 - 0.25 * w.dark * w.clouds) },
    // lamps come on earlier on a dark, wet or foggy day
    lamps: Math.min(1, Math.max(s.lamps, 0.35 * w.rain + 0.3 * w.fog + 0.2 * w.dark * w.clouds)),
    stars: s.stars * (1 - w.clouds) * (1 - w.fog),
  };
}
