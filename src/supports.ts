// What holds raised track up: open piers (the default), a closed embankment with sloping sides
// or retaining walls, and a bridge wherever the raised track crosses over other track.
// Pure geometry, shared by the 3D view, the 2D plan and the tests.
import { C_TRACK, systemOf } from './c-track.ts';
import type { Pose } from './geometry.ts';
import type { Placed } from './layout.ts';
import { samplePath } from './render.ts';

/** Faces of a closed ramp. Grass and gravel slope at the usual 1:1.5; the others are steep walls. */
export const BANKS = {
  grass: { name: 'Grass embankment', slope: 1.5, colour: '#7da35a' },
  gravel: { name: 'Gravel embankment', slope: 1.5, colour: '#a5a097' },
  brick: { name: 'Brick wall', slope: 0.1, colour: '#a0553f' },
  stone: { name: 'Stone wall', slope: 0.12, colour: '#8c857e' },
  concrete: { name: 'Concrete wall', slope: 0.04, colour: '#b9b6ae' },
} as const;
export type Bank = keyof typeof BANKS;

/** Classic bridges for where raised track crosses other track. */
export const BRIDGES = {
  girder: { name: 'Plate girder' },
  truss: { name: 'Warren truss (through)' },
  lattice: { name: 'Lattice girder' },
  bowstring: { name: 'Bowstring arch' },
  arch: { name: 'Stone arch' },
} as const;
export type BridgeModel = keyof typeof BRIDGES;
export const DEFAULT_BRIDGE: BridgeModel = 'girder';

export const isBank = (v: unknown): v is Bank => typeof v === 'string' && v in BANKS;
export const isBridge = (v: unknown): v is BridgeModel => typeof v === 'string' && v in BRIDGES;

export interface Sample { x: number; y: number; z: number; h: number }

/** Samples every 4 mm along every route of a placed piece; height linear between the connectors, `h` in radians. */
export function routeSamples(p: Placed, every = 4): Sample[][] {
  const piece = C_TRACK[p.article];
  const r = (p.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return piece.routes.map((route) => {
    const pts: Pose[] = samplePath(route.start, route.segments, every);
    const z0 = p.z?.[route.from] ?? 0, z1 = route.to ? p.z?.[route.to] ?? z0 : z0;
    let run = 0;
    const cum = pts.map((q, i) => (i ? (run += Math.hypot(q.x - pts[i - 1].x, q.y - pts[i - 1].y)) : 0));
    const total = run || 1;
    return pts.map((q, i) => ({
      x: p.x + c * q.x - s * q.y, y: p.y + s * q.x + c * q.y,
      z: z0 + ((z1 - z0) * cum[i]) / total, h: ((q.heading + p.rot) * Math.PI) / 180,
    }));
  });
}

export const SUPPORT = {
  /** Half the width of the top of a bank or deck: C track, and LEGO track. */
  top: 26, topLego: 40,
  /** Half the width kept free around lower track. */
  lower: 25,
  /** Lower track counts as underneath when it is at least this much lower. */
  below: 30,
  /** Raised track below this height needs no bridge (it is still on the ramp's foot). */
  minZ: 30,
  /** Extra length on each end of a bridge, past the lower track, for the abutments. */
  margin: 16,
};
const topOf = (p: Placed) => (systemOf(p.article) === 'lego' ? SUPPORT.topLego : SUPPORT.top);
const raisedAt = (p: Placed) => !!p.z && Object.values(p.z).some((v) => v > 0.5);

/** A bridge: a straight span from (x0, y0, z0) to (x1, y1, z1) at the top of the deck. */
export interface Bridge { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; model: BridgeModel; width: number; /** height of the track underneath */ under: number }

interface Lower { x: number; y: number; z: number }
function lowerSamples(pieces: Placed[]): (Lower & { id: number })[] {
  const out: (Lower & { id: number })[] = [];
  for (const p of pieces) for (const route of routeSamples(p, 8)) for (const q of route) out.push({ x: q.x, y: q.y, z: q.z, id: p.id });
  return out;
}

/**
 * Where raised track crosses over other track: each place becomes one straight bridge. The span
 * covers the samples of the upper track whose deck would stand on the lower track, plus a margin.
 */
export function bridgeSites(pieces: Placed[]): Bridge[] {
  const raised = pieces.filter(raisedAt);
  if (!raised.length) return [];
  const low = lowerSamples(pieces);
  const hits: (Sample & { model: BridgeModel; width: number; under: number })[] = [];
  for (const p of raised) {
    const half = topOf(p), reach = half + SUPPORT.lower;
    for (const route of routeSamples(p)) for (const q of route) {
      if (q.z < SUPPORT.minZ) continue;
      const cx = Math.cos(q.h), cy = Math.sin(q.h);
      let under = -1;
      for (const s of low) {
        if (s.id === p.id || s.z > q.z - SUPPORT.below) continue;
        const dx = s.x - q.x, dy = s.y - q.y;
        if (Math.abs(dx) > reach || Math.abs(dy) > reach) continue;
        const along = dx * cx + dy * cy, lat = -dx * cy + dy * cx;
        if (Math.abs(along) < 6 && Math.abs(lat) < reach) { under = Math.max(under, s.z); }
      }
      if (under >= 0) hits.push({ ...q, model: isBridge(p.bridge) ? p.bridge : DEFAULT_BRIDGE, width: 2 * half, under });
    }
  }
  // samples close together belong to one crossing
  const group = hits.map((_, i) => i);
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i])));
  for (let i = 0; i < hits.length; i++) for (let j = i + 1; j < hits.length; j++)
    if (Math.hypot(hits[i].x - hits[j].x, hits[i].y - hits[j].y) < 14 && Math.abs(hits[i].z - hits[j].z) < 10) group[root(j)] = root(i);
  const sets = new Map<number, typeof hits>();
  hits.forEach((h, i) => { const r = root(i); if (!sets.has(r)) sets.set(r, []); sets.get(r)!.push(h); });
  const out: Bridge[] = [];
  for (const set of sets.values()) {
    // the two samples farthest apart are the ends
    let a = set[0], b = set[0], far = -1;
    for (const p of set) for (const q of set) { const d = Math.hypot(p.x - q.x, p.y - q.y); if (d > far) { far = d; a = p; b = q; } }
    let ux = Math.cos(a.h), uy = Math.sin(a.h);
    if (far > 1) { ux = (b.x - a.x) / far; uy = (b.y - a.y) / far; }
    const m = SUPPORT.margin + SUPPORT.lower;
    out.push({
      x0: a.x - ux * m, y0: a.y - uy * m, z0: a.z, x1: b.x + ux * m, y1: b.y + uy * m, z1: b.z,
      model: set[0].model, width: Math.max(...set.map((s) => s.width)), under: Math.max(...set.map((s) => s.under)),
    });
  }
  return out;
}

