// Ground materials, drawn procedurally on canvas: a seamless tile per surface (grass blades,
// sand grains, gravel stones…), and one picture of the whole table that puts them together
// with ragged, natural edges. Used for the 3D ground and the painted ground in plan.

/** Size of one material tile in mm. */
const TILE_MM = 240;

// ---- noise ----
const hash = (i: number, j: number, s = 0) => {
  let h = (i * 374761393 + j * 668265263 + s * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Smooth value noise in 0..1; `period` makes it repeat (for seamless tiles). */
export function noise(x: number, y: number, seed = 0, period = 0): number {
  let i = Math.floor(x), j = Math.floor(y);
  const u = x - i, v = y - j, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
  let i1 = i + 1, j1 = j + 1;
  if (period) { i = ((i % period) + period) % period; j = ((j % period) + period) % period; i1 = (i + 1) % period; j1 = (j + 1) % period; }
  const a = hash(i, j, seed), b = hash(i1, j, seed), c = hash(i, j1, seed), d = hash(i1, j1, seed);
  return a + (b - a) * su + (c - a) * sv + (a - b - c + d) * su * sv;
}
const rand = (seed: number) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

// ---- tiles ----
type Ctx = CanvasRenderingContext2D;
interface Tile { n: number; d: Uint8ClampedArray }
const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;

/** Draws something at every offset needed so it wraps around the tile edges. */
function wrapped(c: Ctx, x: number, y: number, r: number, f: (x: number, y: number) => void) {
  for (const ox of [-TILE_MM, 0, TILE_MM]) for (const oy of [-TILE_MM, 0, TILE_MM]) {
    const px = x + ox, py = y + oy;
    if (px + r < 0 || py + r < 0 || px - r > TILE_MM || py - r > TILE_MM) continue;
    f(px, py);
  }
}
/** Soft blotches of colour, for variation on a larger scale. */
function blotches(c: Ctx, r: () => number, n: number, size: number, colour: () => string) {
  for (let k = 0; k < n; k++) {
    const x = r() * TILE_MM, y = r() * TILE_MM, s = size * (0.5 + r());
    wrapped(c, x, y, s, (px, py) => {
      const g = c.createRadialGradient(px, py, 0, px, py, s);
      const col = colour();
      g.addColorStop(0, col); g.addColorStop(1, col.replace(/,[^,]*\)$/, ',0)'));
      c.fillStyle = g; c.beginPath(); c.arc(px, py, s, 0, Math.PI * 2); c.fill();
    });
  }
}
/** Elements are drawn in a handful of colour batches: one path per colour is far quicker than one per element. */
const BATCH = 12;
function dots(c: Ctx, r: () => number, n: number, rad: [number, number], colour: () => string) {
  const cols = Array.from({ length: BATCH }, colour);
  for (let b = 0; b < BATCH; b++) {
    c.fillStyle = cols[b]; c.beginPath();
    for (let k = 0; k < n / BATCH; k++) {
      const x = r() * TILE_MM, y = r() * TILE_MM, s = rad[0] + r() * (rad[1] - rad[0]);
      wrapped(c, x, y, s, (px, py) => { c.moveTo(px + s, py); c.arc(px, py, s, 0, Math.PI * 2); });
    }
    c.fill();
  }
}
function blades(c: Ctx, r: () => number, n: number, len: [number, number], colour: () => string) {
  c.lineCap = 'round';
  const cols = Array.from({ length: BATCH }, colour);
  for (let b = 0; b < BATCH; b++) {
    c.strokeStyle = cols[b]; c.lineWidth = 0.3 + (b % 4) * 0.1; c.beginPath();
    for (let k = 0; k < n / BATCH; k++) {
      const x = r() * TILE_MM, y = r() * TILE_MM, l = len[0] + r() * (len[1] - len[0]), a = r() * Math.PI * 2, bend = (r() - 0.5) * l * 0.6;
      wrapped(c, x, y, l, (px, py) => {
        c.moveTo(px, py);
        c.quadraticCurveTo(px + Math.cos(a) * l * 0.5 - Math.sin(a) * bend, py + Math.sin(a) * l * 0.5 + Math.cos(a) * bend, px + Math.cos(a) * l, py + Math.sin(a) * l);
      });
    }
    c.stroke();
  }
}
/** Rounded stones with light from the upper left: a shadow, the stone, and a lit cap. */
function stones(c: Ctx, r: () => number, n: number, rad: [number, number], light: [number, number], hue: [number, number], sat = 6) {
  const all = Array.from({ length: n }, () => {
    const rx = rad[0] + r() * (rad[1] - rad[0]);
    return { x: r() * TILE_MM, y: r() * TILE_MM, rx, ry: rx * (0.6 + r() * 0.4), a: r() * Math.PI, b: Math.floor(r() * BATCH) };
  });
  const tones = Array.from({ length: BATCH }, () => [light[0] + r() * (light[1] - light[0]), hue[0] + r() * (hue[1] - hue[0])]);
  const pass = (fill: (b: number) => string, dx: number, scale: number) => {
    for (let b = 0; b < BATCH; b++) {
      c.fillStyle = fill(b); c.beginPath();
      for (const st of all) if (st.b === b) wrapped(c, st.x, st.y, st.rx + 1, (px, py) => {
        const ox = px + st.rx * dx, oy = py + st.rx * dx;
        c.moveTo(ox + st.rx * scale, oy); c.ellipse(ox, oy, st.rx * scale, st.ry * scale, st.a, 0, Math.PI * 2);
      });
      c.fill();
    }
  };
  pass(() => 'rgba(0,0,0,.22)', 0.25, 1);
  pass((b) => hsl(tones[b][1], sat, tones[b][0] - 5), 0, 1);
  pass((b) => hsl(tones[b][1], sat, Math.min(95, tones[b][0] + 6), 0.8), -0.18, 0.62);
}
function cracks(c: Ctx, r: () => number, n: number, colour: string, width: number, len: number) {
  c.strokeStyle = colour; c.lineCap = 'round'; c.lineJoin = 'round';
  for (let k = 0; k < n; k++) {
    const pts: [number, number][] = [[r() * TILE_MM, r() * TILE_MM]];
    let a = r() * Math.PI * 2;
    for (let s = 0; s < 6; s++) { a += (r() - 0.5) * 1.2; const [px, py] = pts[pts.length - 1]; pts.push([px + Math.cos(a) * len * (0.5 + r()), py + Math.sin(a) * len * (0.5 + r())]); }
    c.lineWidth = width * (0.5 + r());
    wrapped(c, pts[0][0], pts[0][1], len * 9, (px, py) => {
      const dx = px - pts[0][0], dy = py - pts[0][1];
      c.beginPath(); pts.forEach(([qx, qy], i) => (i ? c.lineTo(qx + dx, qy + dy) : c.moveTo(qx + dx, qy + dy))); c.stroke();
    });
  }
}

/** Code 0 is the bare table (painted board), 1–8 the surfaces of terrain.ts. */
function drawMaterial(c: Ctx, code: number) {
  const r = rand(code * 9973 + 17);
  const base = (col: string) => { c.fillStyle = col; c.fillRect(0, 0, TILE_MM, TILE_MM); };
  switch (code) {
    case 0: // the board: a light, faintly mottled paint
      base('#d3cbb6');
      blotches(c, r, 40, 22, () => hsl(40, 25, 62 + r() * 18, 0.18));
      dots(c, r, 2500, [0.12, 0.3], () => hsl(40, 20, 60 + r() * 25, 0.35));
      break;
    case 1: // grass
      base('#5d8a3f');
      blotches(c, r, 70, 14, () => hsl(80 + r() * 25, 45, 26 + r() * 22, 0.45));
      blades(c, r, 18000, [1.4, 3.6], () => hsl(72 + r() * 40, 40 + r() * 25, 22 + r() * 30));
      dots(c, r, 500, [0.2, 0.5], () => hsl(50, 30, 30 + r() * 20, 0.7));
      break;
    case 2: // meadow: lighter grass with flowers
      base('#86a356');
      blotches(c, r, 60, 16, () => hsl(65 + r() * 25, 40, 40 + r() * 20, 0.45));
      blades(c, r, 15000, [1.6, 4.2], () => hsl(60 + r() * 40, 35 + r() * 25, 32 + r() * 30));
      dots(c, r, 900, [0.35, 0.75], () => ['#f4f1e4', '#f2d24a', '#c58fd8', '#f0f0f0', '#e98a5a'][Math.floor(r() * 5)]);
      break;
    case 3: // sand: fine grains and soft ripples
      base('#d8b877');
      blotches(c, r, 40, 25, () => hsl(40, 50, 58 + r() * 18, 0.35));
      c.lineWidth = 0.6;
      for (let k = 0; k < 26; k++) {
        const y = r() * TILE_MM, amp = 1 + r() * 2;
        c.strokeStyle = hsl(40, 35, 55 + r() * 25, 0.35);
        for (const oy of [-TILE_MM, 0, TILE_MM]) { c.beginPath(); for (let x = 0; x <= TILE_MM; x += 2) { const yy = y + oy + Math.sin((x / TILE_MM) * Math.PI * 2 * 9) * amp; x ? c.lineTo(x, yy) : c.moveTo(x, yy); } c.stroke(); }
      }
      dots(c, r, 14000, [0.1, 0.32], () => hsl(35 + r() * 15, 25 + r() * 30, 45 + r() * 40, 0.8));
      break;
    case 4: // dirt: clumps, pebbles and a few dry tufts
      base('#7a5a40');
      blotches(c, r, 80, 12, () => hsl(25 + r() * 10, 30, 22 + r() * 25, 0.5));
      stones(c, r, 900, [0.4, 1.6], [28, 48], [20, 35], 25);
      dots(c, r, 6000, [0.12, 0.35], () => hsl(28, 25, 20 + r() * 35, 0.8));
      blades(c, r, 500, [1, 2.5], () => hsl(50 + r() * 20, 30, 40 + r() * 20, 0.8));
      break;
    case 5: // gravel: packed stones
      base('#7c776f');
      stones(c, r, 5200, [0.7, 2.1], [36, 60], [20, 40], 7);
      dots(c, r, 2000, [0.15, 0.4], () => hsl(30, 8, 25 + r() * 50));
      break;
    case 6: // asphalt: dark with light and dark aggregate
      base('#45484c');
      blotches(c, r, 60, 20, () => hsl(210, 5, 22 + r() * 16, 0.35));
      dots(c, r, 16000, [0.08, 0.28], () => hsl(30, 5, r() < 0.5 ? 12 + r() * 10 : 45 + r() * 25, 0.85));
      cracks(c, r, 6, 'rgba(20,20,22,.6)', 0.35, 4);
      break;
    case 7: // rock: drawn per pixel in tile(); only lichen here
      blotches(c, r, 26, 3, () => hsl(70 + r() * 20, 30, 48, 0.35));
      dots(c, r, 3000, [0.1, 0.3], () => hsl(30, 6, 25 + r() * 50, 0.45));
      break;
    case 8: // snow
      base('#eceeee');
      blotches(c, r, 70, 18, () => hsl(205, 25, 82 + r() * 12, 0.4));
      dots(c, r, 5000, [0.1, 0.3], () => hsl(200, 30, r() < 0.7 ? 98 : 80, 0.9));
      break;
  }
}

/** Weathered rock: layered noise in strata, with dark cracks. Repeats seamlessly. */
function rockPixels(c: Ctx, n: number) {
  const img = c.createImageData(n, n), d = img.data, k = TILE_MM / n;
  const fbm = (u: number, v: number) => {
    let s = 0, a = 0.5, f = 1 / 40;
    for (let o = 0; o < 4; o++) { s += a * noise(u * f, v * f, 40 + o, TILE_MM * f); a *= 0.5; f *= 2; }
    return s / 0.94;
  };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x * k, v = y * k, f = fbm(u, v);
    const strata = Math.sin(((v + f * 34) / TILE_MM) * Math.PI * 2 * 20) * 0.5 + 0.5;
    // fractures: thin ridges of a warped, stretched noise, only where it peaks
    const wu = u + (f - 0.5) * 40, wv = v + (f - 0.5) * 40;
    const ridge = 1 - Math.abs(2 * noise(wu / 24, wv / 8, 47, TILE_MM / 24) - 1), crack = Math.max(0, (ridge - 0.955) / 0.045) * (noise(u / 20, v / 20, 49, TILE_MM / 20) > 0.45 ? 1 : 0);
    const grain = (hash(x, y, 50) - 0.5) * 7;
    const l = (32 + f * 38 + strata * 6 + grain) * (1 - crack * 0.4);
    const o = (y * n + x) * 4, warm = noise(u / 30, v / 30, 48, TILE_MM / 30) * 10;
    d[o] = l * 2.55 + warm; d[o + 1] = l * 2.5 + warm * 0.6; d[o + 2] = l * 2.4; d[o + 3] = 255;
  }
  c.putImageData(img, 0, 0);
}

