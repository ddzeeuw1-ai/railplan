// 3D-weergave van tafel, spoor, viaducten en treinen met three.js.
// Wereld in mm: x naar rechts, y naar achter, z omhoog. In three.js is y omhoog,
// dus een punt (x, y, z) wordt (x, z, -y).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { C_TRACK, RENDER } from './c-track.ts';
import type { Pose } from './geometry.ts';
import { pierSpots } from './elevation.ts';
import { AREAS, crossings, kindOf, outlineOf, widthOf, type Area, type Crossing, type SceneryItem } from './scenery.ts';
import { lookOf, type Look } from './trains.ts';
import { edgeDistance, heightAt, isFlat, surfaceAt, type Surface, type Terrain } from './terrain.ts';
import { buildGround, PORTAL, type Ground } from './land.ts';
import { icrSide, ns1600Nose, ns1600Side } from './livery.ts';
import { groundCanvas, masonryCanvas, materialCanvas, MATERIAL_MM, noise, rippleCanvas } from './ground.ts';
import type { Placed } from './layout.ts';
import { samplePath } from './render.ts';
import type { Hole, Pt } from './table.ts';

/** Doorsnede van C-rails (geschat): bedding, bielzen en spoorstaven, hoogtes boven de onderkant. */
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
  vehicles: { x: number; y: number; z: number; angle: number; pitch: number; len: number; loc: boolean; model?: string }[];
}
export interface Signal3D { x: number; y: number; z: number; red: boolean }
export interface Layout3D { table: Pt[]; holes: Hole[]; pieces: Placed[]; signals?: Signal3D[]; scenery?: SceneryItem[]; areas?: Area[]; terrain?: Terrain | null; surface?: Surface | null; glass?: boolean }

const COL = {
  table: 0xd8ccb0, tableEdge: 0x9c8c6c,
  bedding: 0x8f8b82, sleeper: 0x4f4338, rail: 0xb8bcc2, deck: 0xc9c2b2, pier: 0xb3ab9a,
};

interface Sample { x: number; y: number; z: number; h: number }

/** Monsters langs elke route van een geplaatst stuk, met hoogte lineair tussen de aansluitpunten. */
function routeSamples(p: Placed): Sample[][] {
  const piece = C_TRACK[p.article];
  const r = (p.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return piece.routes.map((route) => {
    const pts: Pose[] = samplePath(route.start, route.segments, 4);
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

/**
 * Trekt een open doorsnede (dwars, hoogte) langs een reeks monsters en voegt de driehoeken toe aan `out`.
 * Dwars is positief naar links van de rijrichting.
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
/** Dekseltjes op de uiteinden van een doorsnede, zodat losse einden dicht zijn. */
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
  const top = new THREE.MeshStandardMaterial({ color: COL.table, roughness: 1 });
  const side = new THREE.MeshStandardMaterial({ color: COL.tableEdge, roughness: 1 });
  const m = new THREE.Mesh(geo, [top, side]);
  m.receiveShadow = true; m.castShadow = true;
  return m;
}

function buildTrack(pieces: Placed[]): THREE.Object3D {
  const group = new THREE.Group();
  const P = PROFILE, bh = P.beddingHeight;
  const bed: [number, number][] = [[-P.beddingBottom / 2, 0], [-P.beddingTop / 2, bh], [P.beddingTop / 2, bh], [P.beddingBottom / 2, 0]];
  const half = RENDER.gauge / 2 + P.rail.width / 2;
  const railProf = (o: number): [number, number][] => [[o - P.rail.width / 2, P.rail.bottom], [o - P.rail.width / 2, P.rail.top], [o + P.rail.width / 2, P.rail.top], [o + P.rail.width / 2, P.rail.bottom]];
  const deckProf: [number, number][] = [[-P.deck.width / 2, 0], [-P.deck.width / 2, -P.deck.depth], [P.deck.width / 2, -P.deck.depth], [P.deck.width / 2, 0]];
  const beds: number[] = [], rails: number[] = [], decks: number[] = [];
  const sleepers: { x: number; y: number; z: number; h: number; lo: number; hi: number }[] = [];
  const piers = new Map<string, { x: number; y: number; z: number; h: number }>();
  const SL = P.sleeper, REACH = 22, HALF = SL.length / 2;

  for (const p of pieces) {
    if (!C_TRACK[p.article]) continue;
    const routes = routeSamples(p);
    const raised = !!p.z && Object.values(p.z).some((v) => v > 0.5);
    routes.forEach((pts, k) => {
      sweep(beds, pts, bed);
      cap(beds, pts[0], bed, false); cap(beds, pts[pts.length - 1], bed, true);
      sweep(rails, pts, railProf(half)); sweep(rails, pts, railProf(-half));
      if (raised) {
        sweep(decks, pts, deckProf);
        cap(decks, pts[0], deckProf, false); cap(decks, pts[pts.length - 1], deckProf, true);
      }
      // bielzen; bij wissels lopen ze van de eerste route door onder de andere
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
        sleepers.push({ ...q, lo, hi });
      }
    });
  }
  for (const pr of pierSpots(pieces).piers) if (pr.z >= 12) piers.set(`${pr.x},${pr.y}`, { x: pr.x, y: pr.y, z: pr.z, h: (pr.heading * Math.PI) / 180 });
  group.add(mesh(beds, COL.bedding), mesh(rails, COL.rail, { metal: true }));
  if (decks.length) group.add(mesh(decks, COL.deck));

  if (sleepers.length) {
    const geo = new THREE.BoxGeometry(1, SL.height, SL.width);
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: COL.sleeper, roughness: 1 }), sleepers.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    sleepers.forEach((s, i) => {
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
 * A level crossing: St Andrew's crosses and half barriers on diagonally opposite corners,
 * each barrier closing the lane that comes towards it. The road itself rises to the rails (land.ts).
 */
function levelCrossing(c: Crossing, gr: Ground): { group: THREE.Group; barriers: Barrier[] } {
  const g = new THREE.Group(), out: Barrier[] = [];
  const h = (c.heading * Math.PI) / 180, tx = Math.cos(h), ty = Math.sin(h), nx = -ty, ny = tx;
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.6 });
  const red = new THREE.MeshStandardMaterial({ color: 0xc7261f, roughness: 0.6 });
  const grey = new THREE.MeshStandardMaterial({ color: 0x8b9095, roughness: 0.5, metalness: 0.4 });
  const boomMat = new THREE.MeshStandardMaterial({ map: stripeTex(), roughness: 0.6 });
  const reach = c.span / 2;
  for (const side of [-1, 1]) {
    // corner: beside the road (along the track) and back from the rails (across)
    const al = side * (reach + 7), lat = side * 44;
    const x = c.x + tx * al + nx * lat, y = c.y + ty * al + ny * lat, z = gr.at(x, y);
    const corner = new THREE.Group();
    corner.position.set(x, z, -y);
    corner.rotation.y = h + (side < 0 ? Math.PI : 0);
    // St Andrew's cross on a pole, just outside the road, facing the traffic that comes towards it
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 34, 8), grey);
    pole.position.set(5, 17, 0); pole.castShadow = true;
    corner.add(pole);
    for (const a of [Math.PI / 4, -Math.PI / 4]) {
      const back = new THREE.Mesh(new THREE.BoxGeometry(20, 3.4, 0.5), red);
      back.position.set(5, 30, -0.9); back.rotation.z = a;
      const front = new THREE.Mesh(new THREE.BoxGeometry(18.5, 1.8, 0.4), white);
      front.position.set(5, 30, -1.3); front.rotation.z = a;
      corner.add(back, front);
    }
    // barrier post with a striped boom over the half of the road nearest it
    const post = new THREE.Mesh(new THREE.BoxGeometry(4, 13, 4), grey);
    post.position.set(0, 6.5, 0); post.castShadow = true;
    corner.add(post);
    const pivot = new THREE.Group();
    pivot.position.set(0, 10, 0);
    const len = Math.max(20, reach + 4);
    const boom = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, len), boomMat);
    boom.position.set(0, 0, len / 2 + 1); boom.castShadow = true;
    // the boom points along the track towards the other side of the road (local -x of the corner is the track direction)
    const arm = new THREE.Group();
    arm.rotation.y = -Math.PI / 2; arm.add(boom); pivot.add(arm);
    pivot.rotation.z = -UP;
    corner.add(pivot);
    g.add(corner);
    out.push({ pivot, x: c.x, y: c.y, angle: NaN });
  }
  return { group: g, barriers: out };
}

