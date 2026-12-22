// 3D view of the table, track, viaducts and trains with three.js.
// World in mm: x to the right, y to the back, z up. In three.js y is up,
// so a point (x, y, z) becomes (x, z, -y).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { C_TRACK, lookOf as trackLookOf, RENDER } from './c-track.ts';
import type { Pose } from './geometry.ts';
import { pierSpots } from './elevation.ts';
import { routeSamples, supportsOf, type Sample } from './supports.ts';
import { buildBanks, buildBridges } from './supports3d.ts';
import { AREAS, crossings, type GroundLine, onGroundLine, outlineOf, type Area, type SceneryItem } from './scenery.ts';
import { along, crossedLines, crossingPosts, type CrossingPost, groundWithRoads, lengthOf, onRoad, roadArchWidth, ROAD_TUNNEL, roadTunnelRuns } from './roads.ts';
import { buildScenery } from './scenery3d.ts';
import { lookOf } from './trains.ts';
import { systemOf } from './c-track.ts';
import { buildVehicle, frontOf, setBogies, setLampLevel, setLamps } from './vehicles3d.ts';
import { liveryVersion } from './livery.ts';
import { skyAt, type SkyState } from './sky.ts';
import { weatherOf, withWeather, type Weather, type WeatherKind } from './weather.ts';
import { edgeDistance, heightAt, isFlat, surfaceSmooth, trackSamples, type Surface, type Terrain } from './terrain.ts';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildGround, PORTAL, type Ground } from './land.ts';
import { tunnelRuns } from './terrain.ts';
import { groundCanvas, masonryCanvas, materialCanvas, MATERIAL_MM, noise, rippleCanvas } from './ground.ts';
import type { Placed } from './layout.ts';
import { samplePath } from './render.ts';
import { type Hole, pointInPolygon, type Pt } from './table.ts';

/** Cross-section of C track (estimated): roadbed, sleepers and rails, heights above the base. */
export const PROFILE = {
  beddingBottom: RENDER.beddingWidth, beddingTop: 32, beddingHeight: 6,
  sleeper: { length: 29, width: 2.6, height: 0.9, pitch: 7.4 },
  rail: { width: 1.1, bottom: 6.6, top: 8.7 },
  deck: { width: 46, depth: 9 },
  pier: { width: 40, depth: 12 },
};
export const RAIL_TOP = PROFILE.rail.top;

export interface TrainView {
  id?: number;
  /** For the train in cab view: points along the track from its front, about 0, 60, 140, 260 and 400 mm ahead. */
  path?: { x: number; y: number; z: number }[];
  color: string;
  vehicles: { x: number; y: number; z: number; angle: number; pitch: number; len: number; loc: boolean; model?: string; turn?: number; span?: number }[];
}
export interface Signal3D { x: number; y: number; z: number; red: boolean; /** size: 1 for H0, larger for LEGO trains */ scale?: number; /** direction the trains it guards run in (degrees) */ heading?: number; kind?: string; /** lamp colours top to bottom ('#rrggbb'; dark grey = off) */ lamps?: string[] }
/** Editing marks drawn over the layout: dots (open ends, A and B) a fixed size on screen, and bands along the track (selection, previews). */
export interface Marks3D {
  dots?: { x: number; y: number; z: number; colour: string; fill: string; px: number; label?: string; /** colour of the label (white unless set) */ ink?: string }[];
  bands?: { pts: { x: number; y: number; z: number }[]; colour: string; width: number; opacity: number; closed?: boolean }[];
}
export interface Layout3D { table: Pt[]; holes: Hole[]; pieces: Placed[]; signals?: Signal3D[]; scenery?: SceneryItem[]; areas?: Area[]; terrain?: Terrain | null; surface?: Surface | null; glass?: boolean }

/** Materials that glow at night (lit windows, lamps); their strength follows the time of day. */
const nightMats = new Set<THREE.MeshStandardMaterial>();
const COL = {
  table: 0xd8ccb0, tableEdge: 0x9c8c6c,
  bedding: 0x8f8b82, sleeper: 0x4f4338, rail: 0xb8bcc2, deck: 0xc9c2b2, pier: 0xb3ab9a,
};


/**
 * Sweeps an open cross-section (across, height) along a run of samples and adds the triangles to `out`.
 * Across is positive to the left of the direction of travel.
 */
function sweep(out: number[], pts: Sample[], profile: [number, number][], dz = 0) {
  const at = (q: Sample, [lat, up]: [number, number]) => {
    const x = q.x - lat * Math.sin(q.h), y = q.y + lat * Math.cos(q.h);
    return [x, q.z + up + dz, -y];
  };
  for (let i = 1; i < pts.length; i++)
    for (let k = 1; k < profile.length; k++) {
      const a = at(pts[i - 1], profile[k - 1]), b = at(pts[i - 1], profile[k]);
      const c = at(pts[i], profile[k - 1]), d = at(pts[i], profile[k]);
      out.push(...a, ...c, ...b, ...b, ...c, ...d);
    }
}
/** Caps on the ends of a cross-section, so loose ends are closed. */
function cap(out: number[], q: Sample, profile: [number, number][], flip: boolean, dz = 0) {
  const at = ([lat, up]: [number, number]) => [q.x - lat * Math.sin(q.h), q.z + up + dz, -(q.y + lat * Math.cos(q.h))];
  const base = at([0, profile[0][1]]);
  for (let k = 1; k < profile.length; k++) {
    const a = at(profile[k - 1]), b = at(profile[k]);
    if (flip) out.push(...base, ...b, ...a); else out.push(...base, ...a, ...b);
  }
}

function mesh(positions: number[], color: number, opts: { metal?: boolean } = {}) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ color, roughness: opts.metal ? 0.4 : 0.9, metalness: opts.metal ? 0.3 : 0, side: THREE.DoubleSide });
  const out = new THREE.Mesh(g, m);
  out.castShadow = true; out.receiveShadow = true;
  return out;
}

const disposeAll = (g: THREE.Object3D) => g.traverse((o) => {
  const m = o as THREE.Mesh;
  m.geometry?.dispose();
  const mat = m.material as THREE.Material | THREE.Material[] | undefined;
  for (const x of Array.isArray(mat) ? mat : mat ? [mat] : []) {
    // textures are freed too, except the shared ripple map
    for (const k of ['map', 'bumpMap']) { const tx = (x as unknown as Record<string, THREE.Texture | null>)[k]; if (tx && tx !== water?.map) tx.dispose(); }
    (x.userData.rock as THREE.Texture | undefined)?.dispose();
    x.dispose();
  }
});

function buildTable(table: Pt[], holes: Hole[]): THREE.Object3D {
  const shape = new THREE.Shape(table.map((p) => new THREE.Vector2(p.x, p.y)));
  for (const h of holes) {
    const path = new THREE.Path();
    if (h.kind === 'circle') path.absarc(h.x, h.y, h.r, 0, Math.PI * 2, true);
    else { const x = h.x - h.w / 2, y = h.y - h.h / 2; path.moveTo(x, y); path.lineTo(x, y + h.h); path.lineTo(x + h.w, y + h.h); path.lineTo(x + h.w, y); path.closePath(); }
    shape.holes.push(path);
  }
  const depth = 22;
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 48 });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -depth, 0);
  // the painted ground lies just above the table top: pushed back in depth, the top never shows through it
  // (without this the two flicker in blocks when zooming out)
  const top = new THREE.MeshStandardMaterial({ color: COL.table, roughness: 1, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 8 });
  const side = new THREE.MeshStandardMaterial({ color: COL.tableEdge, roughness: 1 });
  const m = new THREE.Mesh(geo, [top, side]);
  m.receiveShadow = true; m.castShadow = true;
  return m;
}

/** `ground`: roads and rivers, which raised track bridges and piers keep out of. */
function buildTrack(pieces: Placed[], ground: GroundLine[] = []): THREE.Object3D {
  const group = new THREE.Group();
  const P = PROFILE, bh = P.beddingHeight;
  const bed: [number, number][] = [[-P.beddingBottom / 2, 0], [-P.beddingTop / 2, bh], [P.beddingTop / 2, bh], [P.beddingBottom / 2, 0]];
  const half = RENDER.gauge / 2 + P.rail.width / 2;
  const railProf = (o: number): [number, number][] => [[o - P.rail.width / 2, P.rail.bottom], [o - P.rail.width / 2, P.rail.top], [o + P.rail.width / 2, P.rail.top], [o + P.rail.width / 2, P.rail.bottom]];
  const deckProf: [number, number][] = [[-P.deck.width / 2, 0], [-P.deck.width / 2, -P.deck.depth], [P.deck.width / 2, -P.deck.depth], [P.deck.width / 2, 0]];
  const rails: number[] = [], decks: number[] = [];
  // beds and sleepers in the colours of each piece's system (one mesh per colour)
  const beds = new Map<number, number[]>();
  const sleepers: { x: number; y: number; z: number; h: number; lo: number; hi: number; colour: number }[] = [];
  const piers = new Map<string, { x: number; y: number; z: number; h: number }>();
  const SL = P.sleeper, REACH = 22, HALF = SL.length / 2;
  // LEGO: rails 3.6 mm wide standing on sleepers 64 mm long, one every 32 mm
  const LEGO = { half: 37.5 / 2 + 1.8, pitch: 32, tie: { w: 14, h: 3.2, l: 64 } };
  const legoRail = (o: number): [number, number][] => [[o - 1.8, 3.2], [o - 1.8, RAIL_TOP], [o + 1.8, RAIL_TOP], [o + 1.8, 3.2]];
  const legoDeck: [number, number][] = [[-36, 0], [-36, -P.deck.depth], [36, -P.deck.depth], [36, 0]];
  const legoRails: number[] = [], legoTies: { x: number; y: number; z: number; h: number }[] = [];

  for (const p of pieces) {
    if (!C_TRACK[p.article]) continue;
    const routes = routeSamples(p);
    const raised = !!p.z && Object.values(p.z).some((v) => v > 0.5) && !p.bank;
    if (systemOf(p.article) === 'lego') {
      // LEGO track: plastic rails on wide sleepers, straight on the table (or on a deck when raised)
      routes.forEach((pts, k) => {
        sweep(legoRails, pts, legoRail(LEGO.half)); sweep(legoRails, pts, legoRail(-LEGO.half));
        if (raised) { sweep(decks, pts, legoDeck); cap(decks, pts[0], legoDeck, false); cap(decks, pts[pts.length - 1], legoDeck, true); }
        let run = 0;
        for (let i = 1; i < pts.length; i++) {
          run += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
          if (run < LEGO.pitch) continue;
          run = 0;
          const q = pts[i];
          if (routes.slice(0, k).some((o) => o.some((r) => Math.hypot(r.x - q.x, r.y - q.y) < 24))) continue;
          legoTies.push(q);
        }
      });
      continue;
    }
    const look = trackLookOf(p.article), bedBuf = beds.get(look.bed3d) ?? beds.set(look.bed3d, []).get(look.bed3d)!;
    const sleeperColour = look.bed ? COL.sleeper : look.sleeper.colour;
    routes.forEach((pts, k) => {
      sweep(bedBuf, pts, bed);
      cap(bedBuf, pts[0], bed, false); cap(bedBuf, pts[pts.length - 1], bed, true);
      sweep(rails, pts, railProf(half)); sweep(rails, pts, railProf(-half));
      if (raised) {
        sweep(decks, pts, deckProf);
        cap(decks, pts[0], deckProf, false); cap(decks, pts[pts.length - 1], deckProf, true);
      }
      // sleepers; on turnouts they run on from the first route under the others
      const every = Math.max(1, Math.round(SL.pitch / 4));
      for (let i = 1; i < pts.length; i += every) {
        const q = pts[i];
        if (routes.slice(0, k).some((o) => o.some((r) => Math.hypot(r.x - q.x, r.y - q.y) < REACH))) continue;
        let lo = -HALF, hi = HALF;
        for (const o of routes.slice(k + 1)) for (const r of o) {
          const dx = r.x - q.x, dy = r.y - q.y;
          if (Math.abs(dx * Math.cos(q.h) + dy * Math.sin(q.h)) > 2.2) continue;
          const lat = -dx * Math.sin(q.h) + dy * Math.cos(q.h);
          if (Math.abs(lat) <= REACH + 1) { lo = Math.min(lo, lat - HALF); hi = Math.max(hi, lat + HALF); }
        }
        sleepers.push({ ...q, lo, hi, colour: sleeperColour });
      }
    });
  }
  for (const pr of pierSpots(pieces, (x, y) => onGroundLine(ground, x, y, 8)).piers) if (pr.z >= 12) piers.set(`${pr.x},${pr.y}`, { x: pr.x, y: pr.y, z: pr.z, h: (pr.heading * Math.PI) / 180 });
  for (const [colour, buf] of beds) group.add(mesh(buf, colour === 0x8f8b82 ? COL.bedding : colour));
  group.add(mesh(rails, COL.rail, { metal: true }));
  if (legoRails.length) group.add(mesh(legoRails, 0x8a8d88));
  if (legoTies.length) {
    const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(LEGO.tie.w, LEGO.tie.h, LEGO.tie.l), new THREE.MeshStandardMaterial({ color: 0x6c6e68, roughness: 0.55 }), legoTies.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    legoTies.forEach((t, i) => { q.setFromAxisAngle(up, t.h); m.compose(new THREE.Vector3(t.x, t.z + LEGO.tie.h / 2, -t.y), q, new THREE.Vector3(1, 1, 1)); inst.setMatrixAt(i, m); });
    inst.castShadow = true; inst.receiveShadow = true;
    group.add(inst);
  }
  if (decks.length) group.add(mesh(decks, COL.deck));

  for (const colour of new Set(sleepers.map((s) => s.colour))) {
    const these = sleepers.filter((s) => s.colour === colour);
    const geo = new THREE.BoxGeometry(1, SL.height, SL.width);
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: colour, roughness: 1 }), these.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    these.forEach((s, i) => {
      // dwarsrichting in three.js-coördinaten
      const mid = (s.lo + s.hi) / 2, len = s.hi - s.lo;
      const x = s.x - mid * Math.sin(s.h), y = s.y + mid * Math.cos(s.h);
      q.setFromAxisAngle(up, s.h + Math.PI / 2);
      m.compose(new THREE.Vector3(x, s.z + bh + SL.height / 2, -y), q, new THREE.Vector3(len, 1, 1));
      inst.setMatrixAt(i, m);
    });
    inst.castShadow = true; inst.receiveShadow = true;
    group.add(inst);
  }

  if (piers.size) {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ color: COL.pier, roughness: 0.95 });
    for (const p of piers.values()) {
      const height = p.z - P.deck.depth;
      const b = new THREE.Mesh(geo, mat);
      b.scale.set(P.pier.depth, height, P.pier.width);
      b.position.set(p.x, height / 2, -p.y);
      b.rotation.y = p.h;
      b.castShadow = true; b.receiveShadow = true;
      group.add(b);
    }
  }
  // embankments and walls instead of piers, and bridges where raised track crosses other track
  const sup = supportsOf(pieces, ground);
  if (sup.banks.length) group.add(buildBanks(sup.banks, maxAniso, snowy));
  if (sup.bridges.length) group.add(buildBridges(sup.bridges, maxAniso));
  const stops = buildBufferStops(pieces);
  if (stops) group.add(stops);
  return group;
}