const tiles = new Map<string, Tile>();
function tile(code: number, ppm: number): Tile {
  const key = `${code}@${ppm.toFixed(3)}`;
  let t = tiles.get(key);
  if (t) return t;
  const n = Math.max(8, Math.round(TILE_MM * ppm)), cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const c = cv.getContext('2d', { willReadFrequently: true })!;
  c.scale(n / TILE_MM, n / TILE_MM);
  if (code === 7) rockPixels(c, n);
  drawMaterial(c, code);
  t = { n, d: c.getImageData(0, 0, n, n).data };
  tiles.set(key, t);
  return t;
}
/** One material as a repeating canvas (for roads and the like); `ppm` pixels per mm. */
export function materialCanvas(code: number, ppm = 2): HTMLCanvasElement {
  const t = tile(code, ppm), cv = document.createElement('canvas');
  cv.width = cv.height = t.n;
  cv.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(t.d), t.n, t.n), 0, 0);
  return cv;
}
export const MATERIAL_MM = TILE_MM;

export interface GroundPicture {
  /** Area covered, in mm. */
  x0: number; y0: number; w: number; h: number;
  /** Pixels per mm. */
  ppm: number;
  /** Material at a point: 1–8 a surface, 0 the bare table, -1 nothing (transparent). */
  code(x: number, y: number): number;
}