/** Whether a point of track at height z lies on a bridge (inside its span, on its deck). */
export function onBridge(bridges: Bridge[], q: { x: number; y: number; z: number }): Bridge | null {
  for (const b of bridges) {
    const L = Math.hypot(b.x1 - b.x0, b.y1 - b.y0) || 1, ux = (b.x1 - b.x0) / L, uy = (b.y1 - b.y0) / L;
    const dx = q.x - b.x0, dy = q.y - b.y0, t = dx * ux + dy * uy, lat = -dx * uy + dy * ux;
    if (t < 0 || t > L || Math.abs(lat) > b.width / 2 + 6) continue;
    const z = b.z0 + ((b.z1 - b.z0) * t) / L;
    if (Math.abs(z - q.z) < 12) return b;
  }
  return null;
}

/** A point of an embankment: the track's centre line with the reach of each side's foot. */
export interface BankPoint extends Sample { /** half width of the top */ top: number; left: number; right: number }
export interface BankRun { bank: Bank; pts: BankPoint[] }

/**
 * The embankments: runs of points along banked track, broken where the track is on a bridge.
 * Each side reaches out by `slope × height`, but stops short of lower track running alongside
 * (there the side becomes a steep wall instead of burying the track).
 */
export function bankRuns(pieces: Placed[], bridges = bridgeSites(pieces)): BankRun[] {
  const banked = pieces.filter((p) => isBank(p.bank) && raisedAt(p));
  if (!banked.length) return [];
  const low = lowerSamples(pieces);
  const out: BankRun[] = [];
  for (const p of banked) {
    const bank = p.bank as Bank, slope = BANKS[bank].slope, top = topOf(p);
    for (const route of routeSamples(p)) {
      let run: BankPoint[] = [];
      const flush = () => { if (run.length > 1) out.push({ bank, pts: run }); run = []; };
      for (const q of route) {
        if (onBridge(bridges, q)) { flush(); continue; }
        const reach = top + Math.max(0, q.z) * slope;
        let left = reach, right = reach;
        const cx = Math.cos(q.h), cy = Math.sin(q.h), far = reach + SUPPORT.lower;
        for (const s of low) {
          if (s.id === p.id || s.z > q.z - 3) continue;
          const dx = s.x - q.x, dy = s.y - q.y;
          if (Math.abs(dx) > far || Math.abs(dy) > far) continue;
          const along = dx * cx + dy * cy, lat = -dx * cy + dy * cx;
          if (Math.abs(along) > 8) continue;
          if (lat > 0) left = Math.min(left, Math.max(top, lat - SUPPORT.lower));
          else right = Math.min(right, Math.max(top, -lat - SUPPORT.lower));
        }
        run.push({ ...q, top, left, right });
      }
      flush();
    }
  }
  return out;
}

/** Bridges and embankments together, remembered for the last layout (the plan redraws often). */
let memo: { key: string; bridges: Bridge[]; banks: BankRun[] } | null = null;
export function supportsOf(pieces: Placed[]): { bridges: Bridge[]; banks: BankRun[] } {
  const key = pieces.filter(raisedAt).length
    ? pieces.map((p) => `${p.id}|${p.article}|${p.x}|${p.y}|${p.rot}|${p.z ? JSON.stringify(p.z) : ''}|${p.bank ?? ''}|${p.bridge ?? ''}`).join(';')
    : '';
  if (memo?.key === key) return memo;
  const bridges = key ? bridgeSites(pieces) : [];
  memo = { key, bridges, banks: key ? bankRuns(pieces, bridges) : [] };
  return memo;
}