/**
 * Buffer stops at the dead end of every buffer piece: the two rails bent up into a frame, a red
 * and white beam across the track, two buffers facing the train and a small lamp on top. Built in
 * H0 sizes (rail top 8.7 mm, buffers about 20 mm apart) and scaled up for LEGO track.
 */
let bufferLamp: THREE.MeshStandardMaterial | null = null;
function buildBufferStops(pieces: Placed[]): THREE.Object3D | null {
  const steel: THREE.BufferGeometry[] = [], red: THREE.BufferGeometry[] = [], white: THREE.BufferGeometry[] = [], dark: THREE.BufferGeometry[] = [], lens: THREE.BufferGeometry[] = [];
  for (const p of pieces) {
    const def = C_TRACK[p.article];
    if (def?.category !== 'buffer') continue;
    const route = routeSamples(p)[0];
    if (!route || route.length < 2) continue;
    const end = route[route.length - 1], lego = systemOf(p.article) === 'lego';
    const k = lego ? 2.3 : 1, top = lego ? RAIL_TOP : PROFILE.rail.top, g = lego ? 37.5 / 2 + 1.8 : RENDER.gauge / 2 + PROFILE.rail.width / 2;
    // local axes: +x towards the dead end, y up, z across; the stop stands just short of the end
    const m = new THREE.Matrix4().makeRotationY(end.h).setPosition(end.x, end.z, -end.y);
    const at = (geo: THREE.BufferGeometry, x: number, y: number, z: number, list: THREE.BufferGeometry[], rz = 0) => {
      if (rz) geo.rotateZ(rz);
      geo.translate(x, y, z).applyMatrix4(m); list.push(geo);
    };
    const beamY = top + 9 * k, back = -4 * k;
    // the rails bent up: a raking strut on each rail behind a short upright
    for (const side of [-1, 1]) {
      const z = side * g;
      at(new THREE.BoxGeometry(1.4 * k, 12 * k, 1.2 * k), back - 1 * k, top + 5 * k, z, steel);
      const len = 16 * k, rise = beamY - top;
      at(new THREE.BoxGeometry(Math.hypot(len, rise), 1.2 * k, 1.2 * k), back - 1 * k - len / 2, top + rise / 2, z, steel, Math.atan2(rise, len));
    }
    // the beam: red with a white middle band, as most buffer stops are painted
    at(new THREE.BoxGeometry(2.4 * k, 5 * k, 30 * k), back, beamY, 0, red);
    at(new THREE.BoxGeometry(2.5 * k, 5.05 * k, 9 * k), back, beamY, 0, white);
    // two buffers facing the train
    for (const side of [-1, 1]) {
      const z = side * 10 * k;
      at(new THREE.CylinderGeometry(1.1 * k, 1.1 * k, 4 * k, 10), back - 3.2 * k, beamY, z, dark, Math.PI / 2);
      at(new THREE.CylinderGeometry(2 * k, 2 * k, 0.8 * k, 14), back - 5.4 * k, beamY, z, steel, Math.PI / 2);
    }
    // a small lamp on a post at the left, with a red lens towards the track
    at(new THREE.BoxGeometry(1 * k, 7 * k, 1 * k), back, beamY + 6 * k, -10 * k, dark);
    at(new THREE.BoxGeometry(3 * k, 3 * k, 3 * k), back, beamY + 10.5 * k, -10 * k, dark);
    at(new THREE.BoxGeometry(0.4 * k, 1.8 * k, 1.8 * k), back - 1.6 * k, beamY + 10.5 * k, -10 * k, lens);
  }
  if (!red.length) return null;
  const group = new THREE.Group();
  const add = (list: THREE.BufferGeometry[], mat: THREE.MeshStandardMaterial) => {
    if (!list.length) return;
    const mm = new THREE.Mesh(mergeGeometries(list)!, mat);
    mm.castShadow = true; mm.receiveShadow = true;
    group.add(mm);
  };
  add(steel, new THREE.MeshStandardMaterial({ color: 0x5d5f61, roughness: 0.6, metalness: 0.5 }));
  add(red, new THREE.MeshStandardMaterial({ color: 0xb8291f, roughness: 0.7 }));
  add(white, new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.7 }));
  add(dark, new THREE.MeshStandardMaterial({ color: 0x26282a, roughness: 0.6 }));
  add(lens, (bufferLamp ??= (() => { const m = new THREE.MeshStandardMaterial({ color: 0xd01a10, emissive: 0xff2a1a, emissiveIntensity: 0.6, roughness: 0.4 }); nightMats.add(m); return m; })()));
  return group;
}

/** Most anisotropic filtering the graphics card offers; set when the view is made. */
let maxAniso = 4;
const texOf = (cv: HTMLCanvasElement, repeat = 0) => {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / repeat, 1 / repeat); }
  return t;
};
let water: { map: THREE.Texture } | null = null;
const rippleTex = () => {
  if (!water) { const t = new THREE.CanvasTexture(rippleCanvas()); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / 150, 1 / 150); water = { map: t }; }
  return water.map;
};

/** A ribbon along a line, draped on the ground: mitred joints, uv in mm. */
function ribbon(pts: { x: number; y: number; z: number }[], half: number, lift: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [];
  const side = pts.map((q, i) => {
    const p = pts[Math.max(0, i - 1)], r = pts[Math.min(pts.length - 1, i + 1)];
    const dx = r.x - p.x, dy = r.y - p.y, d = Math.hypot(dx, dy) || 1;
    return { x: -dy / d, y: dx / d };
  });
  for (let i = 1; i < pts.length; i++) {
    const A = pts[i - 1], B = pts[i], nA = side[i - 1], nB = side[i];
    const v = (q: { x: number; y: number; z: number }, n: Pt, k: number) => { const x = q.x + n.x * half * k, y = q.y + n.y * half * k; pos.push(x, q.z + lift, -y); uv.push(x, y); };
    v(A, nA, 1); v(A, nA, -1); v(B, nB, 1); v(A, nA, -1); v(B, nB, -1); v(B, nB, 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}
type P3 = { x: number; y: number; z: number };
/** The part of a line between two distances along it. */
function subLine(pts: P3[], s0: number, s1: number): P3[] {
  const out: P3[] = [];
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], len = Math.hypot(b.x - a.x, b.y - a.y);
    const at = (s: number) => { const t = len ? (s - run) / len : 0; return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }; };
    if (run + len >= s0 && run <= s1) {
      if (!out.length) out.push(at(Math.max(s0, run)));
      if (run + len <= s1) out.push(b); else { out.push(at(s1)); break; }
    }
    run += len;
  }
  return out;
}
/** A line moved sideways by `d` (positive to the left). */
function offsetLine(pts: P3[], d: number): P3[] {
  return pts.map((q, i) => {
    const p = pts[Math.max(0, i - 1)], r = pts[Math.min(pts.length - 1, i + 1)], dx = r.x - p.x, dy = r.y - p.y, n = Math.hypot(dx, dy) || 1;
    return { x: q.x - (dy / n) * d, y: q.y + (dx / n) * d, z: q.z };
  });
}
/** A flat shape in plan at a given height, uv in mm. */
function flatShape(shape: THREE.Shape, y: number): THREE.BufferGeometry {
  const geo = new THREE.ShapeGeometry(shape, 24);
  geo.rotateX(-Math.PI / 2); geo.translate(0, y, 0);
  return geo;
}

/**
 * Steep faces would stretch the ground picture into streaks, so there the shader shows rock,
 * projected from the side (triplanar) so it keeps its grain on any slope.
 */
