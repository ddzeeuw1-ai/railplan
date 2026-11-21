// Liveries painted in code: the sides of a vehicle drawn on canvas, in millimetres, and wrapped
// onto the 3D body. No photographs, so no licences; one picture per model and length, cached.
//
// Operator logos are not drawn here. Where a livery carries one there is a decal slot instead:
// the user can put their own image in it (Drive tab), and it is painted at the logo's place.
import * as THREE from 'three';

export type Livery = 'ns1600' | 'icr' | 'db-double' | 'db-216';
export interface LiveryOpts { number?: string; cls?: '1' | '2' | '12'; cab?: boolean; body?: string }

const PPM = 10; // pixels per millimetre
export const NS_YELLOW = '#f0b400', NS_GREY = '#3b4044', ICR_BLUE = '#3f72b8';
export const DB_RED = '#c3161c', DB_GREY = '#d6d7d3', DB_PURPLE_RED = '#8e1d22';

// ---- decals: images the user supplies for the logo places ----
export type DecalSlot = 'ns';
const decals = new Map<DecalSlot, CanvasImageSource & { width: number; height: number }>();
let version = 0;
/** Changes whenever a decal changes, so vehicles know to repaint. */
export const liveryVersion = () => version;
export function setDecal(slot: DecalSlot, img: (CanvasImageSource & { width: number; height: number }) | null) {
  if (img) decals.set(slot, img); else decals.delete(slot);
  for (const t of cache.values()) { glows.get(t)?.dispose(); t.dispose(); }
  cache.clear(); version++;
}
export const hasDecal = (slot: DecalSlot) => decals.has(slot);

/** A canvas in mm with y up (0 at the bottom), and a way to write text the right way round. */
function sheet(w: number, h: number) {
  const cv = document.createElement('canvas');
  cv.width = Math.max(2, Math.round(w * PPM)); cv.height = Math.max(2, Math.round(h * PPM));
  const c = cv.getContext('2d')!;
  c.translate(0, cv.height); c.scale(PPM, -PPM);
  const rect = (x: number, y: number, rw: number, rh: number, col: string) => { c.fillStyle = col; c.fillRect(x, y, rw, rh); };
  const line = (x0: number, y0: number, x1: number, y1: number, col: string, lw = 0.25) => { c.strokeStyle = col; c.lineWidth = lw; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };
  const text = (t: string, x: number, y: number, size: number, col: string, align: CanvasTextAlign = 'left', weight = 700, family = 'Helvetica, Arial, sans-serif') => {
    c.save(); c.translate(x, y); c.scale(1, -1);
    c.font = `${weight} ${size}px ${family}`; c.fillStyle = col; c.textAlign = align; c.textBaseline = 'alphabetic';
    c.fillText(t, 0, 0); c.restore();
  };
  /** Paints the decal in this slot centred on (x, y), at most w × h mm, keeping its proportions. */
  const decal = (slot: DecalSlot, x: number, y: number, w: number, h: number) => {
    const img = decals.get(slot);
    if (!img) return;
    const k = Math.min(w / img.width, h / img.height), dw = img.width * k, dh = img.height * k;
    c.save(); c.translate(x - dw / 2, y + dh / 2); c.scale(1, -1); c.drawImage(img, 0, 0, dw, dh); c.restore();
  };
  const round = (x: number, y: number, rw: number, rh: number, r: number, col: string) => { c.fillStyle = col; c.beginPath(); c.roundRect(x, y, rw, rh, r); c.fill(); };
  // the lit layer: black, with the windows that glow at night (the cab or the saloon behind them)
  let litCv: HTMLCanvasElement | null = null, lc: CanvasRenderingContext2D | null = null;
  const lit = (x: number, y: number, rw: number, rh: number, strength = 1, r = 0.6) => {
    if (!lc) {
      litCv = document.createElement('canvas'); litCv.width = cv.width; litCv.height = cv.height;
      lc = litCv.getContext('2d')!; lc.fillStyle = '#000'; lc.fillRect(0, 0, litCv.width, litCv.height);
      lc.translate(0, litCv.height); lc.scale(PPM, -PPM);
    }
    // brighter towards the top of the window, where the ceiling lamps are
    const g = lc.createLinearGradient(0, y, 0, y + rh), v = Math.round(255 * strength);
    g.addColorStop(0, `rgb(${Math.round(v * 0.7)},${Math.round(v * 0.62)},${Math.round(v * 0.45)})`); g.addColorStop(1, `rgb(${v},${Math.round(v * 0.9)},${Math.round(v * 0.68)})`);
    lc.fillStyle = g; lc.beginPath(); lc.roundRect(x, y, rw, rh, r); lc.fill();
  };
  return { cv, c, rect, line, text, decal, round, lit, litCanvas: () => litCv };
}

