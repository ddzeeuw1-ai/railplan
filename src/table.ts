// Tafelvorm als polygoon. Eenheden: millimeters, zelfde assen als de meetkundekern.
export type Pt = { x: number; y: number };

export const signedArea = (poly: Pt[]) =>
  poly.reduce((sum, a, i) => {
    const b = poly[(i + 1) % poly.length];
    return sum + (a.x * b.y - b.x * a.y) / 2;
  }, 0);
export const area = (poly: Pt[]) => Math.abs(signedArea(poly));
export const edgeLength = (poly: Pt[], i: number) => {
  const a = poly[i], b = poly[(i + 1) % poly.length];
  return Math.hypot(b.x - a.x, b.y - a.y);
};
export const perimeter = (poly: Pt[]) => poly.reduce((sum, _, i) => sum + edgeLength(poly, i), 0);
export const bbox = (poly: Pt[]) => {
  const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};
export const snap = (v: number, step: number) => (step > 0 ? Math.round(v / step) * step : v);

/**
 * Geeft zijde i een nieuwe lengte. Alle hoekpunten die in de richting van de zijde
 * op of voorbij het eindpunt liggen schuiven mee, zodat haakse vormen haaks blijven.
 */
export function resizeEdge(poly: Pt[], i: number, newLength: number): Pt[] {
  const a = poly[i], b = poly[(i + 1) % poly.length];
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(newLength > 0) || len === 0) return poly;
  const dx = (b.x - a.x) / len, dy = (b.y - a.y) / len;
  const limit = b.x * dx + b.y * dy - 1e-6;
  const delta = newLength - len;
  return poly.map((p) => (p.x * dx + p.y * dy >= limit ? { x: p.x + dx * delta, y: p.y + dy * delta } : p));
}

const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
const properlyIntersect = (a: Pt, b: Pt, c: Pt, d: Pt) =>
  cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;

/** Waar als geen twee zijden elkaar kruisen. */
export function isSimple(poly: Pt[]): boolean {
  const n = poly.length;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      if (properlyIntersect(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n])) return false;
  return true;
}

export const presets = {
  rechthoek: (w: number, h: number): Pt[] => [
    { x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h },
  ],
  l: (w: number, h: number): Pt[] => [
    { x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h / 2 }, { x: w / 2, y: h / 2 }, { x: w / 2, y: h }, { x: 0, y: h },
  ],
  u: (w: number, h: number): Pt[] => [
    { x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: (2 * w) / 3, y: h },
    { x: (2 * w) / 3, y: h / 2 }, { x: w / 3, y: h / 2 }, { x: w / 3, y: h }, { x: 0, y: h },
  ],
};

/** Gat in de tafel (om in te staan). x en y zijn het midden. */
export type Hole =
  | { id: number; kind: 'rect'; x: number; y: number; w: number; h: number }
  | { id: number; kind: 'circle'; x: number; y: number; r: number };

export const holeArea = (h: Hole) => (h.kind === 'rect' ? h.w * h.h : Math.PI * h.r * h.r);

export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** Waar als punt p op de tafel ligt, minstens `margin` van elke rand en elk gat. */
export function clearOf(p: Pt, table: Pt[], holes: Hole[], margin: number): boolean {
  if (!pointInPolygon(p, table)) return false;
  for (let i = 0; i < table.length; i++) if (distToSegment(p, table[i], table[(i + 1) % table.length]) < margin) return false;
  for (const h of holes) {
    if (h.kind === 'circle') { if (Math.hypot(p.x - h.x, p.y - h.y) < h.r + margin) return false; }
    else if (Math.abs(p.x - h.x) < h.w / 2 + margin && Math.abs(p.y - h.y) < h.h / 2 + margin) return false;
  }
  return true;
}
