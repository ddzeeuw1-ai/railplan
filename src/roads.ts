// Roads: how high each one lies (over a hill or through it in a tunnel), where roads meet in a
// junction, and where the signs and barriers of a level crossing stand. Pure geometry, so the
// plan, the ground (land.ts) and the 3D view all agree and it can be tested.
import { Buckets, densify, inside } from './near.ts';
import { type Placed } from './layout.ts';
import { type Area, AREAS, type GroundLine, groundLines, outlineOf, RAISED_OVER } from './scenery.ts';
import { type Pt } from './table.ts';
import { heightAt, isFlat, type Portal, type Terrain, trackSamples, type TrackSample } from './terrain.ts';

export interface RoadPoint { x: number; y: number; z: number; /** inside a hill */ tunnel?: boolean }
export interface RoadLine { pts: RoadPoint[]; half: number; /** the area this road was drawn as */ id?: number; /** which ends (first, last) run into another road */ joined?: [boolean, boolean] }

/** Road tunnels: height of the arch, and least cover above the road for a tunnel. Lower ground is cut away beside the road. */
export const ROAD_TUNNEL = { archH: 60, cover: 58, minLength: 110, gap: 160 };
/** Width of a road tunnel's arch: the road with a kerb on either side. */
export const roadArchWidth = (half: number) => half * 2 + 14;
/** Side slope of banks beside roads and water (rise per mm). */
export const BANK = 1.6;
const STEP = 8;

/** Nearest point of a line: how far off it is, how far along the line, and whether it lies beyond an end. */
export function nearestOn(pts: Pt[], x: number, y: number): { d: number; s: number; x: number; y: number; beyond: boolean } {
  let best = { d: Infinity, s: 0, x: 0, y: 0, beyond: false }, run = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
    if (!len) continue;
    const t0 = ((x - a.x) * dx + (y - a.y) * dy) / (len * len), t = Math.max(0, Math.min(1, t0));
    const px = a.x + dx * t, py = a.y + dy * t, d = Math.hypot(px - x, py - y);
    if (d < best.d) best = { d, s: run + t * len, x: px, y: py, beyond: (i === 1 && t0 < -1e-6) || (i === pts.length - 1 && t0 > 1 + 1e-6) };
    run += len;
  }
  return best;
}
export const lengthOf = (pts: Pt[]) => pts.reduce((s, q, i) => s + (i ? Math.hypot(q.x - pts[i - 1].x, q.y - pts[i - 1].y) : 0), 0);
/** The point `s` along a line, and the direction it runs in there. */
export function along(pts: RoadPoint[], s: number): RoadPoint & { dx: number; dy: number } {
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len && (run + len >= s || i === pts.length - 1)) {
      const t = Math.max(0, Math.min(1, (s - run) / len));
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, tunnel: (t < 0.5 ? a : b).tunnel, dx: (b.x - a.x) / len, dy: (b.y - a.y) / len };
    }
    run += len;
  }
  return { ...pts[0], dx: 1, dy: 0 };
}
/** Whether a point lies on the surface of a road (its ends taken square). */
export function onRoad(r: RoadLine, x: number, y: number, pad = 0): boolean {
  const q = nearestOn(r.pts, x, y);
  return !q.beyond && q.d < r.half + pad;
}