/** The glow picture of a livery (windows lit from inside), if it has one. */
const glows = new WeakMap<THREE.Texture, THREE.CanvasTexture>();
export const glowOf = (t: THREE.Texture) => glows.get(t) ?? null;

const cache = new Map<string, THREE.CanvasTexture>();
const finish = (key: string, cv: HTMLCanvasElement, litCv: HTMLCanvasElement | null = null) => {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  cache.set(key, t);
  if (litCv) { const g = new THREE.CanvasTexture(litCv); g.colorSpace = THREE.SRGBColorSpace; glows.set(t, g); }
  return t;
};
const shade = (c: CanvasRenderingContext2D, w: number, h: number, top = 0.1) => {
  const gr = c.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, 'rgba(0,0,0,.10)'); gr.addColorStop(0.3, 'rgba(0,0,0,0)'); gr.addColorStop(1, `rgba(255,255,255,${top / 2})`);
  c.fillStyle = gr; c.fillRect(0, 0, w, h);
};

/**
 * NS 1600 (Alsthom, 1981) side, as built: yellow from the grey skirt up to the roof, a long dark
 * glazed band high up in the middle, the cab doors with a small window just behind each cab, the
 * logo places between door and band, and the number in large black figures under the band at
 * the front end. x runs from the rear (0) to the front (len); y from the top of the skirt (0) up.
 */