function cliffs(mat: THREE.MeshStandardMaterial, rock: THREE.Texture) {
  rock.wrapS = rock.wrapT = THREE.RepeatWrapping;
  mat.userData.rock = rock;
  mat.customProgramCacheKey = () => 'cliffs';
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.rockMap = { value: rock };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNor;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = position;\nvWNor = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D rockMap;\nvarying vec3 vWPos;\nvarying vec3 vWNor;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 n = normalize(vWNor);
          float steep = smoothstep(0.36, 0.52, 1.0 - abs(n.y));
          if (steep > 0.0) {
            vec3 w = pow(abs(n), vec3(3.0)); w /= (w.x + w.y + w.z);
            float s = 1.0 / ${MATERIAL_MM.toFixed(1)};
            vec3 rk = texture2D(rockMap, vWPos.zy * s).rgb * w.x + texture2D(rockMap, vWPos.xz * s).rgb * w.y + texture2D(rockMap, vWPos.xy * s).rgb * w.z;
            diffuseColor.rgb = mix(diffuseColor.rgb, rk, steep);
          }
        }`);
  };
}

/** Material automatically given to unpainted hills: grass, then earth on steep or high ground, rock on cliffs and peaks. */
function hillCode(gr: Ground, t: Terrain | null, x: number, y: number): number {
  const h = gr.at(x, y);
  if (h < 1.2) return heightAt(t, x, y) > 4 ? (noise(x / 50, y / 50, 33) > 0.55 ? 4 : 1) : 0;
  const s = Math.hypot(gr.at(x + 6, y) - gr.at(x - 6, y), gr.at(x, y + 6) - gr.at(x, y - 6)) / 12;
  const n = noise(x / 70, y / 70, 31), m = noise(x / 160, y / 160, 32);
  if (s > 1.75 + n * 0.4 || h > 250 + n * 70) return 7;
  if (s > 1.05 + n * 0.35 || h > 170 + n * 50) return n > 0.62 ? 7 : 4;
  return m > 0.66 ? 2 : 1;
}

/** A half barrier at a level crossing: the boom turns about `pivot`; it comes down when a train is near. */
export interface Barrier { pivot: THREE.Object3D; x: number; y: number; angle: number }
const UP = Math.PI * 0.47;
let stripes: THREE.Texture | null = null;
const stripeTex = () => {
  if (!stripes) {
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 4;
    const c = cv.getContext('2d')!;
    for (let i = 0; i < 4; i++) { c.fillStyle = i % 2 ? '#f4f2ee' : '#d32a22'; c.fillRect(i * 16, 0, 16, 4); }
    stripes = new THREE.CanvasTexture(cv); stripes.colorSpace = THREE.SRGBColorSpace;
    stripes.wrapS = THREE.RepeatWrapping;
  }
  return stripes;
};
/**
 * The signs of the level crossings: at each post (roads.ts works out where they stand, clear of the
 * road and the track) a St Andrew's cross facing the traffic that comes towards the crossing, and a
 * half barrier over its lane. The road itself rises to the rails (land.ts).
 */
function levelCrossings(posts: CrossingPost[], gr: Ground): { group: THREE.Group; barriers: Barrier[] } {
  const g = new THREE.Group(), out: Barrier[] = [];
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.6 });
  const red = new THREE.MeshStandardMaterial({ color: 0xc7261f, roughness: 0.6 });
  const grey = new THREE.MeshStandardMaterial({ color: 0x8b9095, roughness: 0.5, metalness: 0.4 });
  const boomMat = new THREE.MeshStandardMaterial({ map: stripeTex(), roughness: 0.6 });
  for (const p of posts) {
    // seen from above: local +x points over the road, local -z towards the traffic; heights from the road surface
    const corner = new THREE.Group(), foot = Math.min(0, gr.at(p.x, p.y) - p.z);
    corner.position.set(p.x, p.z, -p.y);
    corner.rotation.y = Math.atan2(-p.ox, p.oy);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 34 - foot, 8), grey);
    pole.position.set(-4, (34 + foot) / 2, -4); pole.castShadow = true;
    corner.add(pole);
    for (const a of [Math.PI / 4, -Math.PI / 4]) {
      const back = new THREE.Mesh(new THREE.BoxGeometry(20, 3.4, 0.5), red);
      back.position.set(-4, 30, -4.9); back.rotation.z = a;
      const front = new THREE.Mesh(new THREE.BoxGeometry(18.5, 1.8, 0.4), white);
      front.position.set(-4, 30, -5.3); front.rotation.z = a;
      corner.add(back, front);
    }
    const post = new THREE.Mesh(new THREE.BoxGeometry(4, 13 - foot, 4), grey);
    post.position.set(0, (13 + foot) / 2, 0); post.castShadow = true;
    corner.add(post);
    // the boom reaches from the post to the middle of the road
    const pivot = new THREE.Group(), len = p.half + 7;
    pivot.position.set(0, 10, 0);
    const boom = new THREE.Mesh(new THREE.BoxGeometry(len, 1.6, 1.6), boomMat);
    boom.position.set(len / 2 + 1, 0, 0); boom.castShadow = true;
    pivot.add(boom);
    pivot.rotation.z = UP;
    corner.add(pivot);
    g.add(corner);
    out.push({ pivot, x: p.cx, y: p.cy, angle: NaN });
  }
  return { group: g, barriers: out };
}

/** A rounded corner where two roads meet: the asphalt that fills it, its edge line, and how far from (x, y), where the edges would meet, those edges stop. */
interface RoadCorner { x: number; y: number; z: number; cut: number; fill: THREE.Shape; line: P3[] }
/** The roads leaving a junction, as directions with half widths. */
function armsOf(gr: Ground, j: Ground['junctions'][number]) {
  return [j.a, j.b].flatMap((leg) => ([1, -1] as const).filter((d) => leg.end !== d).map((d) => {
    const r = gr.roads[leg.road], len = lengthOf(r.pts), at = (s: number) => along(r.pts, Math.max(0, Math.min(len, s)));
    const p = at(leg.s + d * 12), q = at(leg.s + d * 60), n = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    return { x: (q.x - p.x) / n, y: (q.y - p.y) / n, half: r.half, road: leg.road, room: d > 0 ? len - leg.s : leg.s };
  }).filter((a) => a.room > 30));
}
function roadCorners(gr: Ground): RoadCorner[] {
  const out: RoadCorner[] = [];
  for (const j of gr.junctions) {
    const arms = armsOf(gr, j).sort((p, q) => Math.atan2(p.y, p.x) - Math.atan2(q.y, q.x)), z = along(gr.roads[j.a.road].pts, j.a.s).z;
    arms.forEach((u, i) => {
      const v = arms[(i + 1) % arms.length];
      const angle = (Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y) + Math.PI * 2) % (Math.PI * 2);
      if (arms.length < 2 || angle < 0.45 || angle > 2.7) return;
      // where the left edge of one road meets the right edge of the next, for lines `inset` inside the edges
      const meet = (inset: number) => {
        const hu = u.half - inset, hv = v.half - inset, sin = Math.sin(angle), a = (hv + hu * Math.cos(angle)) / sin;
        return { x: j.x - u.y * hu + u.x * a, y: j.y + u.x * hu + u.y * a };
      };
      const P = meet(0), r = 18, t = r / Math.tan(angle / 2), bx = u.x + v.x, by = u.y + v.y, bn = Math.hypot(bx, by) || 1;
      const C = { x: P.x + (bx / bn) * (r / Math.sin(angle / 2)), y: P.y + (by / bn) * (r / Math.sin(angle / 2)) };
      const arc = (rad: number) => {
        const a0 = Math.atan2(u.x, -u.y) , a1 = Math.atan2(-v.x, v.y);
        // from the point beside u to the point beside v, on the side of the corner
        const s0 = a0 + Math.PI, s1 = a1 + Math.PI;
        let da = ((s1 - s0 + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        if (da < -Math.PI) da += Math.PI * 2;
        return Array.from({ length: 9 }, (_, k) => ({ x: C.x + Math.cos(s0 + (da * k) / 8) * rad, y: C.y + Math.sin(s0 + (da * k) / 8) * rad }));
      };
      const rim = arc(r), Q = meet(2.2);
      // the fill reaches a little under both roads, so no seam shows
      const inner = { x: P.x - (bx / bn) * 4, y: P.y - (by / bn) * 4 };
      const fill = new THREE.Shape([inner, ...rim].map((p) => new THREE.Vector2(p.x, p.y)));
      out.push({ x: Q.x, y: Q.y, z, cut: (r + 2.2) / Math.tan(angle / 2), fill, line: arc(r + 2.2).map((p) => ({ ...p, z })) });
    });
  }
  return out;
}
/** Broken lines across the lane of a road that ends on another: give way. */
function giveWays(gr: Ground): P3[][] {
  const out: P3[][] = [];
  for (const j of gr.junctions) for (const [leg, other] of [[j.a, j.b], [j.b, j.a]] as const) {
    const r = gr.roads[leg.road];
    if (!leg.end || other.end || r.half < 12) continue;
    const u = along(r.pts, leg.s - leg.end * 30), o = along(gr.roads[other.road].pts, other.s), sin = Math.max(0.45, Math.abs(u.dx * o.dy - u.dy * o.dx));
    const p = along(r.pts, leg.s - leg.end * (gr.roads[other.road].half / sin + 5)), dx = -p.dx * leg.end, dy = -p.dy * leg.end;
    // the lane of the traffic coming towards the junction lies on the left, looking away from it
    for (let q = 2; q + 3 < r.half - 2; q += 5) out.push([q, q + 3].map((k) => ({ x: p.x - dy * k, y: p.y + dx * k, z: p.z })));
  }
  return out;
}

/** Water, roads, bridges, the ground with its materials, the hills and the tunnel portals. */
function buildLand(l: Layout3D, gr: Ground): THREE.Group {
  const g = new THREE.Group();
  const sf = l.surface ?? null;
  // ---- the ground picture: painted surfaces, hills in natural materials, the bare board elsewhere ----
  const xs = l.table.map((p) => p.x), ys = l.table.map((p) => p.y);
  const bx = Math.min(...xs), by = Math.min(...ys), W = Math.max(...xs) - bx, H = Math.max(...ys) - by;
  const ppm = Math.min(1.6, 4096 / Math.max(W, H), Math.sqrt(7e6 / (W * H)));
  const codeWith = (surf: Surface | null) => (x: number, y: number) => surfaceSmooth(surf, x, y) || hillCode(gr, l.terrain ?? null, x, y);
  const pic = groundCanvas({ x0: bx, y0: by, w: W, h: H, ppm, code: codeWith(sf) });
  const tex = texOf(pic);
  g.userData.paint = { pic, tex, bx, by, W, H, ppm, codeWith };
  const groundMat = (extra: THREE.MeshStandardMaterialParameters = {}) => snowy(new THREE.MeshStandardMaterial({ map: tex, bumpMap: tex, bumpScale: 1.2, roughness: 1, ...extra }));
  const mapUv = (geo: THREE.BufferGeometry, flipZ = true) => {
    const p = geo.getAttribute('position'), uv = new Float32Array(p.count * 2);
    for (let k = 0; k < p.count; k++) { const x = p.getX(k), y = flipZ ? -p.getZ(k) : p.getY(k); uv[k * 2] = (x - bx) / W; uv[k * 2 + 1] = (y - by) / H; }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  };
  const top = new THREE.ShapeGeometry(tableShape(l.table, l.holes), 48);
  top.rotateX(-Math.PI / 2);
  mapUv(top);
  const board = new THREE.Mesh(top, groundMat());
  board.position.y = 0.35; board.receiveShadow = true; board.userData.ground = true;
  g.add(board);

  // ---- water: lakes and rivers lie in the beds the ground carved for them ----
  setTableMask(l.table, l.holes);
  const wet = onTable(new THREE.MeshStandardMaterial({ color: 0x3f7a99, roughness: 0.22, metalness: 0.05, normalMap: rippleTex(), normalScale: new THREE.Vector2(0.22, 0.22), transparent: true, opacity: 0.9 }));
  const tar = onTable(snowy(new THREE.MeshStandardMaterial({ map: texOf(materialCanvas(6, 2), MATERIAL_MM), roughness: 0.92 })));
  const paint = onTable(new THREE.MeshStandardMaterial({ color: 0xe9e6dc, roughness: 0.8 }));
  for (const a of l.areas ?? []) {
    const def = AREAS[a.kind], pts = outlineOf(a);
    if (a.kind === 'lake' && pts.length > 2) { const m = new THREE.Mesh(flatShape(new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x, p.y))), 0.8), wet); m.receiveShadow = true; g.add(m); }
    if (a.kind === 'river' && pts.length > 1) {
      const half = (a.width ?? def.width) / 2;
      const m = new THREE.Mesh(ribbon(pts.map((p) => ({ ...p, z: 0 })), half, 0.8), wet); m.receiveShadow = true; g.add(m);
      for (const q of [pts[0], pts[pts.length - 1]]) { const dot = new THREE.Shape(); dot.absarc(q.x, q.y, half, 0, Math.PI * 2, false); g.add(new THREE.Mesh(flatShape(dot, 0.75), wet)); }
    }
  }
  // ---- roads follow the ground: a gravel verge, asphalt, solid edge lines and a dashed centre line ----
  const verge = onTable(snowy(new THREE.MeshStandardMaterial({ map: texOf(materialCanvas(5, 2), MATERIAL_MM), roughness: 1 })));
  const levels = gr.level, roads = gr.roads;
  const villages = (l.areas ?? []).filter((a) => a.kind === 'village' && a.pts.length > 2).map(outlineOf);
  const lamps: THREE.BufferGeometry[] = [], heads: THREE.BufferGeometry[] = [], painted: THREE.BufferGeometry[] = [];
  const near = villages.length && l.pieces.length ? trackSamples(l.pieces, null, 20) : [];
  const corners = roadCorners(gr);
  for (const c of corners) {
    const m = new THREE.Mesh(flatShape(c.fill, c.z + 0.95), tar); m.receiveShadow = true; g.add(m);
    painted.push(ribbon(c.line, 0.45, 1.08));
  }
  for (const w of giveWays(gr)) painted.push(ribbon(w, 0.8, 1.08));
  for (const [k, r] of roads.entries()) {
    const m = new THREE.Mesh(ribbon(r.pts, r.half, 0.9), tar); m.receiveShadow = true; g.add(m);
    const v = new THREE.Mesh(ribbon(r.pts, r.half + 5, 0.82), verge); v.receiveShadow = true; g.add(v);
    // a loose end is rounded off; an end that runs into another road is not
    [r.pts[0], r.pts[r.pts.length - 1]].forEach((q, e) => {
      if (r.joined?.[e]) return;
      const dot = new THREE.Shape(); dot.absarc(q.x, q.y, r.half, 0, Math.PI * 2, false); const c = new THREE.Mesh(flatShape(dot, q.z + 0.85), tar); c.receiveShadow = true; g.add(c);
    });
    // markings stop short of the rails at a level crossing, and leave the middle of a junction free
    const meets = gr.junctions.filter((j) => j.a.road === k || j.b.road === k);
    const others = [...new Set(meets.map((j) => roads[j.a.road === k ? j.b.road : j.a.road]))];
    const clear = (p: Pt, pad = 0) => !levels.some((c) => Math.hypot(p.x - c.x, p.y - c.y) < c.span / 2 + r.half + 6) && !others.some((o) => onRoad(o, p.x, p.y, pad));
    const total = lengthOf(r.pts);
    // a solid line, drawn in stretches between the places where it has to stop
    const solid = (pts: P3[]) => {
      let run: P3[] = [];
      const flush = () => { if (run.length > 1) painted.push(ribbon(run, 0.45, 1.05)); run = []; };
      for (const p of subLine(pts, 0, Infinity).flatMap((q, i, all) => (i ? [1, 2, 3, 4].map((n) => { const o = all[i - 1], t = n / 4; return { x: o.x + (q.x - o.x) * t, y: o.y + (q.y - o.y) * t, z: o.z + (q.z - o.z) * t }; }) : [q])))
        if (clear(p, -1) && !corners.some((c) => Math.hypot(c.x - p.x, c.y - p.y) < c.cut)) run.push(p); else flush();
      flush();
    };
    if (r.half > 12) for (const side of [-1, 1]) solid(offsetLine(r.pts, side * (r.half - 2.2)));
    if (r.half > 14) for (let s = 34; s < total; s += 102) {
      const run = subLine(r.pts, s, Math.min(total, s + 34));
      if (run.length > 1 && run.every((p) => clear(p, 6))) painted.push(ribbon(run, 0.5, 1.05));
    }
    // street lamps where the road runs through a village
    if (villages.length) for (let s = 60; s < total; s += 170) {
      const [p] = subLine(offsetLine(r.pts, r.half + 4), s, s + 1);
      if (!p || !clear(p, 8) || along(r.pts, s).tunnel || !villages.some((vl) => pointInPolygon(p, vl)) || near.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 30)) continue;
      const z = gr.at(p.x, p.y), [a, b] = subLine(r.pts, s, s + 2), ang = Math.atan2(b.y - a.y, b.x - a.x);
      const nx = Math.sin(ang), ny = -Math.cos(ang);
      lamps.push(new THREE.CylinderGeometry(0.55, 0.8, 52, 6).translate(p.x, z + 26, -p.y));
      // the arm reaches out over the road
      lamps.push(new THREE.CylinderGeometry(0.4, 0.4, 9, 5).rotateZ(Math.PI / 2).rotateY(Math.atan2(ny, nx)).translate(p.x + nx * 4.5, z + 51.5, -(p.y + ny * 4.5)));
      heads.push(new THREE.BoxGeometry(5, 1.4, 2.6).rotateY(Math.atan2(ny, nx)).translate(p.x + nx * 8.5, z + 50.8, -(p.y + ny * 8.5)));
    }
  }
  if (painted.length) g.add(new THREE.Mesh(mergeGeometries(painted)!, paint));
  if (lamps.length) {
    const posts = new THREE.Mesh(mergeGeometries(lamps.map((q) => q.toNonIndexed()))!, new THREE.MeshStandardMaterial({ color: 0x3c4246, roughness: 0.6, metalness: 0.4 }));
    posts.castShadow = true;
    g.add(posts, new THREE.Mesh(mergeGeometries(heads.map((q) => q.toNonIndexed()))!, lampMat()));
  }
  const steel = new THREE.MeshStandardMaterial({ color: 0x4a5258, roughness: 0.6, metalness: 0.3 });
  const edge = edgeDistance(l.table, l.holes);
  const signs = levelCrossings(crossingPosts(roads, l.pieces, (x, y) => edge(x, y) > 4), gr), barriers = signs.barriers;
  g.add(signs.group);
  for (const c of crossings(l.areas ?? [], l.pieces, groundWithRoads(roads, l.terrain ?? null))) {
    if (c.kind === 'level') continue;
    const h = (c.heading * Math.PI) / 180;
    for (const side of [-1, 1]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(c.span + 20, 14, 3), steel);
      beam.position.set(c.x - Math.sin(h) * 27 * side, 9, -(c.y + Math.cos(h) * 27 * side));
      beam.rotation.y = h; beam.castShadow = true;
      g.add(beam);
    }
  }
  g.userData.barriers = barriers;
  const t = l.terrain;
  if (!t || isFlat(t)) return g;

  // ---- hills: the shown ground, textured with the same picture so painted ground runs on over them ----
  const { cols, rows, step, x0, y0, h: hs } = gr, dist = edgeDistance(l.table, l.holes);
  // the hill ends exactly at the table edge and the edges of holes, where the fascia closes it off
  const flatAt = (k: number) => k < cols * rows && hs[k] < 0.5;
  const cut = clippedGrid(cols, rows, x0, y0, step, Infinity, Infinity, dist, (a, b, c) => !(flatAt(a) && flatAt(b) && flatAt(c)));
  const nv = cut.pts.length / 2, pos = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = cut.idx;
  for (let k = 0; k < nv; k++) {
    const x = cut.pts[k * 2], y = cut.pts[k * 2 + 1];
    pos.set([x, k < cut.grid ? hs[k] : gr.at(x, y), -y], k * 3);
    uv.set([(x - bx) / W, (y - by) / H], k * 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const hillMat = groundMat({ side: THREE.DoubleSide, transparent: !!l.glass, opacity: l.glass ? 0.35 : 1, depthWrite: !l.glass });
  cliffs(hillMat, texOf(materialCanvas(7, ppm)));
  snowy(hillMat);
  const hill = new THREE.Mesh(geo, hillMat);
  hill.userData.ground = true; g.userData.hill = hill;
  hill.castShadow = !l.glass; hill.receiveShadow = true;
  g.add(hill);
  g.add(fascia(l.table, l.holes, gr.at, !!l.glass));

  // ---- tunnel portals: a solid block of cut stone with an arch per track; the hill was shaped to meet its top ----
  const stoneTex = texOf(masonryCanvas(), 64);
  const stone = new THREE.MeshStandardMaterial({ map: stoneTex, bumpMap: stoneTex, bumpScale: 2, roughness: 0.95 });
  const inner = new THREE.MeshStandardMaterial({ map: stoneTex, color: 0x6a6662, roughness: 1 });
  const dressed = new THREE.MeshStandardMaterial({ map: stoneTex, bumpMap: stoneTex, bumpScale: 1, color: 0xe8e0d2, roughness: 0.9 });
  const dark = new THREE.MeshBasicMaterial({ color: 0x050506, side: THREE.DoubleSide });
  const arch = (lat: number, base: number, { w, h, rise }: { w: number; h: number; rise: number }) => {
    const p = new THREE.Path();
    p.moveTo(lat - w / 2, base); p.lineTo(lat + w / 2, base); p.lineTo(lat + w / 2, base + h - rise);
    p.absellipse(lat, base + h - rise, w / 2, rise, 0, Math.PI, false); p.lineTo(lat - w / 2, base);
    return p;
  };
  // ---- tunnel lining: a dark stone tube along each track inside the hill, the shape of the arch ----
  const lining = new THREE.MeshStandardMaterial({ map: stoneTex, color: 0x6e6a66, roughness: 1, side: THREE.DoubleSide, transparent: !!l.glass, opacity: l.glass ? 0.3 : 1, depthWrite: !l.glass });
  const gravel = new THREE.MeshStandardMaterial({ color: 0x45413c, roughness: 1, side: THREE.DoubleSide, transparent: !!l.glass, opacity: l.glass ? 0.3 : 1, depthWrite: !l.glass, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const tube = (run: { x: number; y: number; z: number; heading: number }[], w: number, h: number, rise: number) => {
    const r = w / 2, profile: [number, number][] = [[-r, -6], [-r, h - rise]];
    for (let i = 1; i < 12; i++) { const a = Math.PI - (i * Math.PI) / 12; profile.push([r * Math.cos(a), h - rise + rise * Math.sin(a)]); }
    profile.push([r, h - rise], [r, -6]);
    const plen = [0];
    for (let i = 1; i < profile.length; i++) plen.push(plen[i - 1] + Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]));
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    let along = 0;
    run.forEach((s, i) => {
      if (i) along += Math.hypot(s.x - run[i - 1].x, s.y - run[i - 1].y);
      const h = (s.heading * Math.PI) / 180, nx = -Math.sin(h), ny = Math.cos(h);
      profile.forEach(([lat, up], j) => {
        pos.push(s.x + nx * lat, s.z + up, -(s.y + ny * lat));
        uv.push(along / 64, plen[j] / 64);
      });
    });
    const P = profile.length;
    for (let i = 0; i < run.length - 1; i++) for (let j = 0; j < P - 1; j++) {
      const a = i * P + j, b = a + 1, c = a + P, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    const wall = new THREE.Mesh(geo, lining);
    wall.receiveShadow = true;
    g.add(wall);
  };
  for (const r of roads) for (const run of roadTunnelRuns(r)) {
    const heads = run.map((q, i) => { const a = run[Math.max(0, i - 1)], b = run[Math.min(run.length - 1, i + 1)]; return { ...q, heading: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI }; });
    tube(heads, roadArchWidth(r.half), ROAD_TUNNEL.archH, Math.min(roadArchWidth(r.half) / 2, 30));
  }
  for (const run of tunnelRuns(l.pieces, l.terrain ?? null, 10)) {
    tube(run, PORTAL.archW, PORTAL.archH, PORTAL.archW / 2);
    // a gravel floor from wall to wall, so the hillside does not show between the sleepers
    const fp: number[] = [], fi: number[] = [];
    run.forEach((s) => {
      const h = (s.heading * Math.PI) / 180, nx = -Math.sin(h), ny = Math.cos(h), r = PORTAL.archW / 2;
      for (const lat of [-r, r]) fp.push(s.x + nx * lat, s.z + 2, -(s.y + ny * lat));
    });
    for (let i = 0; i < run.length - 1; i++) fi.push(2 * i, 2 * i + 2, 2 * i + 1, 2 * i + 1, 2 * i + 2, 2 * i + 3);
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3)); fg.setIndex(fi); fg.computeVertexNormals();
    g.add(new THREE.Mesh(fg, gravel));
  }

  for (const gt of gr.gates) {
    const gate = new THREE.Group();
    const face = new THREE.Shape();
    face.moveTo(gt.lo, -8); face.lineTo(gt.hi, -8); face.lineTo(gt.hi, gt.top); face.lineTo(gt.lo, gt.top); face.lineTo(gt.lo, -8);
    for (const tr of gt.tracks) face.holes.push(arch(tr.lat, tr.z - gt.z, gt.arch));
    // the shape lies across the track (x = lateral, y = up); turned so it extrudes into the tunnel
    const block = new THREE.Mesh(new THREE.ExtrudeGeometry(face, { depth: PORTAL.depth, bevelEnabled: false, curveSegments: 16 }), [stone, inner]);
    block.rotation.y = Math.PI / 2; block.castShadow = true; block.receiveShadow = true;
    gate.add(block);
    // a cornice along the top and a ring of voussoirs round each arch
    const cap = new THREE.Mesh(new THREE.BoxGeometry(10, 6, gt.hi - gt.lo + 10), dressed);
    cap.position.set(1, gt.top + 1, -(gt.lo + gt.hi) / 2); cap.castShadow = true;
    gate.add(cap);
    for (const tr of gt.tracks) {
      const ring = new THREE.Shape(), r0 = gt.arch.w / 2, rise = gt.arch.rise, base = tr.z - gt.z + gt.arch.h - rise;
      ring.absellipse(tr.lat, base, r0 + 6, rise + 6, 0, Math.PI, false); ring.lineTo(tr.lat - r0, base); ring.absellipse(tr.lat, base, r0, rise, Math.PI, 0, true); ring.lineTo(tr.lat + r0 + 6, base);
      const rim = new THREE.Mesh(new THREE.ExtrudeGeometry(ring, { depth: 3, bevelEnabled: false, curveSegments: 16 }), dressed);
      rim.rotation.y = Math.PI / 2; rim.position.x = -3;
      gate.add(rim);
      if (!l.glass) {
        const mouth = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(arch(tr.lat, tr.z - gt.z, gt.arch).getPoints(24))), dark);
        mouth.rotation.y = Math.PI / 2; mouth.position.x = PORTAL.passage;
        gate.add(mouth);
      }
    }
    gate.position.set(gt.x, gt.z, -gt.y); gate.rotation.y = Math.atan2(gt.iy, gt.ix);
    g.add(gate);
  }
  return g;
}

/** The table outline with its holes, as a shape in plan. */
function tableShape(table: Pt[], holes: Hole[]): THREE.Shape {
  const shape = new THREE.Shape(table.map((p) => new THREE.Vector2(p.x, p.y)));
  for (const h of holes) {
    const path = new THREE.Path();
    if (h.kind === 'circle') path.absarc(h.x, h.y, h.r, 0, Math.PI * 2, true);
    else { const x = h.x - h.w / 2, y = h.y - h.h / 2; path.moveTo(x, y); path.lineTo(x, y + h.h); path.lineTo(x + h.w, y + h.h); path.lineTo(x + h.w, y); path.closePath(); }
    shape.holes.push(path);
  }
  return shape;
}
/**
 * A grid of triangles cut off exactly at the table outline (and the edges of holes): triangles
 * fully on the table stay, those fully off go, and those across the edge are clipped there.
 * Returns the points (x, y), the first cols × rows of them the grid itself, and the triangles.
 * `keep` can leave out a triangle of the grid, e.g. where the table is flat.
 */
function clippedGrid(cols: number, rows: number, x0: number, y0: number, step: number, W: number, H: number,
  dist: (x: number, y: number) => number, keep: (a: number, b: number, c: number) => boolean = () => true) {
  const pts: number[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) pts.push(x0 + Math.min(i * step, W), y0 + Math.min(j * step, H));
  const n = cols * rows, on = new Uint8Array(n);
  for (let k = 0; k < n; k++) on[k] = dist(pts[k * 2], pts[k * 2 + 1]) >= 0 ? 1 : 0;
  // where a grid line crosses the edge: found by halving, kept just on the table; shared by both triangles
  const cross = new Map<number, number>();
  const crossing = (a: number, b: number) => {
    if (!on[a]) [a, b] = [b, a];
    const key = Math.min(a, b) * n + Math.max(a, b), got = cross.get(key);
    if (got !== undefined) return got;
    let ix = pts[a * 2], iy = pts[a * 2 + 1], ox = pts[b * 2], oy = pts[b * 2 + 1];
    for (let it = 0; it < 12; it++) {
      const mx = (ix + ox) / 2, my = (iy + oy) / 2;
      if (dist(mx, my) >= 0) { ix = mx; iy = my; } else { ox = mx; oy = my; }
    }
    const id = pts.length / 2;
    pts.push(ix, iy); cross.set(key, id);
    return id;
  };
  const idx: number[] = [];
  const tri = (a: number, b: number, c: number) => {
    if (!keep(a, b, c)) return;
    const vs = [a, b, c], ins = on[a] + on[b] + on[c];
    if (ins === 3) { idx.push(a, b, c); return; }
    if (ins === 0) return;
    const poly: number[] = [];
    for (let k = 0; k < 3; k++) {
      const p = vs[k], q = vs[(k + 1) % 3];
      if (on[p]) poly.push(p);
      if (on[p] !== on[q]) poly.push(crossing(p, q));
    }
    for (let k = 1; k + 1 < poly.length; k++) idx.push(poly[0], poly[k], poly[k + 1]);
  };
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
    const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
    tri(a, b, c); tri(b, d, c);
  }
  return { pts, idx, grid: n };
}
/**
 * The fascia: where the terrain meets the table edge (or the edge of a hole) a board rises from
 * the table top to the ground, its top following the hills, like the front board of a real layout.
 */
function fascia(table: Pt[], holes: Hole[], at: (x: number, y: number) => number, glass: boolean): THREE.Mesh {
  const loops: Pt[][] = [table];
  for (const h of holes) {
    if (h.kind === 'circle') loops.push(Array.from({ length: 64 }, (_, i) => ({ x: h.x + Math.cos((i / 64) * Math.PI * 2) * h.r, y: h.y + Math.sin((i / 64) * Math.PI * 2) * h.r })));
    else loops.push([{ x: h.x - h.w / 2, y: h.y - h.h / 2 }, { x: h.x + h.w / 2, y: h.y - h.h / 2 }, { x: h.x + h.w / 2, y: h.y + h.h / 2 }, { x: h.x - h.w / 2, y: h.y + h.h / 2 }]);
  }
  const pos: number[] = [];
  for (const loop of loops) for (let i = 0; i < loop.length; i++) {
    const a = loop[i], b = loop[(i + 1) % loop.length], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 8));
    for (let k = 0; k < n; k++) {
      const p = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }, q = { x: a.x + ((b.x - a.x) * (k + 1)) / n, y: a.y + ((b.y - a.y) * (k + 1)) / n };
      const hp = at(p.x, p.y), hq = at(q.x, q.y);
      if (hp < 0.6 && hq < 0.6) continue;
      // two triangles from the table top up to the ground
      pos.push(p.x, 0, -p.y, q.x, 0, -q.y, q.x, hq, -q.y, p.x, 0, -p.y, q.x, hq, -q.y, p.x, hp, -p.y);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: COL.tableEdge, roughness: 0.9, side: THREE.DoubleSide, transparent: glass, opacity: glass ? 0.35 : 1, depthWrite: !glass }));
  m.castShadow = !glass; m.receiveShadow = true;
  return m;
}

/** Snow lying on upward-facing surfaces, and the darker look of wet ground; one strength each for the whole scene, set by the weather. */
const snowCover = { value: 0 }, wetness = { value: 0 };
/**
 * Roads, rivers and lakes stop exactly at the table edge (and at the edge of holes): a mask of the
 * table top, drawn once per layout, and every fragment off it is dropped.
 */
const tableMask = { value: null as THREE.Texture | null }, tableRect = { value: new THREE.Vector4(0, 0, 1, 1) };
function setTableMask(table: Pt[], holes: Hole[]) {
  const xs = table.map((p) => p.x), ys = table.map((p) => p.y);
  const bx = Math.min(...xs) - 4, by = Math.min(...ys) - 4, W = Math.max(...xs) - bx + 4, H = Math.max(...ys) - by + 4;
  const k = Math.min(2, 4096 / Math.max(W, H));
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(W * k); cv.height = Math.ceil(H * k);
  const c = cv.getContext('2d')!;
  // canvas rows run down from the far edge (+y), as the texture is flipped
  const X = (x: number) => (x - bx) * k, Y = (y: number) => (by + H - y) * k;
  c.fillStyle = '#fff';
  c.beginPath();
  table.forEach((p, i) => (i ? c.lineTo(X(p.x), Y(p.y)) : c.moveTo(X(p.x), Y(p.y))));
  c.closePath(); c.fill();
  c.globalCompositeOperation = 'destination-out';
  for (const h of holes) {
    c.beginPath();
    if (h.kind === 'circle') c.arc(X(h.x), Y(h.y), h.r * k, 0, Math.PI * 2);
    else c.rect(X(h.x - h.w / 2), Y(h.y + h.h / 2), h.w * k, h.h * k);
    c.fill();
  }
  tableMask.value?.dispose();
  const t = new THREE.CanvasTexture(cv);
  t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
  tableMask.value = t;
  tableRect.value.set(bx, by, W, H);
}
function onTable<T extends THREE.Material>(m: T): T {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => {
    before.call(m, sh, r);
    sh.uniforms.tableMask = tableMask; sh.uniforms.tableRect = tableRect;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vTablePos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTablePos = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tableMask;\nuniform vec4 tableRect;\nvarying vec2 vTablePos;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if (texture2D(tableMask, vec2((vTablePos.x - tableRect.x) / tableRect.z, (-vTablePos.y - tableRect.y) / tableRect.w)).r < 0.5) discard;`);
  };
  m.customProgramCacheKey = () => `${key}|table`;
  return m;
}

