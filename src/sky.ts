// Time of day: where the sun (or moon) stands and what the sky and the light look like at a given
// hour. Pure numbers and colours, so it can be tested without a browser; view3d.ts applies them.
//
// A summer's day in the Netherlands, simplified: sunrise at 5:30, sunset at 21:30, the sun in
// the south at 13:30 about 58° high. Directions follow the plan: x east, y north, up is up.

export const SUNRISE = 5.5, SUNSET = 21.5;
const MAX_ELEVATION = 58, MIN_ELEVATION = -38;

export interface SkyState {
  hour: number;
  /** Degrees above the horizon (negative: below). */
  elevation: number;
  /** Degrees clockwise from north. */
  azimuth: number;
  /** Unit vector towards the sun, in plan axes (x east, y north, z up). */
  sun: { x: number; y: number; z: number };
  zenith: string; horizon: string; ground: string;
  /** The direct light: sun by day, moon by night. */
  light: { colour: string; intensity: number; dir: { x: number; y: number; z: number } };
  /** Light from the whole sky (hemisphere): sky colour, ground colour, intensity. */
  ambient: { sky: string; ground: string; intensity: number };
  /** 0 by day, 1 at night: lamps, lit windows and headlights. */
  lamps: number;
  /** 0 by day, 1 in full darkness. */
  stars: number;
}

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const toHex = (rgb: number[]) => `#${rgb.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('')}`;
export const mix = (a: string, b: string, t: number) => { const x = hex(a), y = hex(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };

/** Colours and strengths at a few sun heights; everything in between is blended. */
const KEYS: { e: number; zenith: string; horizon: string; ground: string; sun: string; sunI: number; amb: number; ambSky: string }[] = [
  { e: -90, zenith: '#03050d', horizon: '#0d1528', ground: '#05070c', sun: '#9db2f0', sunI: 0.5, amb: 0.6, ambSky: '#4f64a0' },
  { e: -14, zenith: '#050916', horizon: '#131d38', ground: '#070a10', sun: '#9db2f0', sunI: 0.5, amb: 0.6, ambSky: '#4f64a0' },
  { e: -6, zenith: '#14204a', horizon: '#5a4a6e', ground: '#121418', sun: '#9db2f0', sunI: 0.12, amb: 0.6, ambSky: '#5c6896' },
  { e: -1, zenith: '#2a3f78', horizon: '#e0805a', ground: '#2a2a2c', sun: '#ff9a5c', sunI: 0.25, amb: 0.7, ambSky: '#9b8fae' },
  { e: 4, zenith: '#3e64a8', horizon: '#f4b072', ground: '#4c4a42', sun: '#ffb877', sunI: 1.3, amb: 1.0, ambSky: '#c9c2c4' },
  { e: 15, zenith: '#3d73c4', horizon: '#c9dcee', ground: '#6b6a5e', sun: '#fff0dc', sunI: 2.1, amb: 1.35, ambSky: '#e8eef4' },
  { e: 90, zenith: '#2f6cc6', horizon: '#d4e6f5', ground: '#77766a', sun: '#fffaf0', sunI: 2.3, amb: 1.5, ambSky: '#f4f6f8' },
];

export function sunPosition(hour: number): { elevation: number; azimuth: number } {
  const h = ((hour % 24) + 24) % 24;
  const day = SUNSET - SUNRISE;
  if (h >= SUNRISE && h <= SUNSET) {
    const t = (h - SUNRISE) / day;
    return { elevation: MAX_ELEVATION * Math.sin(Math.PI * t), azimuth: 55 + 250 * t }; // north-east to north-west through the south
  }
  const t = ((h - SUNSET + 24) % 24) / (24 - day);
  return { elevation: MIN_ELEVATION * Math.sin(Math.PI * t), azimuth: (305 + 110 * t) % 360 };
}

const vec = (elevation: number, azimuth: number) => {
  const e = (elevation * Math.PI) / 180, a = (azimuth * Math.PI) / 180;
  return { x: Math.sin(a) * Math.cos(e), y: Math.cos(a) * Math.cos(e), z: Math.sin(e) };
};

export function skyAt(hour: number): SkyState {
  const { elevation, azimuth } = sunPosition(hour);
  let i = 0;
  while (i < KEYS.length - 2 && elevation > KEYS[i + 1].e) i++;
  const a = KEYS[i], b = KEYS[i + 1], t = clamp((elevation - a.e) / (b.e - a.e));
  const sun = vec(elevation, azimuth);
  // by night the moon takes over the direct light, from the opposite side and well up
  const moonUp = elevation < -4;
  const dir = moonUp ? vec(32, (azimuth + 180) % 360) : vec(Math.max(elevation, 2), azimuth);
  return {
    hour, elevation, azimuth, sun,
    zenith: mix(a.zenith, b.zenith, t), horizon: mix(a.horizon, b.horizon, t), ground: mix(a.ground, b.ground, t),
    light: { colour: mix(a.sun, b.sun, t), intensity: a.sunI + (b.sunI - a.sunI) * t, dir },
    ambient: { sky: mix(a.ambSky, b.ambSky, t), ground: mix(a.ground, b.ground, t), intensity: a.amb + (b.amb - a.amb) * t },
    lamps: 1 - smooth(-5, 5, elevation),
    stars: 1 - smooth(-15, -6, elevation),
  };
}

/** The clock as text, e.g. 6:05. */
export const clockText = (hour: number) => {
  const m = Math.round((((hour % 24) + 24) % 24) * 60) % 1440;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
};