// ---- junctions ----
/** One road at a junction: which, how far along it, and which end stops there (0: it runs through). */
export interface Leg { road: number; s: number; end: -1 | 0 | 1 }
export interface Junction { x: number; y: number; a: Leg; b: Leg }
/** Where roads cross, or where the end of one runs into another. */
export function junctions(roads: RoadLine[]): Junction[] {
  const out: Junction[] = [];
  const box = roads.map((r) => ({ x0: Math.min(...r.pts.map((p) => p.x)) - r.half, x1: Math.max(...r.pts.map((p) => p.x)) + r.half, y0: Math.min(...r.pts.map((p) => p.y)) - r.half, y1: Math.max(...r.pts.map((p) => p.y)) + r.half }));
  for (let i = 0; i < roads.length; i++) for (let j = i + 1; j < roads.length; j++) {
    const A = roads[i], B = roads[j], ba = box[i], bb = box[j];
    if (ba.x1 < bb.x0 || bb.x1 < ba.x0 || ba.y1 < bb.y0 || bb.y1 < ba.y0) continue;
    const la = lengthOf(A.pts), lb = lengthOf(B.pts);
    // a road that stops within the other's surface ends there
    const endOf = (s: number, len: number, other: number): -1 | 0 | 1 => (s < other + 2 && s <= len - s ? -1 : len - s < other + 2 ? 1 : 0);
    const found: Junction[] = [];
    const add = (x: number, y: number, sa: number, sb: number) => {
      if (found.some((q) => Math.hypot(q.x - x, q.y - y) < A.half + B.half)) return;
      found.push({ x, y, a: { road: i, s: sa, end: endOf(sa, la, B.half) }, b: { road: j, s: sb, end: endOf(sb, lb, A.half) } });
    };
    let sa = 0;
    for (let k = 1; k < A.pts.length; k++) {
      const p = A.pts[k - 1], q = A.pts[k], len = Math.hypot(q.x - p.x, q.y - p.y);
      let sb = 0;
      for (let m = 1; m < B.pts.length; m++) {
        const u = B.pts[m - 1], v = B.pts[m], lv = Math.hypot(v.x - u.x, v.y - u.y);
        const den = (q.x - p.x) * (v.y - u.y) - (q.y - p.y) * (v.x - u.x);
        if (Math.abs(den) > 1e-9) {
          const t = ((u.x - p.x) * (v.y - u.y) - (u.y - p.y) * (v.x - u.x)) / den, w = ((u.x - p.x) * (q.y - p.y) - (u.y - p.y) * (q.x - p.x)) / den;
          if (t >= 0 && t <= 1 && w >= 0 && w <= 1) add(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t, sa + t * len, sb + w * lv);
        }
        sb += lv;
      }
      sa += len;
    }
    for (const [P, Q, first] of [[A, B, true], [B, A, false]] as const) for (const [e, s] of [[P.pts[0], 0], [P.pts[P.pts.length - 1], first ? la : lb]] as const) {
      const n = nearestOn(Q.pts, e.x, e.y);
      if (n.d < Q.half) add(n.x, n.y, first ? s : n.s, first ? n.s : s);
    }
    out.push(...found);
  }
  return out;
}
/** The end of a road brought onto another road it (nearly) touches, so the two join; the point itself when none is near. */
export function snapRoadEnd(p: Pt, areas: Area[], self: number | null, reach = 26): Pt {
  let best: Pt | null = null, bd = Infinity;
  for (const a of areas) {
    if (a.kind !== 'road' || a.id === self || a.pts.length < 2) continue;
    const line = outlineOf(a), n = nearestOn(line, p.x, p.y);
    if (n.d > (a.width ?? AREAS.road.width) / 2 + reach || n.d >= bd) continue;
    bd = n.d; best = { x: n.x, y: n.y };
    // end to end: exactly onto the other road's own end
    for (const e of [line[0], line[line.length - 1]]) if (Math.hypot(e.x - n.x, e.y - n.y) < 24) best = { x: e.x, y: e.y };
  }
  return best ? { x: Math.round(best.x * 10) / 10, y: Math.round(best.y * 10) / 10 } : p;
}
/** The points of a road with both ends joined to any road they touch. */
export function joinRoadEnds(pts: Pt[], areas: Area[], self: number | null): Pt[] {
  if (pts.length < 2) return pts;
  const out = pts.slice(), n = out.length - 1, a = snapRoadEnd(pts[0], areas, self), b = snapRoadEnd(pts[n], areas, self);
  // both ends onto one spot would fold the road up: then only the end that lies nearest moves
  if (Math.hypot(a.x - b.x, a.y - b.y) < 30) return out;
  out[0] = a; out[n] = b;
  return out;
}
/** After road `id` moved: the side roads that ended on it before come along. */
export function followRoad(before: Area, areas: Area[]): void {
  const now = areas.find((a) => a.id === before.id);
  if (!now || now.kind !== 'road' || before.pts.length < 2) return;
  const was = outlineOf(before), is = outlineOf(now), total = lengthOf(was), half = (before.width ?? AREAS.road.width) / 2;
  for (const a of areas) {
    if (a.kind !== 'road' || a.id === now.id || a.pts.length < 2) continue;
    for (const i of [0, a.pts.length - 1]) {
      const n = nearestOn(was, a.pts[i].x, a.pts[i].y);
      if (n.d > Math.min(6, half)) continue;
      const q = along(is.map((p) => ({ ...p, z: 0 })), (n.s / (total || 1)) * lengthOf(is));
      a.pts[i] = { x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 };
    }
  }
}