function snowy<T extends THREE.Material>(m: T): T {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => {
    before.call(m, sh, r);
    sh.uniforms.snowCover = snowCover; sh.uniforms.wetness = wetness;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float snowCover;\nuniform float wetness;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          float up = dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
          float k = snowCover * smoothstep(0.3, 0.75, up);
          diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.32 * wetness), vec3(0.9, 0.92, 0.96), k);
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= 1.0 - 0.45 * wetness;');
  };
  m.customProgramCacheKey = () => `${key}|snow`;
  return m;
}

/** Glass that glows warm at night: a few shades, so not every window is equally bright. */
const winMats = [0.95, 0.6, 0.0, 0.8].map((k) => { const m = new THREE.MeshStandardMaterial({ color: 0x2a3038, roughness: 0.2, metalness: 0.3, emissive: new THREE.Color(0xffc27a).multiplyScalar(k) }); nightMats.add(m); return m; });
let lampMatCache: THREE.MeshStandardMaterial | null = null;
const lampMat = () => { if (!lampMatCache) { lampMatCache = new THREE.MeshStandardMaterial({ color: 0xe8e4d8, emissive: 0xfff3d6 }); nightMats.add(lampMatCache); } return lampMatCache; };

/** Colour-light signals by kind: main signals on a mast, a distant signal with its yellow disc, a dwarf for shunting. */
const OFF_LAMP = '#3d4449';
function buildSignals(signals: Signal3D[]): THREE.Group {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x22272b, roughness: 0.7 });
  const yellow = new THREE.MeshStandardMaterial({ color: 0xf2b300, roughness: 0.6 });
  const lampsOf: THREE.Mesh[][] = [];
  for (const s of signals) {
    const one = new THREE.Group(), lamps: THREE.Mesh[] = [];
    one.position.set(s.x, s.z, -s.y);
    // the face looks back at the trains coming towards it
    one.rotation.y = (((s.heading ?? 0) + 180) * Math.PI) / 180;
    one.scale.setScalar(s.scale ?? 1);
    const kind = s.kind ?? 'block', n = s.lamps?.length ?? 2;
    const lamp = (x: number, y: number, z: number, r = 2.2) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), new THREE.MeshStandardMaterial({ color: OFF_LAMP }));
      m.position.set(x, y, z); one.add(m); lamps.push(m);
    };
    if (kind === 'shunt') {
      const box = new THREE.Mesh(new THREE.BoxGeometry(8, 12, 14), dark); box.position.set(0, 6, 0); one.add(box);
      lamp(4.2, 8, -3.5, 1.8); lamp(4.2, 8, 3.5, 1.8);
    } else if (kind === 'distant') {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 40, 8), dark); mast.position.set(0, 20, 0); one.add(mast);
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 1.6, 24), yellow); plate.rotation.z = Math.PI / 2; plate.position.set(1, 44, 0); one.add(plate);
      const head = new THREE.Mesh(new THREE.BoxGeometry(5, 9, 15), dark); head.position.set(2.5, 44, 0); one.add(head);
      lamp(5.3, 46, -4.2); lamp(5.3, 42, 4.2);
    } else {
      const h = n * 7 + 6;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 58, 10), dark); mast.position.set(0, 29, 0); one.add(mast);
      const head = new THREE.Mesh(new THREE.BoxGeometry(6, h, 10), dark); head.position.set(1.5, 58 + h / 2, 0); one.add(head);
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.8, h + 6, 16), dark); shield.position.set(-0.6, 58 + h / 2, 0); one.add(shield);
      for (let i = 0; i < n; i++) lamp(4.6, 58 + h - 6 - i * 7, 0);
    }
    one.traverse((o) => { o.castShadow = true; });
    g.add(one); lampsOf.push(lamps);
  }
  g.userData.lamps = lampsOf;
  return g;
}
/** Lights the lamps of the signals built by buildSignals, each with its aspect's colours. */
function lightSignals(g: THREE.Group, signals: Signal3D[]) {
  const lampsOf = (g.userData.lamps ?? []) as THREE.Mesh[][];
  signals.forEach((s, i) => (lampsOf[i] ?? []).forEach((m, j) => {
    const c = s.lamps?.[j] ?? (s.red ? (j === 0 ? '#e0342c' : OFF_LAMP) : (j === 1 ? '#2fb35a' : OFF_LAMP));
    const mat = m.material as THREE.MeshStandardMaterial, on = c !== OFF_LAMP;
    mat.color.set(c); mat.emissive.set(on ? c : '#000000'); mat.emissiveIntensity = on ? 1.4 : 0;
  }));
}