/**
 * The whole ground as one picture. Row 0 is the far side (largest y), as textures expect.
 * Borders between materials are shifted by noise, so they look natural instead of square.
 */
export function groundCanvas(p: GroundPicture): HTMLCanvasElement {
  const W = Math.max(1, Math.round(p.w * p.ppm)), H = Math.max(1, Math.round(p.h * p.ppm));
  // the material is decided on a grid of 2.5 mm, read through two layers of noise
  const cell = 2.5, gc = Math.ceil(p.w / cell) + 2, gr = Math.ceil(p.h / cell) + 2;
  const codes = new Int8Array(gc * gr), shade = new Float32Array(gc * gr);
  for (let j = 0; j < gr; j++) for (let i = 0; i < gc; i++) {
    const x = p.x0 + i * cell, y = p.y0 + j * cell;
    // a gentle wobble keeps borders natural; kept small so a narrow stroke keeps a clean edge
    const ox = (noise(x / 34, y / 34, 1) - 0.5) * 11 + (noise(x / 7, y / 7, 3) - 0.5) * 3;
    const oy = (noise(x / 34, y / 34, 2) - 0.5) * 11 + (noise(x / 7, y / 7, 4) - 0.5) * 3;
    codes[j * gc + i] = p.code(x + ox, y + oy);
    shade[j * gc + i] = 0.9 + noise(x / 260, y / 260, 5) * 0.14 + noise(x / 60, y / 60, 6) * 0.06;
  }
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const cx = cv.getContext('2d')!, img = cx.createImageData(W, H), out = img.data;
  const set = new Map<number, Tile>();
  const tileOf = (code: number) => { let t = set.get(code); if (!t) set.set(code, (t = tile(code, p.ppm))); return t; };
  const offX = Math.round(p.x0 * p.ppm), offY = Math.round((p.y0 + p.h) * p.ppm);
  // a grainy border: each pixel looks up a cell close by, with a jitter from a small random table
  const jit = new Float32Array(2 * 4096);
  for (let k = 0; k < 4096; k++) { jit[2 * k] = (hash(k, 0, 9) - 0.5) * 1.6; jit[2 * k + 1] = (hash(k, 1, 10) - 0.5) * 1.6; }
  const per = 1 / (p.ppm * cell);
  for (let r = 0; r < H; r++) {
    const fj = (p.h - (r + 0.5) / p.ppm) / cell;
    for (let q = 0; q < W; q++) {
      const jk = (((r * 7) & 63) * 64 + ((q + r * 13) & 63)) * 2;
      const i = Math.round((q + 0.5) * per + jit[jk]), j = Math.round(fj + jit[jk + 1]);
      const k = Math.max(0, Math.min(gr - 1, j)) * gc + Math.max(0, Math.min(gc - 1, i));
      const code = codes[k], o = (r * W + q) * 4;
      if (code < 0) continue;
      const t = tileOf(code);
      // world-anchored, so the pattern runs on seamlessly between ground and hills
      const tx = (((q + offX) % t.n) + t.n) % t.n, ty = (((offY - r) % t.n) + t.n) % t.n, s = (ty * t.n + tx) * 4, f = shade[k];
      out[o] = t.d[s] * f; out[o + 1] = t.d[s + 1] * f; out[o + 2] = t.d[s + 2] * f; out[o + 3] = 255;
    }
  }
  cx.putImageData(img, 0, 0);
  return cv;
}