// ---- how high a road lies ----
/** The hill as rivers, lakes and open track leave it: what a road meets on its way. */
function openGround(t: Terrain, areas: Area[], pieces: Placed[]): (x: number, y: number) => number {
  const rivers = new Buckets(areas.filter((a) => a.kind === 'river').flatMap((a) => densify(outlineOf(a), STEP).map((p) => ({ ...p, half: (a.width ?? AREAS.river.width) / 2 }))));
  const lakes = areas.filter((a) => a.kind === 'lake' && a.pts.length > 2).map((a) => { const poly = outlineOf(a); return { poly, edge: new Buckets(densify([...poly, poly[0]], STEP)) }; });
  const track = new Buckets<TrackSample>(trackSamples(pieces, t, 20).filter((s) => !s.tunnel));
  return (x, y) => {
    let h = heightAt(t, x, y);
    if (h < 0.5) return 0;
    rivers.near(x, y, 200, (p) => { h = Math.min(h, Math.max(0, Math.hypot(p.x - x, p.y - y) - p.half - 4) * BANK); });
    for (const l of lakes) {
      if (inside({ x, y }, l.poly)) return 0;
      l.edge.near(x, y, 120, (p) => { h = Math.min(h, Math.hypot(p.x - x, p.y - y) * BANK); });
    }
    track.near(x, y, 62, (s) => { const d = Math.hypot(s.x - x, s.y - y); if (d <= 62) h = Math.min(h, s.z + Math.max(0, d - 34) * 2.2); });
    return h;
  };
}
/** Evens out the climbs along a road. */
function even(pts: RoadPoint[]) {
  for (let pass = 0; pass < 3; pass++) {
    const z = pts.map((p) => p.z);
    pts.forEach((p, i) => {
      let s = 0, n = 0;
      for (let k = Math.max(0, i - 8); k <= Math.min(pts.length - 1, i + 8); k++) { s += z[k]; n++; }
      p.z = s / n;
    });
  }
}
/** Lifts the lower road at each junction to the higher one, so they meet level. */
export function levelJunctions(roads: RoadLine[], js: Junction[]): void {
  for (const j of js) {
    const za = along(roads[j.a.road].pts, j.a.s).z, zb = along(roads[j.b.road].pts, j.b.s).z, to = Math.max(za, zb);
    for (const [leg, z, other] of [[j.a, za, j.b], [j.b, zb, j.a]] as const) {
      const up = to - z, r = roads[leg.road], flat = roads[other.road].half + 4, fall = Math.max(60, up / 0.15);
      if (up < 0.05) continue;
      let s = 0;
      r.pts.forEach((p, i) => {
        if (i) s += Math.hypot(p.x - r.pts[i - 1].x, p.y - r.pts[i - 1].y);
        const d = Math.max(0, Math.abs(s - leg.s) - flat);
        if (d < fall) p.z += up * (1 - d / fall);
      });
    }
  }
}
/**
 * Every road with its height. A road keeps low: it follows the ground, but where the ground rises
 * above the line between its two ends it goes through the hill instead of over it: in a cutting
 * where the hill is low, in a tunnel where there is enough of it. A road set to climb goes over the top.
 */