// ---- the sky: a dome with a gradient from the horizon to the zenith, the sun's glow, stars and the moon ----
function buildSky() {
  const group = new THREE.Group();
  const uniforms = {
    zenith: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, ground: { value: new THREE.Color() },
    sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunColour: { value: new THREE.Color() }, sunUp: { value: 1 },
    cover: { value: 0 }, cloudLit: { value: new THREE.Color() }, cloudShade: { value: new THREE.Color() }, time: { value: 0 },
  };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(18000, 48, 24), new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 zenith; uniform vec3 horizon; uniform vec3 ground; uniform vec3 sunDir; uniform vec3 sunColour; uniform float sunUp;
      uniform float cover; uniform vec3 cloudLit; uniform vec3 cloudShade; uniform float time; varying vec3 vDir;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y); }
      float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ v += a * vnoise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return v; }
      void main(){
        float h = vDir.y;
        vec3 col = h > 0.0 ? mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.55)) : mix(horizon, ground, clamp(-h * 6.0, 0.0, 1.0));
        float s = max(dot(normalize(vDir), normalize(sunDir)), 0.0);
        float c = 0.0;
        if (h > 0.0 && cover > 0.0) {
          // clouds on a flat layer high up, drifting slowly with the wind
          vec2 q = vDir.xz / (h + 0.08) * 1.3 + vec2(time * 0.006, time * 0.0025);
          float n = fbm(q);
          float edge = 1.0 - cover;
          c = smoothstep(edge - 0.05, edge + 0.22, n) * smoothstep(0.0, 0.08, h);
          vec3 cc = mix(cloudLit, cloudShade, clamp((n - edge) * 1.6, 0.0, 1.0));
          cc += sunColour * pow(s, 8.0) * 0.25 * sunUp;   // the side facing the sun is lit
          col = mix(col, cc, c);
        }
        col += sunColour * (pow(s, 600.0) * 2.5 + pow(s, 12.0) * 0.35) * sunUp * (1.0 - c);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  dome.renderOrder = -2; dome.frustumCulled = false;
  const n = 1800, pos = new Float32Array(n * 3);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    const y = 0.05 + rnd() * 0.95, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - y * y);
    pos.set([Math.cos(a) * r * 17000, y * 17000, Math.sin(a) * r * 17000], i * 3);
  }
  const starGeo = new THREE.BufferGeometry(); starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const starMat = new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, depthWrite: false, fog: false });
  const stars = new THREE.Points(starGeo, starMat); stars.renderOrder = -1; stars.frustumCulled = false;
  const moonMat = new THREE.SpriteMaterial({ color: 0xf2f0e6, fog: false, depthWrite: false, transparent: true });
  const moon = new THREE.Sprite(moonMat); moon.scale.setScalar(520);
  group.add(dome, stars, moon);
  return {
    group,
    set(sk: SkyState, w: Weather) {
      uniforms.cover.value = w.clouds;
      const day = Math.max(0.06, Math.min(1, (sk.elevation + 6) / 16));
      uniforms.cloudLit.value.set('#f6f5f2').lerp(new THREE.Color(sk.horizon), 0.3).multiplyScalar(day * (1 - 0.35 * w.dark));
      uniforms.cloudShade.value.copy(uniforms.cloudLit.value).multiplyScalar(0.62 - 0.3 * w.dark);
      uniforms.zenith.value.set(sk.zenith); uniforms.horizon.value.set(sk.horizon); uniforms.ground.value.set(sk.ground);
      uniforms.sunDir.value.set(sk.sun.x, sk.sun.z, -sk.sun.y); uniforms.sunColour.value.set(sk.light.colour);
      uniforms.sunUp.value = Math.max(0, Math.min(1, (sk.elevation + 4) / 6));
      starMat.opacity = sk.stars; stars.visible = sk.stars > 0.01;
      const m = sk.light.dir; moon.position.set(m.x * 16000, m.z * 16000, -m.y * 16000);
      moon.visible = sk.elevation < -4 && w.clouds < 0.9; moonMat.opacity = Math.min(1, (-4 - sk.elevation) / 6) * (1 - w.clouds);
    },
    tick(dt: number) { uniforms.time.value += dt; },
  };
}