/** Water, roads, bridges, the ground with its materials, the hills and the tunnel portals. */
function buildLand(l: Layout3D, gr: Ground): THREE.Group {
  const g = new THREE.Group();
  const sf = l.surface ?? null;
  // ---- the ground picture: painted surfaces, hills in natural materials, the bare board elsewhere ----
  const xs = l.table.map((p) => p.x), ys = l.table.map((p) => p.y);
  const bx = Math.min(...xs), by = Math.min(...ys), W = Math.max(...xs) - bx, H = Math.max(...ys) - by;
  const ppm = Math.min(1.6, 4096 / Math.max(W, H), Math.sqrt(7e6 / (W * H)));
  const pic = groundCanvas({ x0: bx, y0: by, w: W, h: H, ppm, code: (x, y) => surfaceAt(sf, x, y) || hillCode(gr, l.terrain ?? null, x, y) });
  const tex = texOf(pic);
  const groundMat = (extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ map: tex, bumpMap: tex, bumpScale: 1.2, roughness: 1, ...extra });
  const mapUv = (geo: THREE.BufferGeometry, flipZ = true) => {
    const p = geo.getAttribute('position'), uv = new Float32Array(p.count * 2);
    for (let k = 0; k < p.count; k++) { const x = p.getX(k), y = flipZ ? -p.getZ(k) : p.getY(k); uv[k * 2] = (x - bx) / W; uv[k * 2 + 1] = (y - by) / H; }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  };
  const top = new THREE.ShapeGeometry(tableShape(l.table, l.holes), 48);
  top.rotateX(-Math.PI / 2);
  mapUv(top);
  const board = new THREE.Mesh(top, groundMat());
  board.position.y = 0.35; board.receiveShadow = true;
  g.add(board);

  // ---- water: lakes and rivers lie in the beds the ground carved for them ----
  const wet = new THREE.MeshStandardMaterial({ color: 0x3f7a99, roughness: 0.22, metalness: 0.05, normalMap: rippleTex(), normalScale: new THREE.Vector2(0.22, 0.22), transparent: true, opacity: 0.9 });
  const tar = new THREE.MeshStandardMaterial({ map: texOf(materialCanvas(6, 2), MATERIAL_MM), roughness: 0.92 });
  const paint = new THREE.MeshStandardMaterial({ color: 0xe9e6dc, roughness: 0.8 });
  for (const a of l.areas ?? []) {
    const def = AREAS[a.kind], pts = outlineOf(a);
    if (a.kind === 'meer' && pts.length > 2) { const m = new THREE.Mesh(flatShape(new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x, p.y))), 0.8), wet); m.receiveShadow = true; g.add(m); }
    if (a.kind === 'rivier' && pts.length > 1) {
      const half = (a.width ?? def.width) / 2;
      const m = new THREE.Mesh(ribbon(pts.map((p) => ({ ...p, z: 0 })), half, 0.8), wet); m.receiveShadow = true; g.add(m);
      for (const q of [pts[0], pts[pts.length - 1]]) { const dot = new THREE.Shape(); dot.absarc(q.x, q.y, half, 0, Math.PI * 2, false); g.add(new THREE.Mesh(flatShape(dot, 0.75), wet)); }
    }
  }
  // ---- roads follow the ground; a dashed line down the middle ----
  for (const r of gr.roads) {
    const m = new THREE.Mesh(ribbon(r.pts, r.half, 0.9), tar); m.receiveShadow = true; g.add(m);
    for (const q of [r.pts[0], r.pts[r.pts.length - 1]]) { const dot = new THREE.Shape(); dot.absarc(q.x, q.y, r.half, 0, Math.PI * 2, false); const c = new THREE.Mesh(flatShape(dot, q.z + 0.85), tar); c.receiveShadow = true; g.add(c); }
    let run = 0;
    for (let i = 1; i < r.pts.length; i++) {
      run += Math.hypot(r.pts[i].x - r.pts[i - 1].x, r.pts[i].y - r.pts[i - 1].y);
      if (run % 34 < 17 && i + 2 < r.pts.length && r.half > 14) g.add(new THREE.Mesh(ribbon(r.pts.slice(i, i + 3), 0.7, 1.1), paint));
    }
  }
  const steel = new THREE.MeshStandardMaterial({ color: 0x4a5258, roughness: 0.6, metalness: 0.3 });
  const barriers: Barrier[] = [];
  for (const c of crossings(l.areas ?? [], l.pieces)) {
    if (c.kind === 'overweg') { const x = levelCrossing(c, gr); g.add(x.group); barriers.push(...x.barriers); continue; }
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
  const pos = new Float32Array(cols * rows * 3), uv = new Float32Array(cols * rows * 2), idx: number[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    let x = x0 + i * step, y = y0 + j * step;
    // a point off the table is pulled onto the table edge, so the hill ends exactly there
    if (dist(x, y) < 0) { const q = nearestEdge(l.table, l.holes, x, y); x = q.x; y = q.y; }
    const k = j * cols + i;
    pos.set([x, hs[k], -y], k * 3);
    uv.set([(x - bx) / W, (y - by) / H], k * 2);
  }
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
    const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
    if (hs[a] < 0.5 && hs[b] < 0.5 && hs[c] < 0.5 && hs[d] < 0.5) continue; // flat table: no terrain drawn
    idx.push(a, b, c, b, d, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const hillMat = groundMat({ side: THREE.DoubleSide, transparent: !!l.glass, opacity: l.glass ? 0.35 : 1, depthWrite: !l.glass });
  cliffs(hillMat, texOf(materialCanvas(7, ppm)));
  const hill = new THREE.Mesh(geo, hillMat);
  hill.castShadow = !l.glass; hill.receiveShadow = true;
  g.add(hill);

  // ---- tunnel portals: a solid block of cut stone with an arch per track; the hill was shaped to meet its top ----
  const stoneTex = texOf(masonryCanvas(), 64);
  const stone = new THREE.MeshStandardMaterial({ map: stoneTex, bumpMap: stoneTex, bumpScale: 2, roughness: 0.95 });
  const inner = new THREE.MeshStandardMaterial({ map: stoneTex, color: 0x6a6662, roughness: 1 });
  const dressed = new THREE.MeshStandardMaterial({ map: stoneTex, bumpMap: stoneTex, bumpScale: 1, color: 0xe8e0d2, roughness: 0.9 });
  const dark = new THREE.MeshBasicMaterial({ color: 0x050506, side: THREE.DoubleSide });
  const arch = (lat: number, base: number) => {
    const w = PORTAL.archW, h = PORTAL.archH, p = new THREE.Path();
    p.moveTo(lat - w / 2, base); p.lineTo(lat + w / 2, base); p.lineTo(lat + w / 2, base + h - w / 2);
    p.absarc(lat, base + h - w / 2, w / 2, 0, Math.PI, false); p.lineTo(lat - w / 2, base);
    return p;
  };
  for (const gt of gr.gates) {
    const gate = new THREE.Group();
    const face = new THREE.Shape();
    face.moveTo(gt.lo, -8); face.lineTo(gt.hi, -8); face.lineTo(gt.hi, gt.top); face.lineTo(gt.lo, gt.top); face.lineTo(gt.lo, -8);
    for (const tr of gt.tracks) face.holes.push(arch(tr.lat, tr.z - gt.z));
    // the shape lies across the track (x = lateral, y = up); turned so it extrudes into the tunnel
    const block = new THREE.Mesh(new THREE.ExtrudeGeometry(face, { depth: PORTAL.depth, bevelEnabled: false, curveSegments: 16 }), [stone, inner]);
    block.rotation.y = Math.PI / 2; block.castShadow = true; block.receiveShadow = true;
    gate.add(block);
    // a cornice along the top and a ring of voussoirs round each arch
    const cap = new THREE.Mesh(new THREE.BoxGeometry(10, 6, gt.hi - gt.lo + 10), dressed);
    cap.position.set(1, gt.top + 1, -(gt.lo + gt.hi) / 2); cap.castShadow = true;
    gate.add(cap);
    for (const tr of gt.tracks) {
      const ring = new THREE.Shape(), r0 = PORTAL.archW / 2, base = tr.z - gt.z + PORTAL.archH - r0;
      ring.absarc(tr.lat, base, r0 + 6, 0, Math.PI, false); ring.lineTo(tr.lat - r0, base); ring.absarc(tr.lat, base, r0, Math.PI, 0, true); ring.lineTo(tr.lat + r0 + 6, base);
      const rim = new THREE.Mesh(new THREE.ExtrudeGeometry(ring, { depth: 3, bevelEnabled: false, curveSegments: 16 }), dressed);
      rim.rotation.y = Math.PI / 2; rim.position.x = -3;
      gate.add(rim);
      if (!l.glass) {
        const mouth = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(arch(tr.lat, tr.z - gt.z).getPoints(24))), dark);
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
/** The nearest point on the table edge or the edge of a hole. */
function nearestEdge(table: Pt[], holes: Hole[], x: number, y: number): Pt {
  let best = { x, y }, bd = Infinity;
  const seg = (a: Pt, b: Pt) => {
    const dx = b.x - a.x, dy = b.y - a.y, k = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    const q = { x: a.x + dx * k, y: a.y + dy * k }, d = Math.hypot(q.x - x, q.y - y);
    if (d < bd) { bd = d; best = q; }
  };
  table.forEach((a, i) => seg(a, table[(i + 1) % table.length]));
  for (const h of holes) {
    if (h.kind === 'circle') { const d = Math.hypot(x - h.x, y - h.y) || 1, q = { x: h.x + ((x - h.x) / d) * h.r, y: h.y + ((y - h.y) / d) * h.r }; const dd = Math.abs(d - h.r); if (dd < bd) { bd = dd; best = q; } }
    else { const c = [{ x: h.x - h.w / 2, y: h.y - h.h / 2 }, { x: h.x + h.w / 2, y: h.y - h.h / 2 }, { x: h.x + h.w / 2, y: h.y + h.h / 2 }, { x: h.x - h.w / 2, y: h.y + h.h / 2 }]; c.forEach((a, i) => seg(a, c[(i + 1) % 4])); }
  }
  return best;
}

/** Decor: bomen als stam met kruin, gebouwen als blok met zadeldak; alles staat op de grond. */
function buildScenery(items: SceneryItem[], ground: (x: number, y: number) => number): THREE.Group {
  const g = new THREE.Group();
  const trunk = new THREE.MeshStandardMaterial({ color: 0x6b4f3a, roughness: 1 }), roofMat = new THREE.MeshStandardMaterial({ color: 0x5a3a32, roughness: 0.9 });
  for (const it of items) {
    const k = kindOf(it.kind);
    if (!k) continue;
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(k.colour), roughness: 1 });
    const one = new THREE.Group();
    if (k.group === 'perron') {
      const w = widthOf(it), grey = new THREE.MeshStandardMaterial({ color: new THREE.Color(k.colour), roughness: 0.9 });
      const slab = new THREE.Mesh(new THREE.BoxGeometry(w, k.id === 'perroneind' ? 6 : 12, k.d), grey);
      slab.position.y = k.id === 'perroneind' ? 3 : 6;
      one.add(slab);
      if (k.id === 'perronkap') {
        for (const sx of [-w / 2 + 14, w / 2 - 14]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 58, 8), trunk); post.position.set(sx, 12 + 29, 0); one.add(post); }
        const cap = new THREE.Mesh(new THREE.BoxGeometry(w, 3, k.d + 10), roofMat);
        cap.position.y = 72;
        one.add(cap);
      }
    } else if (k.shape === 'rond') {
      const stem = k.height * (k.id === 'struik' ? 0 : 0.3), r = k.w / 2;
      if (stem) { const t = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.12, r * 0.16, stem, 8), trunk); t.position.y = stem / 2; one.add(t); }
      const crown = k.id === 'naaldboom' ? new THREE.Mesh(new THREE.ConeGeometry(r, k.height - stem, 12), mat) : new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), mat);
      crown.position.y = k.id === 'naaldboom' ? stem + (k.height - stem) / 2 : stem + (k.height - stem) / 2;
      if (k.id !== 'naaldboom') crown.scale.y = (k.height - stem) / (2 * r);
      one.add(crown);
    } else {
      const wall = k.height * 0.62, rise = k.height - wall;
      const box = new THREE.Mesh(new THREE.BoxGeometry(k.w, wall, k.d), mat);
      box.position.y = wall / 2;
      const prof = new THREE.Shape([new THREE.Vector2(-k.d / 2 - 4, 0), new THREE.Vector2(k.d / 2 + 4, 0), new THREE.Vector2(0, rise)]);
      const roof = new THREE.Mesh(new THREE.ExtrudeGeometry(prof, { depth: k.w + 8, bevelEnabled: false }), roofMat);
      roof.rotation.y = Math.PI / 2;
      roof.position.set(-k.w / 2 - 4, wall, 0);
      one.add(box, roof);
    }
    one.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
    one.position.set(it.x, ground(it.x, it.y), -it.y);
    one.rotation.y = (it.rot * Math.PI) / 180;
    g.add(one);
  }
  return g;
}