export function roadProfiles(areas: Area[], terrain: Terrain | null, pieces: Placed[]): RoadLine[] {
  const t = isFlat(terrain) ? null : terrain, list = areas.filter((a) => a.kind === 'road' && a.pts.length > 1);
  const roads: RoadLine[] = list.map((a) => ({ id: a.id, half: (a.width ?? AREAS.road.width) / 2, joined: [false, false], pts: densify(outlineOf(a), STEP).map((p) => ({ ...p, z: t ? heightAt(t, p.x, p.y) : 0 })) }));
  const js = junctions(roads);
  for (const j of js) for (const leg of [j.a, j.b]) if (leg.end) roads[leg.road].joined![leg.end < 0 ? 0 : 1] = true;
  if (!t) return roads;
  const ground = openGround(t, areas, pieces);
  const hill = roads.map((r) => r.pts.map((p) => ground(p.x, p.y)));
  const lay = (k: number, z0: number, z1: number) => {
    const r = roads[k], total = lengthOf(r.pts) || 1;
    let s = 0;
    r.pts.forEach((p, i) => {
      if (i) s += Math.hypot(p.x - r.pts[i - 1].x, p.y - r.pts[i - 1].y);
      p.z = list[k].climb ? heightAt(t, p.x, p.y) : Math.min(hill[k][i], z0 + ((z1 - z0) * s) / total);
    });
    even(r.pts);
  };
  roads.forEach((_, k) => lay(k, hill[k][0], hill[k][hill[k].length - 1]));
  // a road that ends on another starts at that road's height, not at the top of the hill around it
  const at = (k: number, end: -1 | 1) => {
    const j = js.find((q) => (q.a.road === k && q.a.end === end) || (q.b.road === k && q.b.end === end));
    const o = j && (j.a.road === k ? j.b : j.a);
    return o ? along(roads[o.road].pts, o.s).z : null;
  };
  const ends = roads.map((_, k) => [at(k, -1), at(k, 1)]);
  ends.forEach(([a, b], k) => { if (a != null || b != null) lay(k, a ?? hill[k][0], b ?? hill[k][hill[k].length - 1]); });
  levelJunctions(roads, js);
  roads.forEach((r, k) => {
    if (list[k].climb) return;
    const open = js.flatMap((j) => [j.a, j.b].filter((l) => l.road === k).map((l) => ({ s: l.s, d: roads[(l === j.a ? j.b : j.a).road].half + 70 })));
    const S = [0];
    for (let i = 1; i < r.pts.length; i++) S.push(S[i - 1] + Math.hypot(r.pts[i].x - r.pts[i - 1].x, r.pts[i].y - r.pts[i - 1].y));
    const free = (i: number) => !open.some((o) => Math.abs(o.s - S[i]) < o.d);
    const inHill = r.pts.map((p, i) => hill[k][i] >= p.z + ROAD_TUNNEL.cover && free(i));
    // a short dip in the hill stays covered; a stretch too short for two portals is a cutting
    const runs = (want: boolean, f: (i0: number, i1: number) => void) => {
      for (let i = 0; i < inHill.length; i++) if (inHill[i] === want) { let e = i; while (e + 1 < inHill.length && inHill[e + 1] === want) e++; f(i, e); i = e; }
    };
    runs(false, (i, e) => {
      if (i === 0 || e === inHill.length - 1 || S[e] - S[i] > ROAD_TUNNEL.gap) return;
      for (let q = i; q <= e; q++) if (hill[k][q] < r.pts[q].z + 15 || !free(q)) return;
      for (let q = i; q <= e; q++) inHill[q] = true;
    });
    runs(true, (i, e) => { if (S[e] - S[i] < ROAD_TUNNEL.minLength) for (let q = i; q <= e; q++) inHill[q] = false; });
    r.pts.forEach((p, i) => { if (inHill[i]) p.tunnel = true; });
  });
  return roads;
}
/** The mouths of the road tunnels, each with the half width of its road. */
export function roadPortals(roads: RoadLine[]): (Portal & { half: number })[] {
  return roads.flatMap((r) => r.pts.flatMap((p, i) => {
    const q = r.pts[i - 1];
    if (!q || !!q.tunnel === !!p.tunnel) return [];
    const [out, inn] = p.tunnel ? [q, p] : [p, q], inward = (Math.atan2(inn.y - out.y, inn.x - out.x) * 180) / Math.PI;
    return [{ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: (p.z + q.z) / 2, heading: inward, inward, half: r.half }];
  }));
}
/** The stretches of road inside a hill, one point out at each end so the lining reaches the portals. */
export function roadTunnelRuns(r: RoadLine): RoadPoint[][] {
  const out: RoadPoint[][] = [];
  for (let i = 0; i < r.pts.length; i++) {
    if (!r.pts[i].tunnel) continue;
    let e = i;
    while (r.pts[e + 1]?.tunnel) e++;
    out.push(r.pts.slice(Math.max(0, i - 1), e + 2));
    i = e;
  }
  return out.filter((q) => q.length > 1);
}
/** Height of the ground as a road leaves it: the road's own height on a road, the hill elsewhere. */
export function groundWithRoads(roads: RoadLine[], t: Terrain | null): (x: number, y: number) => number {
  const pts = new Buckets(roads.flatMap((r) => r.pts.map((p) => ({ x: p.x, y: p.y, z: p.z, half: r.half }))));
  return (x, y) => {
    let d = Infinity, z = 0;
    pts.near(x, y, 160, (p) => { const q = Math.hypot(p.x - x, p.y - y) - p.half; if (q < d) { d = q; z = p.z; } });
    return d < 4 ? z : heightAt(t, x, y);
  };
}
/** Roads and rivers as raised track has to cross them (not the roads inside a hill). */
export function crossedLines(areas: Area[], roads: RoadLine[], t: Terrain | null): GroundLine[] {
  return [...groundLines(areas.filter((a) => a.kind === 'river'), (x, y) => heightAt(t, x, y)), ...roads.flatMap((r) => r.pts.filter((p) => !p.tunnel).map((p) => ({ x: p.x, y: p.y, z: p.z, half: r.half })))];
}