// ---- rain and snow: a box of drops or flakes that travels with the camera ----
function buildPrecip() {
  const group = new THREE.Group();
  const N_RAIN = 2600, N_SNOW = 2400;
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const drops = Float32Array.from({ length: N_RAIN * 3 }, rnd), flakes = Float32Array.from({ length: N_SNOW * 3 }, rnd);
  const phase = Float32Array.from({ length: N_SNOW }, () => rnd() * Math.PI * 2);
  const rainPos = new Float32Array(N_RAIN * 6), snowPos = new Float32Array(N_SNOW * 3);
  const rainGeo = new THREE.BufferGeometry(); rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const snowGeo = new THREE.BufferGeometry(); snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  const rainMat = new THREE.LineBasicMaterial({ color: 0xb8c4d0, transparent: true, opacity: 0.42, depthWrite: false });
  const dot = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 32; const c = cv.getContext('2d')!, g = c.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.5, 'rgba(255,255,255,.8)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(cv); })();
  const snowMat = new THREE.PointsMaterial({ color: 0xffffff, map: dot, size: 3, transparent: true, opacity: 0.95, depthWrite: false });
  const rain = new THREE.LineSegments(rainGeo, rainMat), snow = new THREE.Points(snowGeo, snowMat);
  rain.frustumCulled = snow.frustumCulled = false;
  group.add(rain, snow);
  let t = 0, w: Weather = weatherOf('clear');
  return {
    group,
    set(next: Weather, night: number) {
      w = next; rain.visible = w.rain > 0; snow.visible = w.snow > 0;
      rainMat.opacity = 0.42 - 0.22 * night; snowMat.color.setScalar(1 - 0.45 * night);
    },
    get active() { return w.rain > 0 || w.snow > 0; },
    /** Moves everything on by `dt` seconds, in a box of `size` mm around `c`. */
    tick(dt: number, c: THREE.Vector3, size: number) {
      t += dt;
      const S = size, Hh = size * 0.9;
      if (w.rain > 0) {
        const fall = 1.1, len = S * 0.016, wind = 0.18;
        for (let i = 0; i < N_RAIN; i++) {
          let y = drops[i * 3 + 1] - dt * fall; if (y < 0) y += 1; drops[i * 3 + 1] = y;
          const x = c.x + (drops[i * 3] - 0.5) * S, z = c.z + (drops[i * 3 + 2] - 0.5) * S, yy = c.y + (y - 0.35) * Hh;
          rainPos.set([x, yy, z, x + wind * len, yy + len, z], i * 6);
        }
        rainGeo.attributes.position.needsUpdate = true;
      }
      if (w.snow > 0) {
        snowMat.size = S * 0.0045;
        for (let i = 0; i < N_SNOW; i++) {
          let y = flakes[i * 3 + 1] - dt * 0.09; if (y < 0) y += 1; flakes[i * 3 + 1] = y;
          const sway = Math.sin(t * 1.3 + phase[i]) * 0.012;
          snowPos.set([c.x + (flakes[i * 3] - 0.5 + sway) * S, c.y + (y - 0.35) * Hh, c.z + (flakes[i * 3 + 2] - 0.5 + sway * 0.6) * S], i * 3);
        }
        snowGeo.attributes.position.needsUpdate = true;
      }
    },
  };
}

export interface View3D {
  /** Looks at a point in plan (mm) from a given direction; used for checking views. */
  aim(x: number, y: number, z: number, fromX: number, fromY: number, fromZ: number): void;
  setLayout(l: Layout3D): void;
  setTrains(t: TrainView[]): void;
  /** Rides along in the cab of the train with this id (null: back to the free camera). */
  follow(id: number | null): void;
  resetView(): void;
  resize(): void;
  /** Time of day, 0–24 hours: sky, sun or moon, lamps. */
  setTime(hour: number): void;
  /** Weather: clouds, rain, snow or fog. */
  setWeather(kind: WeatherKind): void;
  /**
   * Terrain brush: a ring follows the mouse over the ground, and dragging with the left button
   * sends strokes (plan mm) to `on`. Right-drag then turns the view, middle-drag moves it.
   * Null switches the brush off.
   */
  setBrush(b: { radius: number; colour: string } | null, on?: (phase: 'start' | 'move' | 'end', x: number, y: number) => void): void;
  /** Called with the point on the plan where the user clicks (not drags) in the view; null to stop. */
  setPicker(on: ((x: number, y: number) => void) | null): void;
  /** Editing marks over the layout (replaces the earlier ones). */
  setMarks(m: Marks3D): void;
  /**
   * Editing with the left button. `down`: return true to take the drag (the camera then stays put);
   * `move` and `up` follow for a drag that was taken; `click` comes for a press that was not taken and did not move.
   */
  setEditor(on: ((phase: 'down' | 'move' | 'up' | 'click', e: PointerEvent) => boolean | void) | null): void;
  /** The point of the layout (plan mm, z = height) under a point on the screen (client pixels), or null. */
  planAt(cx: number, cy: number): { x: number; y: number; z: number } | null;
  /** The point at height z under a point on the screen, or null. */
  planAtHeight(cx: number, cy: number, z: number): { x: number; y: number } | null;
  /** Where a point of the layout shows on the screen (client pixels). */
  screenOf(x: number, y: number, z: number): { x: number; y: number };
  /** The point on the plan (mm) under a point on the screen (client pixels), on the ground or the hills; null off the table. */
  groundAt(clientX: number, clientY: number): Pt | null;
  /** Lights up a round spot on the ground, e.g. where a dragged object will land; null hides it. */
  showSpot(spot: { x: number; y: number; radius: number; colour: string } | null): void;
  /** Moves the camera over the table: `right` and `forward` as a share of the viewing distance. */
  move(right: number, forward: number): void;
  /** Ends a brush stroke halfway and forgets its preview: the ground is rebuilt with the next layout. */
  dropStroke(): void;
  /** Shows a stroke at once, before the full rebuild that follows at the end of the stroke. */
  previewStroke(kind: 'sculpt' | 'paint', t: Terrain | null, sf: Surface | null, x: number, y: number, r: number): void;
}