/** Lichtseinen: een mast met een kastje en een lamp die rood of groen brandt. */
function buildSignals(signals: Signal3D[]): THREE.Group {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x22272b, roughness: 0.7 });
  for (const s of signals) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 58, 10), dark);
    mast.position.set(s.x, s.z + 29, -s.y);
    const box = new THREE.Mesh(new THREE.BoxGeometry(9, 20, 9), dark);
    box.position.set(s.x, s.z + 66, -s.y);
    const colour = s.red ? 0xe0342c : 0x2fb35a;
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(6, 16, 12), new THREE.MeshStandardMaterial({ color: colour, emissive: colour, emissiveIntensity: 0.9 }));
    lamp.position.set(s.x, s.z + (s.red ? 70 : 62), -s.y);
    mast.castShadow = box.castShadow = true;
    g.add(mast, box, lamp);
  }
  return g;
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
}

/** Maakt de 3D-weergave in `canvas`; geeft null als WebGL niet beschikbaar is. */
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
  scene.background = new THREE.Color(0xf3f0e8);
  const camera = new THREE.PerspectiveCamera(40, 1, 5, 40000);
  const controls = new OrbitControls(camera, canvas);
  controls.maxPolarAngle = Math.PI / 2 - 0.02;
  controls.minDistance = 60;
  controls.maxDistance = 15000;
  controls.screenSpacePanning = true;

  scene.add(new THREE.HemisphereLight(0xffffff, 0xb8ad96, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target);


  let world = new THREE.Group();
  scene.add(world);
  const trainGroup = new THREE.Group();
  scene.add(trainGroup);
  let box = new THREE.Box3(new THREE.Vector3(0, 0, -1200), new THREE.Vector3(2400, 50, 0));
  let key = '', placedOnce = false;

  const draw = () => renderer.render(scene, camera);
  controls.addEventListener('change', draw);

  function frame() {
    const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const span = Math.max(size.x, size.z, 600);
    sun.position.set(c.x - span * 0.35, span * 0.9, c.z + span * 0.55);
    sun.target.position.copy(c);
    const s = sun.shadow.camera;
    s.left = -span * 0.8; s.right = span * 0.8; s.top = span * 0.8; s.bottom = -span * 0.8;
    s.near = 10; s.far = span * 3;
    s.updateProjectionMatrix();
  }

  // land, scenery and signals are rebuilt separately: a signal changing colour must not redraw the ground
  let land = new THREE.Group(), deco = new THREE.Group(), sigs = new THREE.Group(), landKey = '', decoKey = '', sigKey = '';
  let ground: Ground | null = null, barriers: Barrier[] = [];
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

  scene.add(land, deco, sigs);
  const view: View3D = {
    setLayout(l) {
      const lk = JSON.stringify([l.areas ?? [], l.terrain ?? null, l.surface ?? null, !!l.glass, l.pieces, l.table, l.holes]);
      if (lk !== landKey || !ground) {
        landKey = lk;
        ground = buildGround({ terrain: l.terrain ?? null, pieces: l.pieces, areas: l.areas ?? [], table: l.table, holes: l.holes });
        scene.remove(land); disposeAll(land);
        land = buildLand(l, ground);
        barriers = land.userData.barriers ?? [];
        scene.add(land);
        decoKey = '';
      }
      const dk = JSON.stringify(l.scenery ?? []);
      if (dk !== decoKey) {
        decoKey = dk;
        scene.remove(deco); disposeAll(deco);
        deco = buildScenery(l.scenery ?? [], ground.at);
        scene.add(deco);
      }
      const sk = JSON.stringify(l.signals ?? []);
      if (sk !== sigKey) {
        sigKey = sk;
        scene.remove(sigs); disposeAll(sigs);
        sigs = buildSignals(l.signals ?? []);
        scene.add(sigs);
      }
      const k = JSON.stringify([l.table, l.holes, l.pieces]);
      if (k === key) return draw();
      key = k;
      scene.remove(world); disposeAll(world);
      world = new THREE.Group();
      world.add(buildTable(l.table, l.holes), buildTrack(l.pieces));
      scene.add(world);
      box = new THREE.Box3().setFromObject(world);
      frame();
      if (!placedOnce) { placedOnce = true; view.resetView(); } else draw();
    },
    setTrains(trains) {
      // voertuigen hergebruiken: alleen bijmaken wat ontbreekt
      const all = trains.flatMap((t) => t.vehicles.map((v) => ({ ...v, color: t.color })));
      while (trainGroup.children.length < all.length) trainGroup.add(new THREE.Group());
      trainGroup.children.forEach((g, i) => {
        const v = all[i];
        g.visible = !!v;
        if (!v) return;
        // a vehicle is rebuilt only when its model or length changes
        const key = `${v.model}|${v.len}|${v.loc}`;
        if (g.userData.key !== key) {
          for (const c of [...g.children]) g.remove(c);
          g.add(buildVehicle(v.len, lookOf(v.model, v.loc)));
          g.userData.key = key;
        }
        g.position.set(v.x, v.z + RAIL_TOP, -v.y);
        g.rotation.set(0, (v.angle * Math.PI) / 180, (v.pitch * Math.PI) / 180, 'YXZ');
      });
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
        b.pivot.rotation.z = -b.angle;
      }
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
      // afstand waarop de hele tafel in beeld past, schuin van voren onder 38°
      const fovV = (camera.fov * Math.PI) / 360, fovH = Math.atan(Math.tan(fovV) * camera.aspect);
      const dist = Math.max(400, 1.1 * Math.max(size.x / 2 / Math.tan(fovH), size.z / Math.tan(fovV)));
      const tilt = (38 * Math.PI) / 180;
      controls.target.copy(c);
      camera.position.set(c.x, c.y + dist * Math.sin(tilt), c.z + dist * Math.cos(tilt));
      controls.update();
      draw();
    },
    resize() {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      draw();
    },
  };
  return view;
}

