// Liveries painted in code: the sides of a vehicle drawn on canvas, in millimetres, and wrapped
// onto the 3D body. No photographs, so no licences; one picture per model and length, cached.
import * as THREE from 'three';

export type Livery = 'ns1600' | 'icr';
export interface LiveryOpts { number?: string; cls?: '1' | '2' }

const PPM = 10; // pixels per millimetre
const NS_YELLOW = '#f2b300', NS_GREY = '#3a4045', ICR_BLUE = '#3f72b8';

/** A canvas in mm with y up (0 at the bottom), and a way to write text the right way round. */
function sheet(w: number, h: number) {
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * PPM); cv.height = Math.round(h * PPM);
  const c = cv.getContext('2d')!;
  c.translate(0, cv.height); c.scale(PPM, -PPM);
  const rect = (x: number, y: number, rw: number, rh: number, col: string) => { c.fillStyle = col; c.fillRect(x, y, rw, rh); };
  const line = (x0: number, y0: number, x1: number, y1: number, col: string, lw = 0.25) => { c.strokeStyle = col; c.lineWidth = lw; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };
  const text = (t: string, x: number, y: number, size: number, col: string, align: CanvasTextAlign = 'left', weight = 700) => {
    c.save(); c.translate(x, y); c.scale(1, -1);
    c.font = `${weight} ${size}px Helvetica, Arial, sans-serif`; c.fillStyle = col; c.textAlign = align; c.textBaseline = 'alphabetic';
    c.fillText(t, 0, 0); c.restore();
  };
  return { cv, c, rect, line, text };
}

/** The NS double-arrow logo, drawn with strokes, `s` mm wide, centred on (x, y). */
function nsLogo(c: CanvasRenderingContext2D, x: number, y: number, s: number, col: string) {
  c.save(); c.translate(x, y); c.scale(s, s);
  c.strokeStyle = col; c.lineWidth = 0.13; c.lineJoin = 'miter'; c.lineCap = 'butt';
  const pl = (pts: number[][]) => { c.beginPath(); pts.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py))); c.stroke(); };
  // two arrows pointing opposite ways, joined by a diagonal: left chevron with the top bar,
  // right chevron with the bottom bar
  pl([[0.12, 0.27], [-0.27, 0.27], [-0.5, 0.0], [-0.27, -0.27]]);
  pl([[-0.12, -0.27], [0.27, -0.27], [0.5, 0.0], [0.27, 0.27]]);
  pl([[0.12, 0.27], [-0.12, -0.27]]);
  c.restore();
}

const cache = new Map<string, THREE.CanvasTexture>();
const finish = (key: string, cv: HTMLCanvasElement) => {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  cache.set(key, t);
  return t;
};

/**
 * NS 1600 (Alsthom, 1981): yellow with a dark grey band under the roof and along the skirt, a long
 * grille panel in the middle, cab doors with handrails, the logo near both ends and the number
 * low down. x runs from the rear (0) to the front (len); y from the bottom of the body (0) up to h.
 */