export function ns1600Side(len: number, h: number, o: LiveryOpts & { skirt?: number; glass?: number } = {}): THREE.CanvasTexture {
  const skirt = o.skirt ?? 0, glassFrom = o.glass ?? h;
  const key = `ns1600|${len}|${h}|${o.number}|${skirt}|${glassFrom}`;
  if (cache.has(key)) return cache.get(key)!;
  const { cv, c, rect, line, text, decal, round, lit, litCanvas } = sheet(len, h);
  rect(0, 0, len, h, NS_YELLOW);
  rect(0, 0, len, skirt, NS_GREY);
  line(0, skirt, len, skirt, 'rgba(0,0,0,.3)', 0.2);
  // the windscreen wraps round the corner: the cab's side glazing, at both ends
  for (const [x0, x1] of [[0, len * 0.062], [len * 0.938, len]]) {
    const g = c.createLinearGradient(0, glassFrom, 0, h); g.addColorStop(0, '#1f282e'); g.addColorStop(1, '#34414a');
    c.fillStyle = g; c.fillRect(x0, glassFrom, x1 - x0, h - glassFrom - 0.5);
    lit(x0, glassFrom, x1 - x0, h - glassFrom - 0.5, 0.45, 0);
  }
  line(0, h - 0.25, len, h - 0.25, '#55595c', 0.5); // the gutter under the roof
  // the glazed band: 23 % to 78 % of the length, starting just under the roof line
  const yh = h - skirt; // height of the yellow
  const b0 = 0.23 * len, b1 = 0.78 * len, by1 = h - 1.6, by0 = by1 - yh * 0.55;
  round(b0 - 0.35, by0 - 0.35, b1 - b0 + 0.7, by1 - by0 + 0.7, 0.9, '#2a2f33');
  const gl = c.createLinearGradient(0, by0, 0, by1); gl.addColorStop(0, '#2c363d'); gl.addColorStop(1, '#3c4850');
  c.fillStyle = gl; c.beginPath(); c.roundRect(b0, by0, b1 - b0, by1 - by0, 0.7); c.fill();
  for (const f of [0.25, 0.5, 0.75]) line(b0 + (b1 - b0) * f, by0, b0 + (b1 - b0) * f, by1, 'rgba(0,0,0,.35)', 0.25);
  c.fillStyle = 'rgba(255,255,255,.07)'; c.fillRect(b0 + 0.6, by1 - 2.2, b1 - b0 - 1.2, 1.1);
  // cab doors (both ends) with a small window and two handrails; the cab's own side glazing is modelled in 3D
  for (const [d0, d1] of [[len * 0.075, len * 0.115], [len * 0.885, len * 0.925]]) {
    c.strokeStyle = 'rgba(70,55,0,.55)'; c.lineWidth = 0.22; c.strokeRect(d0, skirt + 0.6, d1 - d0, h - skirt - 2.6);
    round(d0 + 0.9, h - 9, d1 - d0 - 1.8, 5.6, 0.4, '#20282d'); lit(d0 + 0.9, h - 9, d1 - d0 - 1.8, 5.6, 0.35, 0.4);
    for (const hx of [d0 - 0.6, d1 + 0.6]) { line(hx, skirt + 1.5, hx, h - 4, '#cfd2d2', 0.4); line(hx + 0.15, skirt + 1.5, hx + 0.15, h - 4, '#7f8384', 0.12); }
  }
  // logo places between door and band, near both ends
  decal('ns', len * 0.17, by0 + (by1 - by0) * 0.62, len * 0.075, (by1 - by0) * 0.75);
  decal('ns', len * 0.835, by0 + (by1 - by0) * 0.62, len * 0.075, (by1 - by0) * 0.75);
  // the number, large and black, under the front end of the band
  text(o.number ?? '1657', b1 - 0.5, by0 - yh * 0.27, yh * 0.22, '#141414', 'right', 700, 'Arial, Helvetica, sans-serif');
  // panel joints and a little weathering
  for (const f of [0.16, 0.5, 0.84]) line(len * f, skirt + 0.3, len * f, by0 - 0.6, 'rgba(90,70,0,.25)', 0.12);
  shade(c, len, h);
  return finish(key, cv, litCanvas());
}

/** NS 1600 nose front: yellow with the number plate low in the middle. */
export function ns1600Nose(w: number, h: number, o: LiveryOpts = {}): THREE.CanvasTexture {
  const key = `ns1600nose|${w}|${h}|${o.number}`;
  if (cache.has(key)) return cache.get(key)!;
  const { cv, rect, text, c } = sheet(w, h);
  rect(0, 0, w, h, NS_YELLOW);
  rect(w / 2 - 4.6, 1.2, 9.2, 2.7, '#1a1a1a'); rect(w / 2 - 4.3, 1.45, 8.6, 2.2, '#e9c23a');
  text(o.number ?? '1657', w / 2, 1.85, 1.9, '#141414', 'center', 800);
  c.fillStyle = 'rgba(0,0,0,.10)'; c.fillRect(0, h - 0.8, w, 0.8);
  return finish(key, cv);
}

/**
 * NS ICR coach (Intercity Rijtuig): blue upper body and a yellow lower band, a thin yellow line
 * under the roof, white-framed windows, doors at both ends, the class number, and the logo place
 * on the yellow.
 */