/** Fine ripples on water, as a tangent-space normal map that repeats. */
export function rippleCanvas(n = 256): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const c = cv.getContext('2d')!, img = c.createImageData(n, n), d = img.data;
  const ht = (x: number, y: number) => noise(x / 16, y / 16, 21, n / 16) * 0.7 + noise(x / 6.4, y / 6.4, 22, n / 6.4) * 0.3;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = ht(x + 1, y) - ht(x - 1, y), dy = ht(x, y + 1) - ht(x, y - 1), k = (y * n + x) * 4;
    const nx = -dx * 6, ny = -dy * 6, l = Math.hypot(nx, ny, 1);
    d[k] = (nx / l * 0.5 + 0.5) * 255; d[k + 1] = (ny / l * 0.5 + 0.5) * 255; d[k + 2] = (1 / l * 0.5 + 0.5) * 255; d[k + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  return cv;
}

/** Cut stone blocks in courses, for portals; one tile is `mm` square. */
export function masonryCanvas(mm = 64, ppm = 6): HTMLCanvasElement {
  const n = Math.round(mm * ppm), cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const c = cv.getContext('2d')!, r = rand(77);
  c.scale(ppm, ppm);
  c.fillStyle = '#4c4743'; c.fillRect(0, 0, mm, mm);
  const course = 6.4, rows = Math.round(mm / course), ch = mm / rows;
  for (let row = 0; row < rows; row++) {
    let x = row % 2 ? -5 : 0;
    while (x < mm) {
      const w = 7 + r() * 6, l = 46 + r() * 16, h = 25 + r() * 15;
      for (const dx of [0, -mm]) {
        const px = x + dx + 0.35, py = row * ch + 0.35;
        const g = c.createLinearGradient(px, py, px + w, py + ch);
        g.addColorStop(0, hsl(h, 8, l + 6)); g.addColorStop(1, hsl(h, 8, l - 8));
        c.fillStyle = g; c.fillRect(px, py, w - 0.7, ch - 0.7);
      }
      x += w;
    }
  }
  c.globalAlpha = 0.5;
  for (let k = 0; k < 1500; k++) { c.fillStyle = hsl(30, 6, 20 + r() * 60); c.fillRect(r() * mm, r() * mm, 0.25, 0.25); }
  return cv;
}