/** Creates the 3D view in `canvas`; returns null if WebGL is not available. */
export function createView(canvas: HTMLCanvasElement): View3D | null {
  let renderer: THREE.WebGLRenderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true }); }
  catch { return null; }
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  maxAniso = renderer.capabilities.getMaxAnisotropy();

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 5, 40000);
  const controls = new OrbitControls(camera, canvas);
  controls.maxPolarAngle = Math.PI / 2 - 0.02;
  controls.minDistance = 60;
  controls.maxDistance = 15000;
  controls.screenSpacePanning = true;

  const hemi = new THREE.HemisphereLight(0xffffff, 0xb8ad96, 1.6);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target);
  const sky = buildSky();
  scene.add(sky.group);
  scene.fog = new THREE.Fog(0xcfdcea, 6000, 30000);
  // headlights cast light at night: a few spotlights, given to the leading vehicles
  const beams = Array.from({ length: 3 }, () => { const l = new THREE.SpotLight(0xfff0cc, 0, 900, 0.55, 0.65, 1.2); scene.add(l, l.target); return l; });
  const precip = buildPrecip();
  scene.add(precip.group);
  let clear: SkyState = skyAt(14), sk: SkyState = clear, weather: Weather = weatherOf('clear'), lastTrains: TrainView[] = [];
  function applySky() {
    sk = withWeather(clear, weather);
    sky.set(sk, weather);
    precip.set(weather, sk.lamps);
    snowCover.value = weather.cover; wetness.value = weather.rain;
    renderer.setAnimationLoop(precip.active ? tick : null);
    hemi.color.set(sk.ambient.sky); hemi.groundColor.set(sk.ambient.ground); hemi.intensity = sk.ambient.intensity;
    sun.color.set(sk.light.colour); sun.intensity = sk.light.intensity;
    (scene.fog as THREE.Fog).color.set(sk.horizon);
    setLampLevel(sk.lamps);
    nightMats.forEach((m) => { m.emissiveIntensity = sk.lamps * 1.4; });
    frame();
  }


  let world = new THREE.Group();
  scene.add(world);
  const trainGroup = new THREE.Group();
  scene.add(trainGroup);
  let box = new THREE.Box3(new THREE.Vector3(0, 0, -1200), new THREE.Vector3(2400, 50, 0));
  let key = '', placedOnce = false;

  // the near plane moves out as the camera backs away, so depth stays precise enough to keep the
  // ground, roads and track from flickering through each other when zoomed out
  const draw = () => {
    if (!cab) {
      const near = Math.max(5, Math.min(120, camera.position.distanceTo(controls.target) * 0.02));
      if (Math.abs(near - camera.near) > 0.5) { camera.near = near; camera.updateProjectionMatrix(); }
    }
    renderer.render(scene, camera);
  };
  controls.addEventListener('change', draw);
  // while it rains or snows the view is drawn continuously; otherwise only when something changes
  let lastTick = 0;
  const precipAt = new THREE.Vector3();
  function tick(now: number) {
    const dt = Math.min(0.1, lastTick ? (now - lastTick) / 1000 : 0.016); lastTick = now;
    if (!canvas.clientWidth) return;
    const target = cab ? look : controls.target, dist = camera.position.distanceTo(target);
    precipAt.copy(camera.position).lerp(target, cab ? 0.15 : 0.45);
    precip.tick(dt, precipAt, Math.max(220, Math.min(3200, dist * (cab ? 1.2 : 1.1))));
    sky.tick(dt);
    draw();
  }

  function frame() {
    const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const span = Math.max(size.x, size.z, 600), d = sk?.light.dir ?? { x: -0.35, y: -0.55, z: 0.9 };
    sun.position.set(c.x + d.x * span * 1.2, c.y + Math.max(0.15, d.z) * span * 1.2, c.z - d.y * span * 1.2);
    sun.target.position.copy(c);
    sky?.group.position.copy(c);
    if (scene.fog) {
      const f = weather?.fog ?? 0, fog = scene.fog as THREE.Fog;
      fog.near = span * (3 - 2.85 * f); fog.far = span * (14 - 11.8 * f);
    }
    const s = sun.shadow.camera;
    s.left = -span * 0.8; s.right = span * 0.8; s.top = span * 0.8; s.bottom = -span * 0.8;
    s.near = 10; s.far = span * 3;
    s.updateProjectionMatrix();
  }

  // land, scenery and signals are rebuilt separately: a signal changing colour must not redraw the ground
  let land = new THREE.Group(), deco = new THREE.Group(), sigs = new THREE.Group(), landKey = '', decoKey = '', sigKey = '';
  let ground: Ground | null = null, barriers: Barrier[] = [], lastLayout: Layout3D | null = null;
  /** Cab view: which train, where it was last frame, and which end leads (1: first vehicle, -1: last). */
  let cab: { id: number } | null = null;
  const look = new THREE.Vector3();
  function rideCab(trains: TrainView[]) {
    const t = trains.find((x) => x.id === cab!.id), p = t?.path;
    if (!cab || !p || p.length < 4) return;
    // eye just behind the front of the leading vehicle, about 3.2 m above the rails in H0;
    // the view follows the track ahead, so curves and gradients are looked into, not past
    const [f, n1] = p, d = Math.hypot(n1.x - f.x, n1.y - f.y) || 1, ux = (n1.x - f.x) / d, uy = (n1.y - f.y) / d;
    const ex = f.x - ux * 12, ey = f.y - uy * 12, ez = f.z + RAIL_TOP + 37;
    const far = p[3];
    camera.position.set(ex, ez, -ey);
    look.set(far.x, far.z + RAIL_TOP + 26, -far.y);
    camera.lookAt(look);
  }

  // ---- terrain brush: ring, strokes, and a quick preview while dragging ----
  let brush: { radius: number; colour: string } | null = null, onBrush: ((phase: 'start' | 'move' | 'end', x: number, y: number) => void) | null = null;
  let brushDown = false, lastTerrain: Terrain | null = null, live: THREE.Mesh | null = null;
  const ringN = 72, ringPos = new Float32Array(ringN * 3), ringGeo = new THREE.BufferGeometry();
  ringGeo.setAttribute('position', new THREE.BufferAttribute(ringPos, 3));
  const ringMat = new THREE.LineBasicMaterial({ color: 0xc2553a, depthTest: false, transparent: true, opacity: 0.95 });
  const ring = new THREE.LineLoop(ringGeo, ringMat); ring.visible = false; ring.renderOrder = 10; ring.frustumCulled = false;
  scene.add(ring);
  // the brush lights up the ground under it: a soft glow inside, a bright rim, and a halo just outside
  const ZONES = [0, 0.3, 0.55, 0.75, 0.88, 0.965, 1, 1.035, 1.09], nz = ZONES.length;
  const glowPos = new Float32Array(ringN * nz * 3), glowZone = new Float32Array(ringN * nz), glowIdx: number[] = [];
  for (let a = 0; a < ringN; a++) for (let z = 0; z < nz; z++) glowZone[a * nz + z] = ZONES[z];
  for (let a = 0; a < ringN; a++) for (let z = 0; z < nz - 1; z++) {
    const p = a * nz + z, q = ((a + 1) % ringN) * nz + z;
    glowIdx.push(p, q, p + 1, q, q + 1, p + 1);
  }
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.BufferAttribute(glowPos, 3));
  glowGeo.setAttribute('zone', new THREE.BufferAttribute(glowZone, 1));
  glowGeo.setIndex(glowIdx);
  const glowMat = new THREE.ShaderMaterial({
    uniforms: { col: { value: new THREE.Color(0xc2553a) }, strength: { value: 0.75 } },
    vertexShader: 'attribute float zone; varying float vZ; void main(){ vZ = zone; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 col; uniform float strength; varying float vZ;
      void main(){
        float a = vZ < 0.965 ? mix(0.16, 0.4, smoothstep(0.25, 0.965, vZ)) : vZ <= 1.0 ? 0.95 : 0.55 * (1.0 - smoothstep(1.0, 1.09, vZ));
        vec3 c = vZ < 0.965 || vZ > 1.0 ? mix(col, vec3(1.0, 0.97, 0.85), 0.45) : col;
        gl_FragColor = vec4(c, a * (vZ <= 1.0 && vZ >= 0.965 ? 1.0 : strength));
      }`,
    transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
  });
  const glow = new THREE.Mesh(glowGeo, glowMat); glow.visible = false; glow.renderOrder = 9; glow.frustumCulled = false;
  scene.add(glow);
  /** Drapes the glow over the ground round (x, y); the rim is about 3 mm wide whatever the brush size. */
  const placeGlow = (x: number, y: number, radius: number) => {
    const w = Math.max(2.5, radius * 0.025) / radius;
    const fr = ZONES.map((z) => (z < 0.9 ? z : z === 0.965 ? 1 - w : z === 1 ? 1 : z === 1.035 ? 1 + w : 1 + w * 3.5));
    for (let a = 0; a < ringN; a++) {
      const ang = (a / ringN) * Math.PI * 2, c = Math.cos(ang), sn = Math.sin(ang);
      for (let z = 0; z < nz; z++) {
        const px = x + c * radius * fr[z], py = y + sn * radius * fr[z];
        glowPos.set([px, (lastTerrain ? heightAt(lastTerrain, px, py) : 0) + 2.5, -py], (a * nz + z) * 3);
      }
    }
    glowGeo.attributes.position.needsUpdate = true; glowGeo.computeBoundingSphere();
    glow.visible = true;
  };
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const groundHit = (e: { clientX: number; clientY: number }) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const targets: THREE.Object3D[] = [];
    land.traverse((o) => { if (o.userData.ground && o.visible) targets.push(o); });
    if (live) targets.push(live);
    const hit = ray.intersectObjects(targets, false)[0];
    return hit ? { x: hit.point.x, y: -hit.point.z } : null;
  };
  const showRing = (x: number, y: number) => {
    if (!brush) return;
    for (let i = 0; i < ringN; i++) {
      const a = (i / ringN) * Math.PI * 2, px = x + Math.cos(a) * brush.radius, py = y + Math.sin(a) * brush.radius;
      ringPos.set([px, (lastTerrain ? heightAt(lastTerrain, px, py) : 0) + 2, -py], i * 3);
    }
    ringGeo.attributes.position.needsUpdate = true; ringGeo.computeBoundingSphere();
    ring.visible = true;
    glowMat.uniforms.strength.value = brushDown ? 1 : 0.75;
    placeGlow(x, y, brush.radius);
    draw();
  };
  const hideRing = () => { if (ring.visible || glow.visible) { ring.visible = false; glow.visible = false; draw(); } };
  canvas.addEventListener('pointermove', (e) => {
    if (!brush || cab) return;
    const p = groundHit(e);
    if (!p) return hideRing();
    showRing(p.x, p.y);
    if (brushDown) onBrush?.('move', p.x, p.y);
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (!brush || cab || e.button !== 0) return;
    const p = groundHit(e);
    if (!p) return;
    e.preventDefault(); // no text selection while brushing
    brushDown = true; canvas.setPointerCapture(e.pointerId);
    onBrush?.('start', p.x, p.y);
  });
  // a click (not a drag of the view) on the layout: where on the plan it fell
  let onPick: ((x: number, y: number) => void) | null = null, press: { x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => { if (!brush && !cab && e.button === 0) press = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', (e) => {
    const p0 = press; press = null;
    if (!p0 || !onPick || Math.hypot(e.clientX - p0.x, e.clientY - p0.y) > 5) return;
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects([land, world, sigs, trainGroup], true)[0];
    if (hit) onPick(hit.point.x, -hit.point.z);
  });
  // ---- track editing: the app decides what a press does; a press it takes does not move the camera ----
  let onEdit: ((phase: 'down' | 'move' | 'up' | 'click', e: PointerEvent) => boolean | void) | null = null, editing = false, editPress: { x: number; y: number } | null = null;
  // listened to on the window while capturing, so it comes before the camera controls on the canvas
  window.addEventListener('pointerdown', (e) => {
    if (e.target !== canvas || !onEdit || brush || cab || e.button !== 0) return;
    editPress = { x: e.clientX, y: e.clientY };
    if (onEdit('down', e)) { editing = true; editPress = null; e.stopImmediatePropagation(); e.preventDefault(); canvas.setPointerCapture(e.pointerId); }
  }, true);
  canvas.addEventListener('pointermove', (e) => { if (editing) onEdit?.('move', e); });
  canvas.addEventListener('pointerup', (e) => {
    if (editing) { editing = false; onEdit?.('up', e); return; }
    const p0 = editPress; editPress = null;
    if (p0 && Math.hypot(e.clientX - p0.x, e.clientY - p0.y) <= 5) onEdit?.('click', e);
  });
  canvas.addEventListener('pointercancel', (e) => { if (editing) { editing = false; onEdit?.('up', e); } editPress = null; });
  const rayAt = (cx: number, cy: number) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray;
  };
  // ---- editing marks: dots that keep their size on screen, and bands laid along the track ----
  const marks = new THREE.Group();
  marks.renderOrder = 10;
  scene.add(marks);
  const dotTex = new Map<string, THREE.Texture>();
  const dotTexture = (colour: string, fill: string, label = '', ink = '#fff') => {
    const k = `${colour}|${fill}|${label}|${ink}`;
    let t = dotTex.get(k);
    if (!t) {
      const cv = document.createElement('canvas'); cv.width = cv.height = 64;
      const c = cv.getContext('2d')!;
      c.beginPath(); c.arc(32, 32, 27, 0, Math.PI * 2); c.fillStyle = fill; c.fill();
      c.lineWidth = 8; c.strokeStyle = colour; c.stroke();
      if (label) { c.fillStyle = ink; c.font = `bold ${[34, 34, 27, 20][Math.min(3, label.length)]}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(label, 32, 34); }
      t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
      dotTex.set(k, t);
    }
    return t;
  };
  const sizeDots = () => {
    const h = canvas.clientHeight || 1, k = (2 * Math.tan((camera.fov * Math.PI) / 360)) / h;
    for (const o of marks.children) if (o instanceof THREE.Sprite) { const px = o.userData.px as number; o.scale.set(px * k, px * k, 1); }
  };
  const bandGeometry = (pts: { x: number; y: number; z: number }[], width: number, closed: boolean) => {
    const n = pts.length, pos: number[] = [], idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, nx = (-dy / d) * width / 2, ny = (dx / d) * width / 2, q = pts[i], up = q.z + RAIL_TOP + 1.5;
      pos.push(q.x + nx, up, -(q.y + ny), q.x - nx, up, -(q.y - ny));
    }
    for (let i = 0; i < (closed ? n : n - 1); i++) { const a = 2 * i, b = 2 * ((i + 1) % n); idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    return g;
  };
  const endStroke = () => { if (!brushDown) return; brushDown = false; onBrush?.('end', 0, 0); };
  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);
  canvas.addEventListener('pointerleave', () => { if (!brushDown) hideRing(); });
  /** The quick hill shown while sculpting: the raw terrain on a fine grid, wearing the ground picture. */
  function liveHill(t: Terrain) {
    const P = land.userData.paint as { tex: THREE.Texture; bx: number; by: number; W: number; H: number } | undefined;
    if (!P || !lastLayout) return null;
    if (!live) {
      const step = Math.max(8, Math.sqrt((P.W * P.H) / 60000)), cols = Math.ceil(P.W / step) + 1, rows = Math.ceil(P.H / step) + 1;
      // only what is on the table: off it (an L or U table's missing corner, a hole) nothing is drawn
      const edge = edgeDistance(lastLayout.table, lastLayout.holes);
      const cut = clippedGrid(cols, rows, P.bx, P.by, step, P.W, P.H, edge);
      const nv = cut.pts.length / 2, pos = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = cut.idx;
      for (let k = 0; k < nv; k++) {
        const x = cut.pts[k * 2], y = cut.pts[k * 2 + 1];
        pos.set([x, 0, -y], k * 3); uv.set([(x - P.bx) / P.W, (y - P.by) / P.H], k * 2);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(idx);
      live = new THREE.Mesh(geo, snowy(new THREE.MeshStandardMaterial({ map: P.tex, roughness: 1, side: THREE.DoubleSide })));
      live.receiveShadow = true; live.userData.edge = edge;
      live.userData.dirty = true;
      scene.add(live);
      const hill = land.userData.hill as THREE.Mesh | undefined;
      if (hill) hill.visible = false;
    }
    return live;
  }
  function liveHeights(m: THREE.Mesh, t: Terrain, x?: number, y?: number, r?: number) {
    const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute, edge = m.userData.edge as (x: number, y: number) => number;
    for (let k = 0; k < pos.count; k++) {
      const px = pos.getX(k), py = -pos.getZ(k);
      if (!m.userData.dirty && x !== undefined && (Math.abs(px - x) > r! * 1.3 || Math.abs(py - y!) > r! * 1.3)) continue;
      const h = edge(px, py) < 0 ? 0 : heightAt(t, px, py);
      pos.setY(k, h < 0.5 ? -1 : h);
    }
    m.userData.dirty = false;
    pos.needsUpdate = true; m.geometry.computeVertexNormals(); m.geometry.computeBoundingSphere();
  }

  scene.add(land, deco, sigs);
  applySky();
  const view: View3D = {
    setLayout(l) {
      lastLayout = l; lastTerrain = l.terrain ?? null;
      // (how densely a forest is filled changes its trees, not the land)
      const lk = JSON.stringify([(l.areas ?? []).map((a) => ({ ...a, density: undefined })), l.terrain ?? null, l.surface ?? null, !!l.glass, l.pieces, l.table, l.holes]);
      if (lk !== landKey || !ground) {
        landKey = lk;
        ground = buildGround({ terrain: l.terrain ?? null, pieces: l.pieces, areas: l.areas ?? [], table: l.table, holes: l.holes });
        scene.remove(land); disposeAll(land);
        land = buildLand(l, ground);
        barriers = land.userData.barriers ?? [];
        scene.add(land);
        if (live) { scene.remove(live); live.geometry.dispose(); (live.material as THREE.Material).dispose(); live = null; }
        decoKey = '';
      }
      const dk = JSON.stringify(l.scenery ?? []);
      if (dk !== decoKey) {
        decoKey = dk;
        scene.remove(deco); disposeAll(deco);
        deco = buildScenery(l.scenery ?? [], ground.at, { snowy, glass: winMats, lamp: lampMat(), tex: texOf });
        scene.add(deco);
      }
      const sk = JSON.stringify((l.signals ?? []).map((q) => [q.x, q.y, q.z, q.heading, q.kind, q.lamps?.length, q.scale]));
      if (sk !== sigKey) {
        sigKey = sk;
        scene.remove(sigs); disposeAll(sigs);
        sigs = buildSignals(l.signals ?? []);
        scene.add(sigs);
      }
      lightSignals(sigs, l.signals ?? []);
      // raised track is carried over roads and rivers, so it follows those too
      const k = JSON.stringify([l.table, l.holes, l.pieces, l.pieces.some((p) => p.z) ? [(l.areas ?? []).filter((a) => AREAS[a.kind].line), l.terrain ?? null] : 0]);
      if (k === key) return draw();
      key = k;
      scene.remove(world); disposeAll(world);
      world = new THREE.Group();
      world.add(buildTable(l.table, l.holes), buildTrack(l.pieces, crossedLines(l.areas ?? [], ground.roads, l.terrain ?? null)));
      scene.add(world);
      box = new THREE.Box3().setFromObject(world);
      frame();
      if (!placedOnce) { placedOnce = true; view.resetView(); } else draw();
    },
    setTrains(trains) {
      lastTrains = trains;
      // reuse vehicles: only build what is missing
      const all = trains.flatMap((t) => t.vehicles.map((v, i) => ({ ...v, color: t.color, first: i === 0, last: i === t.vehicles.length - 1 })));
      while (trainGroup.children.length < all.length) trainGroup.add(new THREE.Group());
      const lv = liveryVersion();
      let beam = 0;
      trainGroup.children.forEach((g, i) => {
        const v = all[i];
        g.visible = !!v;
        if (!v) return;
        // a vehicle is rebuilt only when its model, length or livery changes
        const key = `${v.model}|${v.len}|${v.loc}|${lv}`;
        if (g.userData.key !== key) {
          for (const c of [...g.children]) { g.remove(c); disposeAll(c); }
          g.add(buildVehicle(v.len, lookOf(v.model, v.loc)));
          g.userData.key = key;
        }
        g.position.set(v.x, v.z + RAIL_TOP, -v.y);
        g.rotation.set(0, (v.angle * Math.PI) / 180, (v.pitch * Math.PI) / 180, 'YXZ');
        const body = g.children[0];
        setBogies(body, v.turn ?? 0, v.span ?? v.len * 0.7);
        setLamps(body, { front: v.first ? 'head' : 'off', rear: v.last ? 'tail' : 'off' });
        // at dusk and at night the leading vehicle lights the track ahead
        if (v.first && beam < beams.length) {
          const l = beams[beam++], f = frontOf(body);
          g.updateMatrixWorld();
          l.position.copy(g.localToWorld(new THREE.Vector3(f.x + 2, f.y + 4, 0)));
          l.target.position.copy(g.localToWorld(new THREE.Vector3(f.x + 300, -RAIL_TOP, 0)));
          l.intensity = sk.lamps * 4500;
        }
      });
      for (; beam < beams.length; beam++) beams[beam].intensity = 0;
      if (cab) {
        rideCab(trains);
        // the leading vehicle of that train is hidden: the camera sits inside it
        let k = 0;
        for (const t of trains) { if (t.id === cab.id && t.path) trainGroup.children[k].visible = false; k += t.vehicles.length; }
      }
      // barriers come down while a train is within about a train length of the crossing
      for (const b of barriers) {
        const near = all.some((v) => Math.hypot(v.x - b.x, v.y - b.y) < 420);
        const to = near ? 0 : UP;
        b.angle = Number.isNaN(b.angle) ? to : b.angle + Math.max(-0.06, Math.min(0.06, to - b.angle));
        b.pivot.rotation.z = b.angle;
      }
      draw();
    },
    setPicker(on) { onPick = on; },
    groundAt(clientX, clientY) { return groundHit({ clientX, clientY }); },
    showSpot(spot) {
      if (brush) return;
      if (!spot) { if (glow.visible) { glow.visible = false; draw(); } return; }
      glowMat.uniforms.col.value.set(spot.colour); glowMat.uniforms.strength.value = 0.9;
      placeGlow(spot.x, spot.y, spot.radius);
      draw();
    },
    move(right, forward) {
      if (cab) return;
      const dist = camera.position.distanceTo(controls.target);
      const f = new THREE.Vector3().subVectors(controls.target, camera.position).setY(0);
      if (f.lengthSq() < 1e-6) camera.getWorldDirection(f).setY(0);
      f.normalize();
      const r = new THREE.Vector3(-f.z, 0, f.x);
      const d = r.multiplyScalar(right * dist).add(f.multiplyScalar(forward * dist));
      camera.position.add(d); controls.target.add(d);
      controls.update();
      draw();
    },
    follow(id) {
      if (id == null) {
        cab = null; controls.enabled = true; camera.fov = 40; camera.near = 5; camera.updateProjectionMatrix();
        view.resetView();
        return;
      }
      cab = { id };
      controls.enabled = false; camera.fov = 62; camera.near = 1; camera.updateProjectionMatrix();
    },
    aim(x, y, z, fx, fy, fz) {
      controls.target.set(x, z, -y);
      camera.position.set(fx, fz, -fy);
      controls.update();
      draw();
    },
    resetView() {
      const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
      // distance at which the whole table fits in view, from the front at 38°
      const fovV = (camera.fov * Math.PI) / 360, fovH = Math.atan(Math.tan(fovV) * camera.aspect);
      const dist = Math.max(400, 1.1 * Math.max(size.x / 2 / Math.tan(fovH), size.z / Math.tan(fovV)));
      const tilt = (38 * Math.PI) / 180;
      controls.target.copy(c);
      camera.position.set(c.x, c.y + dist * Math.sin(tilt), c.z + dist * Math.cos(tilt));
      controls.update();
      draw();
    },
    setTime(hour) {
      clear = skyAt(hour);
      applySky();
      view.setTrains(lastTrains);
    },
    setBrush(b, on) {
      brush = b; onBrush = on ?? null;
      controls.mouseButtons = b ? { LEFT: null as unknown as THREE.MOUSE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE } : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
      if (b) { ringMat.color.set(b.colour); glowMat.uniforms.col.value.set(b.colour); } else { ring.visible = false; glow.visible = false; }
      canvas.style.cursor = b ? 'crosshair' : '';
      draw();
    },
    setMarks(m) {
      for (const o of [...marks.children]) { marks.remove(o); if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } else if (o instanceof THREE.Sprite) o.material.dispose(); }
      for (const b of m.bands ?? []) {
        if (b.pts.length < 2) continue;
        const mesh = new THREE.Mesh(bandGeometry(b.pts, b.width, !!b.closed), new THREE.MeshBasicMaterial({ color: new THREE.Color(b.colour), transparent: true, opacity: b.opacity, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
        mesh.renderOrder = 10; mesh.frustumCulled = false;
        marks.add(mesh);
      }
      for (const d of m.dots ?? []) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(d.colour, d.fill, d.label, d.ink), depthTest: false, depthWrite: false, sizeAttenuation: false }));
        sp.position.set(d.x, d.z + RAIL_TOP + 3, -d.y); sp.userData.px = d.px; sp.renderOrder = 11;
        marks.add(sp);
      }
      sizeDots();
      draw();
    },
    setEditor(on) { onEdit = on; if (!on) editing = false; },
    planAt(cx, cy) {
      const hit = rayAt(cx, cy).intersectObjects(live ? [land, world, live] : [land, world], true).find((h) => h.object.visible);
      return hit ? { x: hit.point.x, y: -hit.point.z, z: hit.point.y } : null;
    },
    planAtHeight(cx, cy, z) {
      const p = rayAt(cx, cy).ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -z), new THREE.Vector3());
      return p ? { x: p.x, y: -p.z } : null;
    },
    screenOf(x, y, z) {
      const v = new THREE.Vector3(x, z, -y).project(camera), r = canvas.getBoundingClientRect();
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
    },
    dropStroke() { brushDown = false; landKey = ''; },
    previewStroke(kind, t, sf, x, y, r) {
      lastTerrain = t;
      if (kind === 'sculpt' && t) { const m = liveHill(t); if (m) liveHeights(m, t, x, y, r); }
      if (kind === 'paint') {
        const P = land.userData.paint as { pic: HTMLCanvasElement; tex: THREE.Texture; bx: number; by: number; W: number; H: number; ppm: number; codeWith: (s: Surface | null) => (x: number, y: number) => number } | undefined;
        if (P) {
          const cw = P.pic.width, ch = P.pic.height, k = P.ppm, rr = r + 30;
          const px0 = Math.max(0, Math.floor((x - rr - P.bx) * k)), px1 = Math.min(cw, Math.ceil((x + rr - P.bx) * k));
          const py0 = Math.max(0, Math.floor((P.by + P.H - (y + rr)) * k)), py1 = Math.min(ch, Math.ceil((P.by + P.H - (y - rr)) * k));
          if (px1 > px0 && py1 > py0) {
            const sub = groundCanvas({ x0: P.bx + px0 / k, y0: P.by + P.H - py1 / k, w: (px1 - px0) / k, h: (py1 - py0) / k, ppm: k, code: P.codeWith(sf) });
            // only the painted patch goes to the graphics card, not the whole ground picture
            const patch = new THREE.CanvasTexture(sub); patch.colorSpace = THREE.SRGBColorSpace;
            renderer.copyTextureToTexture(patch, P.tex, null, new THREE.Vector2(px0, ch - py1));
            patch.dispose();
          }
        }
      }
      showRing(x, y);
    },
    setWeather(kind) {
      weather = weatherOf(kind);
      applySky();
      view.setTrains(lastTrains);
    },
    resize() {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      sizeDots();
      draw();
    },
  };
  return view;
}