// ---- level crossings ----
/** Where one sign with its half barrier stands: beside the road, on the right of the traffic that comes towards the crossing. */
export interface CrossingPost { x: number; y: number; z: number; /** unit vector away from the crossing, towards that traffic */ ox: number; oy: number; half: number; /** the middle of the crossing it guards */ cx: number; cy: number }
/** How far a sign stays from the middle of any track. */
export const POST_CLEAR = 34;
/**
 * The signs of every place where track crosses a road on the level. Crossings close together on one road (double track) count as
 * one. From the outermost track each sign moves away along the road until it stands clear of all
 * track, so it is beside the road and off the track whatever the angle or the bend.
 */
export function crossingPosts(roads: RoadLine[], pieces: Placed[], fits: (x: number, y: number) => boolean = () => true): CrossingPost[] {
  const out: CrossingPost[] = [], samples = trackSamples(pieces, null, 8), track = new Buckets(samples), js = junctions(roads);
  const free = (x: number, y: number, d: number) => { let ok = true; track.near(x, y, d, (s) => { if (Math.hypot(s.x - x, s.y - y) < d) ok = false; }); return ok; };
  roads.forEach((r, k) => {
    const total = lengthOf(r.pts);
    const xs = r.pts.map((p) => p.x), ys = r.pts.map((p) => p.y), x0 = Math.min(...xs) - 60, x1 = Math.max(...xs) + 60, y0 = Math.min(...ys) - 60, y1 = Math.max(...ys) + 60;
    const spots = samples.flatMap((c) => {
      if (c.x < x0 || c.x > x1 || c.y < y0 || c.y > y1) return [];
      const n = nearestOn(r.pts, c.x, c.y);
      if (n.beyond || n.d > r.half) return [];
      const p = along(r.pts, n.s);
      return p.tunnel || c.z - p.z >= RAISED_OVER ? [] : [n.s];
    }).sort((a, b) => a - b);
    const groups: [number, number][] = [];
    for (const s of spots) { const g = groups[groups.length - 1]; if (g && s - g[1] < 170) g[1] = s; else groups.push([s, s]); }
    const stops = js.flatMap((j) => [j.a, j.b].filter((l) => l.road === k).map((l) => ({ s: l.s, d: roads[(l === j.a ? j.b : j.a).road].half })));
    for (const [s0, s1] of groups) for (const dir of [-1, 1] as const) {
      const from = dir > 0 ? s1 : s0;
      for (let d = 24; d < 260; d += 4) {
        const s = from + dir * d;
        if (s < 0 || s > total || stops.some((q) => (q.s - from) * dir > 0 && Math.abs(s - q.s) < q.d + 3)) break;
        const p = along(r.pts, s), ox = p.dx * dir, oy = p.dy * dir;
        // the right-hand side of traffic coming towards the crossing is the left of the way out
        const x = p.x - oy * (r.half + 8), y = p.y + ox * (r.half + 8);
        if (!free(x, y, POST_CLEAR) || !free(p.x, p.y, POST_CLEAR - 6) || !fits(x, y) || roads.some((o, i) => i !== k && onRoad(o, x, y, 5))) continue;
        const mid = along(r.pts, (s0 + s1) / 2);
        out.push({ x, y, z: p.z, ox, oy, half: r.half, cx: mid.x, cy: mid.y });
        break;
      }
    }
  });
  return out;
}