/** Red brick in stretcher bond with light mortar, for walls; one tile is `mm` square (H0: a course is about 0.9 mm). */
export function brickCanvas(mm = 48, ppm = 8): HTMLCanvasElement {
  const n = Math.round(mm * ppm), cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const c = cv.getContext('2d')!, r = rand(91);
  c.scale(ppm, ppm);
  c.fillStyle = '#b3a998'; c.fillRect(0, 0, mm, mm);
  const ch = mm / Math.round(mm / 1.6), bw = mm / Math.round(mm / 3.4);
  for (let row = 0, y = 0; y < mm - 0.01; row++, y += ch) {
    for (let x = row % 2 ? -bw / 2 : 0; x < mm; x += bw) {
      c.fillStyle = hsl(8 + r() * 14, 38 + r() * 18, 30 + r() * 14);
      for (const dx of [0, -mm]) c.fillRect(x + dx + 0.18, y + 0.18, bw - 0.36, ch - 0.36);
    }
  }
  c.globalAlpha = 0.35;
  for (let k = 0; k < 1200; k++) { c.fillStyle = hsl(15, 20, 15 + r() * 60); c.fillRect(r() * mm, r() * mm, 0.2, 0.2); }
  return cv;
}

/** Cast concrete: light grey with faint formwork joints and stains; one tile is `mm` square. */
export function concreteCanvas(mm = 96, ppm = 4): HTMLCanvasElement {
  const n = Math.round(mm * ppm), cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const c = cv.getContext('2d')!, r = rand(57);
  c.scale(ppm, ppm);
  c.fillStyle = '#b4b1a9'; c.fillRect(0, 0, mm, mm);
  for (let k = 0; k < 60; k++) {
    const x = r() * mm, y = r() * mm, s = 2 + r() * 9;
    c.fillStyle = hsl(40, 5, 55 + r() * 25, 0.18);
    c.beginPath(); c.arc(x, y, s, 0, Math.PI * 2); c.fill();
  }
  c.strokeStyle = 'rgba(70,68,62,0.35)'; c.lineWidth = 0.25;
  for (let y = 0; y < mm; y += mm / 4) { c.beginPath(); c.moveTo(0, y + 0.1); c.lineTo(mm, y + 0.1); c.stroke(); }
  for (let x = 0; x < mm; x += mm / 2) { c.beginPath(); c.moveTo(x + 0.1, 0); c.lineTo(x + 0.1, mm); c.stroke(); }
  c.globalAlpha = 0.5;
  for (let k = 0; k < 2500; k++) { c.fillStyle = hsl(40, 4, 30 + r() * 50); c.fillRect(r() * mm, r() * mm, 0.18, 0.18); }
  return cv;
}