// Vehicles: built from their look (steam, diesel, electric, coach, double-deck, freight), at true length.
// Local +x is the front; y is up from the rail top; the body is 33 mm wide (2.9 m in H0).
const mats = new Map<string, THREE.MeshStandardMaterial>();
const mat = (c: string, rough = 0.55, metal = 0) => {
  const k = `${c}|${rough}|${metal}`;
  if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color: new THREE.Color(c), roughness: rough, metalness: metal }));
  return mats.get(k)!;
};
const unit = new THREE.BoxGeometry(1, 1, 1);
const cylX = new THREE.CylinderGeometry(1, 1, 1, 18).rotateZ(Math.PI / 2); // axis along x
const cylZ = new THREE.CylinderGeometry(1, 1, 1, 14).rotateX(Math.PI / 2); // axis along z (wheels)
const cylY = new THREE.CylinderGeometry(1, 1, 1, 14);
const GLASS = '#1d2730', DARK = '#26282b', METAL = '#3b3e42';
function buildVehicle(len: number, look: Look): THREE.Group {
  const g = new THREE.Group(), W = 33, half = len / 2;
  const box = (l: number, h: number, w: number, c: string | THREE.Material, x: number, y: number, z = 0) => {
    const m = new THREE.Mesh(unit, typeof c === 'string' ? mat(c) : c);
    m.scale.set(l, h, w); m.position.set(x, y + h / 2, z); m.castShadow = true; g.add(m); return m;
  };
  const cyl = (geo: THREE.BufferGeometry, r: number, l: number, c: string, x: number, y: number, z = 0, sy = 1) => {
    const m = new THREE.Mesh(geo, mat(c, 0.5)); m.scale.set(geo === cylX ? l : r, geo === cylY ? l : r * sy, geo === cylZ ? l : r);
    if (geo === cylX) m.scale.set(l, r * sy, r);
    m.position.set(x, y, z); m.castShadow = true; g.add(m); return m;
  };
  const wheelSet = (x: number, r: number, c = METAL) => { for (const z of [-12.5, 12.5]) cyl(cylZ, r, 2.4, c, x, r, z); };
  const bogie = (x: number) => { box(34, 5, 22, DARK, x, 3.5); wheelSet(x - 10, 5.2); wheelSet(x + 10, 5.2); };
  const windows = (from: number, to: number, y: number, h: number, w = 10, pitch = 15) => {
    for (let x = from + w / 2; x <= to - w / 2 + 0.01; x += pitch) for (const z of [-1, 1]) box(w, h, 0.6, GLASS, x, y, z * (W / 2 + 0.25));
  };
  const roofArc = (l: number, y: number, rise: number, c: string, w = W) => cyl(cylX, w / 2, l, c, 0, y, 0, (rise * 2) / w);
  const ends = (y: number, h: number, both = true) => { for (const s of both ? [-1, 1] : [1]) box(0.6, h, W - 8, GLASS, s * (half - 1.7), y); };
  const lamps = (x: number) => { for (const z of [-10, 10]) box(0.8, 2.5, 3.5, '#fff6d8', x, 14, z); };
  const lower = look.lower ?? DARK, roof = look.roof ?? '#6b6e70', body = look.body;
  const floor = 11;
  switch (look.style) {
    case 'coach': case 'double': case 'double-cab': {
      const tall = look.style !== 'coach', H = tall ? 45 : 33;
      bogie(-half + 0.18 * len); bogie(half - 0.18 * len);
      box(len - 4, 3, W - 6, DARK, 0, floor - 3);
      if (look.livery === 'icr') {
        // painted sides (windows, doors, bands); the -z face of a box reads the same from outside
        const side = new THREE.MeshStandardMaterial({ map: icrSide(len - 4, H, look), roughness: 0.45 });
        const end = mat(lower), m = new THREE.Mesh(unit, [end, end, mat(roof), end, side, side]);
        m.scale.set(len - 4, H, W); m.position.set(0, floor + H / 2, 0); m.castShadow = true; g.add(m);
        roofArc(len - 6, floor + H, 4.5, roof);
        for (const s of [-1, 1]) { box(0.6, 3, W - 2, '#2f3337', s * (half - 2.2), floor - 1); for (const z of [-9, 9]) cyl(cylX, 1.5, 4, METAL, s * (half - 0.5), floor + 1, z); }
        break;
      }
      box(len - 4, H, W, body, 0, floor);
      box(len - 4.4, 5, W + 0.4, lower, 0, floor);
      roofArc(len - 6, floor + H, 4.5, roof);
      if (tall) { windows(-half + 30, half - 30, floor + 9, 10, 12, 17); windows(-half + 22, half - 22, floor + 27, 11, 12, 17); }
      else windows(-half + 18, half - 18, floor + 14, 11);
      if (look.style === 'double-cab') { box(0.6, 10, W - 8, GLASS, half - 1.7, floor + 30); lamps(half - 1.6); }
      break;
    }
    case 'freight-box': {
      const two = len < 130;
      if (two) { box(len * 0.5, 4, 22, DARK, 0, 4); wheelSet(-len * 0.28, 5.2); wheelSet(len * 0.28, 5.2); } else { bogie(-half + 0.18 * len); bogie(half - 0.18 * len); }
      box(len - 6, 3, W - 4, DARK, 0, floor - 3);
      box(len - 8, 31, W - 1, body, 0, floor);
      for (const z of [-1, 1]) box(len * 0.22, 26, 0.8, '#5a2a1e', 0, floor + 2, z * (W / 2));
      roofArc(len - 7, floor + 31, 4, roof, W - 1);
      break;
    }
    case 'freight-tank': {
      bogie(-half + 0.18 * len); bogie(half - 0.18 * len);
      box(len - 6, 4, W - 6, DARK, 0, floor - 3);
      cyl(cylX, 14, len - 18, body, 0, floor + 16);
      cyl(cylY, 5, 6, body, 0, floor + 31);
      break;
    }
    case 'ns1600': {
      // Alsthom 1600: 'nez cassé' ends (nose leaning forward, windscreen leaning back), painted sides,
      // grey roof with the resistor housing in the middle and two single-arm pantographs
      const H = 34, yb = floor, grey = mat('#3a4045', 0.6);
      bogie(-half + 0.25 * len); bogie(half - 0.25 * len);
      box(len - 10, 4, W - 6, DARK, 0, floor - 4);
      const prof = new THREE.Shape([
        [-half + 3, yb], [half - 3, yb], [half, yb + 19], [half - 6, yb + 30], [half - 8, yb + H],
        [-half + 8, yb + H], [-half + 6, yb + 30], [-half, yb + 19],
      ].map(([x, y]) => new THREE.Vector2(x, y)));
      const shell = new THREE.Mesh(new THREE.ExtrudeGeometry(prof, { depth: W, bevelEnabled: false }), [mat('#f2b300', 0.45), grey]);
      shell.position.z = -W / 2; shell.castShadow = true; g.add(shell);
      const sideTex = ns1600Side(len, H, look).clone();
      sideTex.repeat.set(1 / len, 1 / H); sideTex.offset.set(half / len, -yb / H); sideTex.needsUpdate = true;
      const sideMat = new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.45 });
      for (const k of [1, -1]) {
        const d = new THREE.Mesh(new THREE.ShapeGeometry(prof), sideMat);
        d.position.z = k * (W / 2 + 0.06); if (k < 0) d.rotation.y = Math.PI;
        g.add(d);
      }
      // each end, built for the front and turned round for the back
      const noseMat = new THREE.MeshStandardMaterial({ map: ns1600Nose(W, 19.2, look), roughness: 0.45 });
      const glass = new THREE.MeshStandardMaterial({ color: 0x1b252d, roughness: 0.12, metalness: 0.5 });
      const quad = (pts: number[][], m: THREE.Material) => {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
        geo.setIndex([0, 1, 2, 0, 2, 3]); geo.computeVertexNormals();
        return new THREE.Mesh(geo, m);
      };
      for (const k of [1, -1]) {
        const e = new THREE.Group(); e.rotation.y = k > 0 ? 0 : Math.PI; g.add(e);
        const w = W / 2 + 0.05, o = 0.06;
        // the nose (yellow, number plate) and the windscreen in its grey frame
        e.add(quad([[half - 3 + o, yb, w], [half - 3 + o, yb, -w], [half + o, yb + 19, -w], [half + o, yb + 19, w]], noseMat));
        const at = (t: number) => [half - 6 * t + o, yb + 19 + 11 * t];
        for (const [z0, z1] of [[W / 2 - 2.2, 0.8], [-0.8, -W / 2 + 2.2]]) {
          const [xa, ya] = at(0.12), [xb, yb2] = at(0.86);
          e.add(quad([[xa + 0.02, ya, z0], [xa + 0.02, ya, z1], [xb + 0.02, yb2, z1], [xb + 0.02, yb2, z0]], glass));
        }
        // lamps: a pair each side low on the nose, one above the windscreen; buffers and beam
        for (const z of [-11.5, 11.5]) for (const dz of [-1.8, 1.8]) {
          const lamp = new THREE.Mesh(cylX, mat(dz * z > 0 ? '#a01818' : '#fff4d6', 0.3, 0.2));
          lamp.scale.set(1.2, 1.3, 1.3); lamp.position.set(half - 2.2 + 0.6, yb + 6.5, z + dz); e.add(lamp);
        }
        const top = new THREE.Mesh(cylX, mat('#fff4d6', 0.3, 0.2)); top.scale.set(1.2, 1.3, 1.3); top.position.set(half - 5.6, yb + 31.2, 0); e.add(top);
        const beam = new THREE.Mesh(unit, grey); beam.scale.set(3, 5, W - 2); beam.position.set(half - 2.5, yb - 2, 0); e.add(beam);
        for (const z of [-10.5, 10.5]) { const b = new THREE.Mesh(cylX, mat(METAL, 0.4, 0.5)); b.scale.set(5, 1.7, 1.7); b.position.set(half + 1, yb, z); e.add(b); }
        // single-arm pantograph over this cab (raised at the back, down at the front)
        const up = k < 0, px = half * 0.52, ry = yb + H;
        const base = new THREE.Mesh(unit, mat(METAL, 0.5, 0.4)); base.scale.set(10, 1.6, 14); base.position.set(px, ry + 0.8, 0); e.add(base);
        const knee = up ? 16 : 7, rise = up ? 15 : 3;
        const arm = (x0: number, y0: number, x1: number, y1: number, t = 1) => {
          const m = new THREE.Mesh(unit, mat(METAL, 0.5, 0.4)), l = Math.hypot(x1 - x0, y1 - y0);
          m.scale.set(l, t, t); m.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0); m.rotation.z = Math.atan2(y1 - y0, x1 - x0); e.add(m);
        };
        arm(px + 3, ry + 1.6, px - knee, ry + 1.6 + rise * 0.55, 1.4);
        arm(px - knee, ry + 1.6 + rise * 0.55, px + 2, ry + 1.6 + rise, 1);
        const head = new THREE.Mesh(unit, mat(METAL, 0.5, 0.4)); head.scale.set(2, 0.9, 24); head.position.set(px + 2, ry + 1.6 + rise + 0.5, 0); e.add(head);
        // a roof box over each cab
        const rb = new THREE.Mesh(unit, grey); rb.scale.set(7, 3, 8); rb.position.set(half - 13, ry + 1.5, k * 0 + 7); e.add(rb);
      }
      // resistor housing: a silver box with louvres, just off centre
      box(44, 4.5, 20, mat('#c4c8cc', 0.35, 0.5), -6, yb + H);
      for (let x = -26; x <= 14; x += 4) box(0.5, 0.6, 20.2, '#8d9296', x, yb + H + 3.4);
      box(48, 2, 22, '#2f3439', -6, yb + H - 0.5);
      break;
    }
    case 'electric': case 'diesel-cab': {
      bogie(-half + 0.22 * len); bogie(half - 0.22 * len);
      box(len - 2, 4, W - 4, DARK, 0, floor - 4);
      box(len - 3, 34, W, body, 0, floor);
      box(len - 3.4, 4, W + 0.4, lower, 0, floor);
      ends(floor + 22, 9);
      for (const s of [-1, 1]) for (const z of [-1, 1]) box(10, 8, 0.6, GLASS, s * (half - 12), floor + 22, z * (W / 2 + 0.25));
      // grilles along the sides
      for (let x = -half + 30; x < half - 30; x += 12) for (const z of [-1, 1]) box(8, 12, 0.5, lower, x, floor + 12, z * (W / 2 + 0.2));
      roofArc(len - 5, floor + 34, 3.5, roof);
      lamps(half - 1.4); lamps(-half + 1.4);
      if (look.style === 'electric') for (const s of [-1, 1]) {
        // pantograph: a frame on the roof with a contact strip
        const x = s * len * 0.26, top = floor + 38;
        box(14, 1.5, 18, METAL, x, top);
        for (const d of [-1, 1]) { const arm = box(1.2, 14, 1.2, METAL, x + d * 4, top + 1); arm.rotation.z = d * 0.55; }
        box(3, 1.2, 26, METAL, x, top + 13);
      }
      break;
    }
    case 'diesel-centre': case 'shunter': {
      const small = look.style === 'shunter';
      if (small) { box(len * 0.6, 4, 22, DARK, 0, 4); wheelSet(-len * 0.25, 5.5); wheelSet(len * 0.25, 5.5); }
      else { bogie(-half + 0.22 * len); bogie(half - 0.22 * len); }
      box(len - 2, 3, W, lower, 0, floor - 1);
      const cabL = small ? len * 0.38 : len * 0.2, cabX = small ? -half + cabL / 2 + 2 : 0;
      box(cabL, small ? 30 : 34, W, body, cabX, floor + 2);
      roofArc(cabL + 2, floor + 2 + (small ? 30 : 34), 2.5, roof);
      for (const z of [-1, 1]) box(cabL - 6, 9, 0.6, GLASS, cabX, floor + (small ? 20 : 24), z * (W / 2 + 0.25));
      for (const s of [-1, 1]) box(0.6, 9, W - 8, GLASS, cabX + s * (cabL / 2 + 0.3), floor + (small ? 20 : 24));
      // the long hoods, a little narrower and lower than the cab
      const hoods = small ? [[cabX + cabL / 2, half - 2]] : [[-half + 2, -cabL / 2], [cabL / 2, half - 2]];
      for (const [a, b] of hoods) {
        box(b - a, small ? 18 : 24, W - 7, body, (a + b) / 2, floor + 2);
        roofArc(b - a, floor + 2 + (small ? 18 : 24), 2, body, W - 7);
        for (let x = a + 8; x < b - 6; x += 11) for (const z of [-1, 1]) box(7, 10, 0.5, lower, x, floor + 8, z * ((W - 7) / 2 + 0.2));
      }
      lamps(half - 1.4); if (!small) lamps(-half + 1.4);
      break;
    }
    case 'steam': case 'steam-tender': {
      const tender = look.style === 'steam-tender', eng = tender ? len * 0.62 : len, ex = -half + eng / 2;
      // engine: frame, footplate, boiler with smokebox, chimney and dome, cab at the back
      box(eng - 6, 6, 18, DARK, ex, 4);
      box(eng - 2, 2, W, lower, ex, floor);
      const cabL = Math.min(32, eng * 0.26), cabX = ex - eng / 2 + cabL / 2 + (tender ? 1 : 10);
      const bFront = ex + eng / 2 - 4, bBack = cabX + cabL / 2;
      cyl(cylX, 11, bFront - bBack, body, (bFront + bBack) / 2, floor + 15);
      cyl(cylX, 11.4, 10, DARK, bFront - 5, floor + 15);
      cyl(cylY, 3.6, 12, DARK, bFront - 7, floor + 28);
      cyl(cylY, 4.2, 6, body, (bFront + bBack) / 2, floor + 26.5);
      box(cabL, 34, W, body, cabX, floor + 2);
      box(cabL + 3, 2, W + 2, DARK, cabX, floor + 36);
      for (const z of [-1, 1]) box(cabL - 12, 9, 0.6, GLASS, cabX, floor + 23, z * (W / 2 + 0.25));
      if (!tender) {
        for (const z of [-1, 1]) box(Math.max(20, (bFront - bBack) * 0.6), 17, 6, body, bBack + (bFront - bBack) * 0.35, floor + 2, z * (W / 2 - 3));
        box(16, 18, W, body, cabX - cabL / 2 - 8, floor + 2); // coal bunker
      }
      // driving wheels with the red frame colour, and a small leading axle
      const n = eng > 150 ? 4 : 3, span = Math.min(eng * 0.55, n * 19);
      for (let i = 0; i < n; i++) wheelSet(ex + span / 2 - (i * span) / (n - 1) - eng * 0.05, 8.2, lower);
      wheelSet(bFront - 6, 4.6);
      box(span + 6, 1.2, 0.8, METAL, ex - eng * 0.05, 7, W / 2 - 2);
      box(span + 6, 1.2, 0.8, METAL, ex - eng * 0.05, 7, -(W / 2 - 2));
      lamps(bFront + 2.5);
      if (tender) {
        const tl = len - eng - 3, tx = half - len + tl / 2;
        box(tl - 2, 5, 18, DARK, tx, 3.5);
        for (const d of [-0.3, 0, 0.3]) wheelSet(tx + d * tl, 5.2);
        box(tl, 24, W, body, tx, floor);
        box(tl - 6, 3, W - 6, '#151515', tx, floor + 24);
      }
      break;
    }
  }
  return g;
}