export function icrSide(len: number, h: number, o: LiveryOpts = {}): THREE.CanvasTexture {
  const key = `icr|${len}|${h}|${o.cls}`;
  if (cache.has(key)) return cache.get(key)!;
  const { cv, c, rect, line, text, decal, lit, litCanvas } = sheet(len, h);
  const cls = o.cls ?? '2', band = h * 0.42;
  rect(0, 0, len, h, ICR_BLUE);
  rect(0, 0, len, band, NS_YELLOW);
  rect(0, h - 1.1, len, 1.1, NS_YELLOW);
  rect(0, 0, len, 1.2, '#2f3337');
  line(0, band, len, band, 'rgba(0,0,0,.25)', 0.2);
  const wy0 = band + 2.2, wy1 = h - 3.4;
  const glass = (x: number, w: number, y0 = wy0, y1 = wy1, r = 1.2) => {
    c.fillStyle = '#e9ecee'; c.beginPath(); c.roundRect(x - 0.6, y0 - 0.6, w + 1.2, y1 - y0 + 1.2, r + 0.5); c.fill();
    const g = c.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, '#2c3a44'); g.addColorStop(1, '#14191d');
    c.fillStyle = g; c.beginPath(); c.roundRect(x, y0, w, y1 - y0, r); c.fill();
    c.fillStyle = 'rgba(255,255,255,.08)'; c.fillRect(x + 0.4, y1 - 2.2, w - 0.8, 1.2);
    lit(x, y0, w, y1 - y0, 1, r);
  };
  for (const [d0, side] of [[5, 1], [len - 13, -1]] as const) {
    c.strokeStyle = 'rgba(15,25,45,.55)'; c.lineWidth = 0.3; c.strokeRect(d0, 1.2, 8, h - 3.5);
    glass(d0 + 2.4, 3.2, band + 1.5, wy1);
    glass(side > 0 ? d0 + 11 : d0 - 7, 4, wy0, wy1, 0.8);
    text(cls === '12' ? '1' : cls, side > 0 ? 2.2 : len - 2.2, h - 7, 4.2, '#ffffff', 'center', 800);
  }
  const from = 24, to = len - 24, n = Math.max(3, Math.round((to - from) / 18)), pitch = (to - from) / n;
  for (let i = 0; i < n; i++) glass(from + i * pitch + 2, pitch - 4);
  decal('ns', from + 6, band * 0.5, 10, band * 0.55);
  rect(len / 2 - 6, band * 0.38, 12, 0.5, 'rgba(20,20,20,.7)');
  shade(c, len, h);
  return finish(key, cv, litCanvas());
}

/**
 * DB Regio double-deck coach (verkehrsrot): red, a light grey skirt, the upper and lower deck
 * windows in dark bands, entrance doors over the bogies, a yellow line over first-class windows.
 * The body drops between the bogies; `drop` is how far the lower deck sits below the ends.
 */