export function ns1600Side(len: number, h: number, o: LiveryOpts = {}): THREE.CanvasTexture {
  const key = `ns1600|${len}|${h}|${o.number}`;
  if (cache.has(key)) return cache.get(key)!;
  const { cv, c, rect, line, text } = sheet(len, h);
  const X = (f: number) => len - f * len; // f measured from the front
  rect(0, 0, len, h, NS_YELLOW);
  rect(0, h - 6, len, 6, NS_GREY);
  rect(0, 0, len, 3.4, NS_GREY);
  line(0, h - 6, len, h - 6, '#2a2e31', 0.3);
  // cab side windows and doors at both ends (the loco is the same seen from either end)
  for (const [win, door] of [[[X(0.095), X(0.055)], [X(0.15), X(0.105)]], [[X(0.945), X(0.905)], [X(0.895), X(0.85)]]] as const) {
    const [w0, w1] = [Math.min(...win), Math.max(...win)], [d0, d1] = [Math.min(...door), Math.max(...door)];
    rect(w0, h - 13.5, w1 - w0, 9, '#1c2328'); rect(w0 + 0.4, h - 13.1, w1 - w0 - 0.8, 3, '#3c4a55');
    c.strokeStyle = '#7e6a10'; c.lineWidth = 0.3; c.strokeRect(d0, 3.4, d1 - d0, h - 9.6);
    rect(d0 + 1, h - 13, d1 - d0 - 2, 6, '#1c2328');
    for (const hx of [d0 - 0.8, d1 + 0.8]) { line(hx, 6, hx, h - 9, '#d7dadc', 0.45); line(hx, 6, hx, h - 9, '#8e9396', 0.15); }
  }
  // the grille: a dark panel with fine vertical slats
  const g0 = X(0.76), g1 = X(0.33), gy0 = 10.5, gy1 = h - 8;
  rect(g0 - 0.5, gy0 - 0.5, g1 - g0 + 1, gy1 - gy0 + 1, '#2b3034');
  rect(g0, gy0, g1 - g0, gy1 - gy0, '#3b4146');
  for (let x = g0 + 0.6; x < g1; x += 0.9) line(x, gy0 + 0.3, x, gy1 - 0.3, '#2c3135', 0.35);
  line(g0, gy1 - 0.2, g1, gy1 - 0.2, '#53595e', 0.3);
  // logos near both doors, number low down at the front end, builder's plate in the middle
  nsLogo(c, X(0.245), h - 11.5, 9, '#151515');
  nsLogo(c, X(0.81), h - 11.5, 9, '#151515');
  text(o.number ?? '1657', X(0.31), 4.6, 6.4, '#151515', 'left', 800);
  rect(len / 2 - 4, 6, 8, 1.6, '#e6e3da'); text('ALSTHOM', len / 2, 6.35, 1.1, '#333', 'center', 700);
  // panel joints and a little weathering
  for (const f of [0.2, 0.5, 0.88]) line(X(f), 3.4, X(f), h - 6, 'rgba(90,70,0,.35)', 0.15);
  const gr = c.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(0,0,0,.12)'); gr.addColorStop(0.25, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(255,255,255,.06)');
  c.fillStyle = gr; c.fillRect(0, 0, len, h);
  return finish(key, cv);
}

/** NS 1600 front below the windscreen: yellow, grey skirt, number plate in the middle. */
export function ns1600Nose(w: number, h: number, o: LiveryOpts = {}): THREE.CanvasTexture {
  const key = `ns1600nose|${w}|${h}|${o.number}`;
  if (cache.has(key)) return cache.get(key)!;
  const { cv, rect, text, c } = sheet(w, h);
  rect(0, 0, w, h, NS_YELLOW);
  rect(0, 0, w, 2.6, NS_GREY);
  rect(w / 2 - 5, 4.3, 10, 3.2, '#151515'); rect(w / 2 - 4.6, 4.6, 9.2, 2.6, NS_YELLOW);
  text(o.number ?? '1657', w / 2, 5.05, 2.2, '#151515', 'center', 800);
  c.fillStyle = 'rgba(0,0,0,.08)'; c.fillRect(0, h - 1, w, 1);
  return finish(key, cv);
}

/**
 * NS ICR coach (Intercity Rijtuig): blue upper body and yellow lower band, a thin yellow line under
 * the roof, white-framed windows, doors at both ends, class numbers and the logo on the yellow.
 */
export function icrSide(len: number, h: number, o: LiveryOpts = {}): THREE.CanvasTexture {
  const key = `icr|${len}|${h}|${o.cls}`;
  if (cache.has(key)) return cache.get(key)!;
  const { cv, c, rect, line, text } = sheet(len, h);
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
  };
  // doors at both ends, with a tall narrow window; a smaller window beside each door
  for (const [d0, side] of [[5, 1], [len - 13, -1]] as const) {
    c.strokeStyle = 'rgba(15,25,45,.55)'; c.lineWidth = 0.3; c.strokeRect(d0, 1.2, 8, h - 3.5);
    glass(d0 + 2.4, 3.2, band + 1.5, wy1);
    glass(side > 0 ? d0 + 11 : d0 - 7, 4, wy0, wy1, 0.8);
    text(cls, side > 0 ? 2.2 : len - 2.2, h - 7, 4.2, '#ffffff', 'center', 800);
  }
  // the passenger windows, evenly spaced between the vestibules
  const from = 24, to = len - 24, n = Math.max(3, Math.round((to - from) / 18)), pitch = (to - from) / n;
  for (let i = 0; i < n; i++) glass(from + i * pitch + 2, pitch - 4);
  nsLogo(c, from + 6, band * 0.48, 9, '#151515');
  rect(len / 2 - 6, band * 0.38, 12, 0.5, 'rgba(20,20,20,.7)'); // the vehicle number, too small to read in H0
  const gr = c.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(0,0,0,.10)'); gr.addColorStop(0.3, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(255,255,255,.05)');
  c.fillStyle = gr; c.fillRect(0, 0, len, h);
  return finish(key, cv);
}
