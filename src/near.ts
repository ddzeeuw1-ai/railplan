// Small geometry helpers for questions about what lies near a point.
import { type Pt } from './table.ts';

/** Points in buckets of 100 mm, for quick "what is near here" questions. */
export class Buckets<T extends { x: number; y: number }> {
  private m = new Map<number, T[]>();
  private c: number;
  constructor(items: T[], c = 100) { this.c = c; for (const it of items) this.cell(it.x, it.y, true)!.push(it); }
  private cell(x: number, y: number, make = false) {
    const k = Math.floor(x / this.c) * 100003 + Math.floor(y / this.c);
    let a = this.m.get(k);
    if (!a && make) this.m.set(k, (a = []));
    return a;
  }
  near(x: number, y: number, r: number, f: (it: T) => void) {
    const c = this.c;
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++)
      for (let j = Math.floor((y - r) / c); j <= Math.floor((y + r) / c); j++) {
        const a = this.m.get(i * 100003 + j);
        if (a) for (const it of a) f(it);
      }
  }
}

/** A polyline with points about `step` apart. */
export function densify(pts: Pt[], step: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  if (pts.length) out.push(pts[pts.length - 1]);
  return out;
}
export const inside = (p: Pt, poly: Pt[]) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
};