export function dbDoubleSide(len: number, h: number, drop: number, o: LiveryOpts = {}): THREE.CanvasTexture {
  const key = `dbdd|${len}|${h}|${drop}|${o.cls}|${o.cab}`;
  if (cache.has(key)) return cache.get(key)!;
  const { cv, c, rect, line, round, lit, litCanvas } = sheet(len, h + drop);
  const H = h + drop, end = len * 0.17; // the raised ends over the bogies
  rect(0, 0, len, H, DB_RED);
  rect(end, 0, len - 2 * end, 2.2, DB_GREY);            // skirt of the dropped middle
  rect(0, drop, end, 2.2, DB_GREY); rect(len - end, drop, end, 2.2, DB_GREY);
  // lower deck windows, then upper deck windows, each in a dark band
  const win = (x0: number, x1: number, y0: number, y1: number, n: number) => {
    round(x0, y0, x1 - x0, y1 - y0, 1.2, '#1b1f22');
    const p = (x1 - x0) / n;
    for (let i = 0; i < n; i++) {
      const gl = c.createLinearGradient(0, y0, 0, y1); gl.addColorStop(0, '#263039'); gl.addColorStop(1, '#3a4751');
      c.fillStyle = gl; c.beginPath(); c.roundRect(x0 + i * p + 0.6, y0 + 0.6, p - 1.2, y1 - y0 - 1.2, 0.9); c.fill();
      lit(x0 + i * p + 0.6, y0 + 0.6, p - 1.2, y1 - y0 - 1.2, 1, 0.9);
    }
  };
  const lo0 = 5, lo1 = lo0 + h * 0.3, up0 = drop + h * 0.52, up1 = up0 + h * 0.3;
  win(end + 4, len - end - 4, lo0, lo1, Math.round((len - 2 * end) / 22));
  win(o.cab ? end + 26 : 10, len - 10, up0, up1, Math.round((len - 20) / 22));
  if (o.cls === '12') rect(10, up1 + 1, (len - 20) * 0.42, 0.9, '#f2c400');
  // entrance doors in the raised ends, with their windows
  for (const d0 of [end * 0.25, len - end * 0.25 - 9]) {
    c.strokeStyle = 'rgba(40,0,0,.6)'; c.lineWidth = 0.3; c.strokeRect(d0, drop + 1.5, 9, h * 0.62);
    line(d0 + 4.5, drop + 1.5, d0 + 4.5, drop + 1.5 + h * 0.62, 'rgba(40,0,0,.5)', 0.2);
    round(d0 + 0.8, drop + h * 0.32, 3.2, h * 0.24, 0.6, '#1d2328'); round(d0 + 5, drop + h * 0.32, 3.2, h * 0.24, 0.6, '#1d2328');
    lit(d0 + 0.8, drop + h * 0.32, 3.2, h * 0.24, 0.7); lit(d0 + 5, drop + h * 0.32, 3.2, h * 0.24, 0.7);
  }
  // the slope where the floor drops, drawn as a shadow line
  for (const x of [end, len - end]) line(x, 0, x, drop + 2, 'rgba(0,0,0,.35)', 0.3);
  shade(c, len, H);
  return finish(key, cv, litCanvas());
}

/**
 * DB class 216 diesel (V 160 family) in purple-red: cab side windows and doors at both ends,
 * the long machine room in between with ventilation grilles, and the frame in black.
 */
export function db216Side(len: number, h: number, o: LiveryOpts = {}): THREE.CanvasTexture {
  const key = `db216|${len}|${h}|${o.number}|${o.body}`;
  if (cache.has(key)) return cache.get(key)!;
  const { cv, c, rect, line, text, round, lit, litCanvas } = sheet(len, h);
  const body = o.body ?? DB_PURPLE_RED;
  rect(0, 0, len, h, body);
  rect(0, 0, len, 2.4, '#1c1c1c');
  // a thin light line along the side, typical of the era
  rect(0, h * 0.46, len, 0.5, '#d8d4c8');
  const cab = len * 0.14;
  for (const x0 of [0, len - cab]) {
    round(x0 + cab * 0.35, h * 0.58, cab * 0.45, h * 0.3, 0.8, '#1d2429'); lit(x0 + cab * 0.35, h * 0.58, cab * 0.45, h * 0.3, 0.4, 0.8);
    c.strokeStyle = 'rgba(0,0,0,.45)'; c.lineWidth = 0.25; c.strokeRect(x0 + cab * 0.08 + (x0 ? cab * 0.55 : 0), 2.6, cab * 0.3, h * 0.82);
  }
  // machine room: louvres in groups
  const m0 = cab + 6, m1 = len - cab - 6, groups = 5, gw = (m1 - m0) / groups;
  for (let i = 0; i < groups; i++) {
    const x0 = m0 + i * gw + 1.5, x1 = x0 + gw - 3;
    rect(x0, h * 0.56, x1 - x0, h * 0.3, 'rgba(0,0,0,.22)');
    for (let y = h * 0.56 + 0.7; y < h * 0.86; y += 1.1) line(x0 + 0.3, y, x1 - 0.3, y, 'rgba(0,0,0,.45)', 0.35);
  }
  if (o.number) text(o.number, len / 2, h * 0.2, 2.4, '#e9e6dc', 'center', 700);
  shade(c, len, h);
  return finish(key, cv, litCanvas());
}
