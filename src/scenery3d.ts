// Scenery in 3D: trees, buildings and platforms, built procedurally in the style of H0 model
// scenery (no shapes, textures or artwork from any brand's kits). Every object is assembled from
// small parts, and all parts with the same material are merged into one mesh, so a forest of
// hundreds of trees costs a handful of draw calls.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { kindOf, widthOf, type SceneryItem } from './scenery.ts';
import { brickCanvas, concreteCanvas, noise } from './ground.ts';

/** What the 3D view lends the scenery: its snow and wet shader, lit glass, lamps and texture setup. */
export interface SceneryLook {
  snowy: <T extends THREE.Material>(m: T) => T;
  /** Four glass materials, some lit at night. */
  glass: THREE.MeshStandardMaterial[];
  lamp: THREE.MeshStandardMaterial;
  tex: (cv: HTMLCanvasElement, repeatMm?: number) => THREE.Texture;
}

const rand = (seed: number) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;

// ---- textures, drawn once and kept: light and fairly neutral, so a material colour tints them ----
const canvases = new Map<string, HTMLCanvasElement>();
function canvas(key: string, mm: number, ppm: number, draw: (c: CanvasRenderingContext2D, r: () => number) => void): HTMLCanvasElement {
  let cv = canvases.get(key);
  if (cv) return cv;
  cv = document.createElement('canvas');
  cv.width = cv.height = Math.round(mm * ppm);
  const c = cv.getContext('2d')!;
  c.scale(ppm, ppm);
  draw(c, rand(key.length * 7919 + key.charCodeAt(0)));
  canvases.set(key, cv);
  return cv;
}
const TEX_MM = { leaves: 12, plaster: 60, planks: 40, metal: 24, tiles: 30, felt: 60, brick: 48, concrete: 96 };
/** Rendered plaster: soft blotches and fine grain. */
const plasterCanvas = () => canvas('plaster', TEX_MM.plaster, 6, (c, r) => {
  const mm = TEX_MM.plaster;
  c.fillStyle = '#eeebe4'; c.fillRect(0, 0, mm, mm);
  for (let k = 0; k < 40; k++) { const x = r() * mm, y = r() * mm, s = 3 + r() * 10; for (const dx of [0, -mm, mm]) for (const dy of [0, -mm, mm]) { c.fillStyle = hsl(40, 8, 70 + r() * 25, 0.12); c.beginPath(); c.arc(x + dx, y + dy, s, 0, Math.PI * 2); c.fill(); } }
  // a darker band of weathering at the bottom of the tile does not repeat well, so only grain
  for (let k = 0; k < 3000; k++) { c.fillStyle = hsl(35, 6, 45 + r() * 50, 0.35); c.fillRect(r() * mm, r() * mm, 0.17, 0.17); }
});
/** Vertical weatherboards with dark gaps and grain. */
const plankCanvas = () => canvas('planks', TEX_MM.planks, 8, (c, r) => {
  const mm = TEX_MM.planks, bw = mm / 18;
  for (let i = 0; i < 18; i++) {
    const l = 70 + r() * 18;
    c.fillStyle = hsl(30, 10, l); c.fillRect(i * bw, 0, bw, mm);
    for (let k = 0; k < 6; k++) { c.fillStyle = hsl(30, 12, l - 10 - r() * 15, 0.45); c.fillRect(i * bw + r() * bw, 0, 0.12, mm); }
    c.fillStyle = 'rgba(30,22,15,0.75)'; c.fillRect(i * bw, 0, 0.22, mm);
  }
  for (let k = 0; k < 30; k++) { c.fillStyle = 'rgba(40,30,20,0.5)'; c.beginPath(); c.arc(r() * mm, r() * mm, 0.15, 0, Math.PI * 2); c.fill(); }
});
/** Corrugated sheet: ribs that catch the light, a few streaks of rust or dirt. */
const metalCanvas = () => canvas('metal', TEX_MM.metal, 12, (c, r) => {
  const mm = TEX_MM.metal, rib = mm / 32, g = c.createLinearGradient(0, 0, rib, 0);
  g.addColorStop(0, '#8a8d90'); g.addColorStop(0.35, '#e4e6e8'); g.addColorStop(0.6, '#c3c6c9'); g.addColorStop(1, '#7c7f82');
  c.fillStyle = g;
  for (let i = 0; i < 32; i++) { c.save(); c.translate(i * rib, 0); c.fillRect(0, 0, rib, mm); c.restore(); }
  for (let k = 0; k < 10; k++) { const x = r() * mm, w = 0.3 + r() * 1.5, s = c.createLinearGradient(0, 0, 0, mm); s.addColorStop(0, 'rgba(110,80,50,0)'); s.addColorStop(0.5, `rgba(110,80,50,${0.1 + r() * 0.15})`); s.addColorStop(1, 'rgba(110,80,50,0)'); c.fillStyle = s; c.fillRect(x, 0, w, mm); }
});
/** Clay roof tiles in courses: each tile a little lighter at the top, with a shadow line under its lower edge. */
const tileCanvas = () => canvas('tiles', TEX_MM.tiles, 12, (c, r) => {
  const mm = TEX_MM.tiles, ch = mm / 10, tw = mm / 12;
  c.fillStyle = '#3a3a3a'; c.fillRect(0, 0, mm, mm);
  for (let row = 0; row < 10; row++) for (let i = -1; i < 13; i++) {
    const x = i * tw + (row % 2 ? tw / 2 : 0), y = row * ch, l = 66 + r() * 22;
    const g = c.createLinearGradient(0, y, 0, y + ch);
    g.addColorStop(0, hsl(0, 0, l)); g.addColorStop(0.85, hsl(0, 0, l - 14)); g.addColorStop(1, hsl(0, 0, l - 40));
    c.fillStyle = g;
    for (const dx of [0, -mm, mm]) { c.beginPath(); c.moveTo(x + dx + 0.1, y); c.lineTo(x + dx + tw - 0.1, y); c.lineTo(x + dx + tw - 0.1, y + ch - 0.25); c.quadraticCurveTo(x + dx + tw / 2, y + ch + 0.1, x + dx + 0.1, y + ch - 0.25); c.fill(); }
  }
  c.globalAlpha = 0.3;
  for (let k = 0; k < 1500; k++) { c.fillStyle = hsl(80, 15, 20 + r() * 50); c.fillRect(r() * mm, r() * mm, 0.2, 0.2); }
});
/** Roofing felt in broad strips with seams, for sheds and flat roofs. */
const feltCanvas = () => canvas('felt', TEX_MM.felt, 5, (c, r) => {
  const mm = TEX_MM.felt;
  c.fillStyle = '#6a6a68'; c.fillRect(0, 0, mm, mm);
  for (let y = 0; y < mm; y += 10) { c.fillStyle = 'rgba(20,20,20,0.55)'; c.fillRect(0, y, mm, 0.35); c.fillStyle = 'rgba(255,255,255,0.08)'; c.fillRect(0, y + 0.35, mm, 0.6); }
  for (let k = 0; k < 3000; k++) { c.fillStyle = hsl(0, 0, 30 + r() * 45, 0.5); c.fillRect(r() * mm, r() * mm, 0.2, 0.2); }
});

/** Leaves: a dense speckle of small light and dark leaves, multiplied over the foliage colours. */
const leafCanvas = () => canvas('leaves', TEX_MM.leaves, 14, (c, r) => {
  const mm = TEX_MM.leaves;
  c.fillStyle = '#c4c4c4'; c.fillRect(0, 0, mm, mm);
  // shadowed gaps first, then layers of leaves, lighter on top
  for (let layer = 0; layer < 3; layer++) for (let k = 0; k < 700; k++) {
    const x = r() * mm, y = r() * mm, s = 0.22 + r() * 0.3, l = [45, 70, 88][layer] + r() * 12;
    c.fillStyle = hsl(80, 10, l);
    for (const dx of [0, -mm]) for (const dy of [0, -mm]) { c.beginPath(); c.ellipse(x + dx, y + dy, s, s * 0.7, r() * Math.PI, 0, Math.PI * 2); c.fill(); }
  }
});

/**
 * Foliage: vertex colours, with the leaf speckle laid on from three sides by world position
 * (triplanar), so the lumpy crowns need no uv and show no seams or stretching.
 */
function leafMaterial(tex: THREE.Texture): THREE.MeshStandardMaterial {
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.leafMap = { value: tex };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLeafPos;\nvarying vec3 vLeafN;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvLeafPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvLeafN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D leafMap;\nvarying vec3 vLeafPos;\nvarying vec3 vLeafN;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 w = pow(abs(normalize(vLeafN)), vec3(4.0)); w /= (w.x + w.y + w.z);
          vec3 p = vLeafPos / ${TEX_MM.leaves.toFixed(1)};
          vec3 t = texture2D(leafMap, p.zy).rgb * w.x + texture2D(leafMap, p.xz).rgb * w.y + texture2D(leafMap, p.xy).rgb * w.z;
          diffuseColor.rgb *= t * 1.25;
        }`);
  };
  m.customProgramCacheKey = () => 'leaves-triplanar';
  return m;
}

// ---- geometry helpers ----
type Geo = THREE.BufferGeometry;
/** Plain geometry with position, normal and uv in mm by box projection: brick courses stay level on every wall. */
function mmUv(geo: Geo): Geo {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = new Float32Array(p.count * 2);
  for (let k = 0; k < p.count; k += 3) {
    // one projection per triangle, from its first normal
    const nx = Math.abs(n.getX(k)), ny = Math.abs(n.getY(k)), nz = Math.abs(n.getZ(k));
    for (let j = k; j < k + 3; j++) {
      const x = p.getX(j), y = p.getY(j), z = p.getZ(j);
      const [u, v] = ny > 0.7 ? [x, z] : nx > nz ? [z, y] : [x, y];
      uv[j * 2] = u; uv[j * 2 + 1] = v;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  for (const a of Object.keys(g.attributes)) if (a !== 'position' && a !== 'normal' && a !== 'uv') g.deleteAttribute(a);
  g.clearGroups();
  return g;
}
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => mmUv(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z));
const cyl = (rt: number, rb: number, h: number, x = 0, y = 0, z = 0, seg = 8) => mmUv(new THREE.CylinderGeometry(rt, rb, h, seg).translate(x, y + h / 2, z));

/** Walls of a building w × d: a box, or with gable triangles of height `rise` at both ends (x = ±w/2). */
function walls(w: number, d: number, base: number, top: number, rise: number): Geo {
  if (!rise) return box(w, top - base, d, 0, base);
  const s = new THREE.Shape([new THREE.Vector2(-d / 2, base), new THREE.Vector2(d / 2, base), new THREE.Vector2(d / 2, top), new THREE.Vector2(0, top + rise), new THREE.Vector2(-d / 2, top)]);
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false });
  // the profile lies in (z, y); extruded along -x. A proper rotation (not a mirror), so the faces
  // keep their outward winding: a mirrored extrusion turned every gable wall inside out, and the
  // near walls of houses and sheds were culled, leaving them looking open.
  g.applyMatrix4(new THREE.Matrix4().set(0, 0, -1, w / 2, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1));
  g.computeVertexNormals();
  return mmUv(g);
}

/**
 * A pitched roof over walls w × d, ridge along x: gable (ends open over the gable walls) or hipped.
 * The eaves stick out by `over`; uv run along the eaves and up the slope, in mm. Also returns the
 * fascia boards under the eaves.
 */
function roof(w: number, d: number, top: number, rise: number, over: number, hip: boolean): { slopes: Geo; trim: Geo } {
  const W = w / 2 + over, D = d / 2 + over, k = rise / (d / 2), eave = top - over * k, R = hip ? Math.max(0, w / 2 - d / 2) : W, ridge = top + rise;
  const pos: number[] = [], uv: number[] = [];
  const face = (pts: THREE.Vector3[], along: THREE.Vector3) => {
    // u along the eave, v up the slope, measured from the first point
    const n = new THREE.Vector3().subVectors(pts[1], pts[0]).cross(new THREE.Vector3().subVectors(pts[2], pts[0])).normalize();
    const up = new THREE.Vector3().crossVectors(n, along).normalize().multiplyScalar(-1);
    if (up.y < 0) up.multiplyScalar(-1);
    for (let i = 1; i + 1 < pts.length; i++) for (const q of [pts[0], pts[i], pts[i + 1]]) { pos.push(q.x, q.y, q.z); const r = q.clone().sub(pts[0]); uv.push(r.dot(along), r.dot(up)); }
  };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), X = V(1, 0, 0), Z = V(0, 0, 1);
  face([V(-W, eave, D), V(W, eave, D), V(R, ridge, 0), V(-R, ridge, 0)], X);
  face([V(W, eave, -D), V(-W, eave, -D), V(-R, ridge, 0), V(R, ridge, 0)], X.clone().negate());
  if (hip) {
    face([V(W, eave, D), V(W, eave, -D), V(R, ridge, 0)], Z.clone().negate());
    face([V(-W, eave, -D), V(-W, eave, D), V(-R, ridge, 0)], Z);
  }
  const slopes = new THREE.BufferGeometry();
  slopes.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  slopes.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  slopes.computeVertexNormals();
  // fascia boards and a ridge cap
  const parts = [box(2 * W, 2.2, 0.8, 0, eave - 2, D), box(2 * W, 2.2, 0.8, 0, eave - 2, -D), box(2 * R + 1.5, 1.4, 2.2, 0, ridge - 0.6, 0)];
  if (hip) parts.push(box(0.8, 2.2, 2 * D, W, eave - 2, 0), box(0.8, 2.2, 2 * D, -W, eave - 2, 0));
  else {
    // barge boards along the gable edges
    const len = Math.hypot(D, ridge - eave), a = Math.atan2(ridge - eave, D);
    for (const sx of [-W, W]) for (const sz of [-1, 1]) {
      // from the eave at z = sz·D up to the ridge at z = 0
      const b = new THREE.BoxGeometry(0.8, 2.2, len).translate(0, 0, (-sz * len) / 2);
      b.rotateX(sz * a); b.translate(sx, eave, sz * D);
      parts.push(mmUv(b));
    }
  }
  return { slopes, trim: mergeGeometries(parts)! };
}

// ---- assembling an object from parts, then everything by material ----
type MatKey = string;
class Parts {
  readonly list: { geo: Geo; mat: MatKey }[] = [];
  add(mat: MatKey, ...geos: Geo[]) { for (const geo of geos) this.list.push({ geo, mat }); return this; }
}

/** A window: frame, a cross bar, glass set back a little, and a sill; centred at (u, v) on a wall facing +z at z = face. */
function windowOn(p: Parts, u: number, v: number, w: number, h: number, face: number, glass: MatKey, frame: MatKey, sill: MatKey) {
  p.add(frame, box(w + 1.6, h + 1.6, 0.5, u, v - h / 2 - 0.8, face + 0.25));
  p.add(glass, box(w, h, 0.4, u, v - h / 2, face + 0.45));
  p.add(frame, box(0.7, h, 0.5, u, v - h / 2, face + 0.75), box(w, 0.7, 0.5, u, v + h * 0.12, face + 0.75));
  p.add(sill, box(w + 2.4, 0.9, 1.6, u, v - h / 2 - 1.4, face + 0.8));
}
/** Rotate parts built against the +z wall onto another wall (0: +z, 1: +x, 2: -z, 3: -x). */
function onWall(build: (p: Parts) => void, side: number): Parts {
  const p = new Parts();
  build(p);
  const m = new THREE.Matrix4().makeRotationY((side * Math.PI) / 2);
  for (const q of p.list) q.geo.applyMatrix4(m);
  return p;
}
/** Window spots along a wall of length `len`, about `pitch` apart, leaving room for a door at u = door. */
function spots(len: number, pitch: number, door?: number, doorW = 0): number[] {
  const n = Math.max(1, Math.floor((len - 8) / pitch)), out: number[] = [];
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) * ((len - 8) / n) - (len - 8) / 2;
    if (door === undefined || Math.abs(u - door) > doorW / 2 + 7) out.push(u);
  }
  return out;
}

// ---- buildings ----
const WALLS = [
  { mat: 'brick', tint: 0xffffff }, { mat: 'plaster', tint: 0xf4efe2 }, { mat: 'plaster', tint: 0xe9d7a8 },
  { mat: 'brick', tint: 0xd9cfc4 }, { mat: 'plaster', tint: 0xdfe0dc }, { mat: 'plaster', tint: 0xe6c9b0 },
];
const ROOFS = [0xa5492f, 0x4a4d52, 0x8a3b2a, 0x5e4a3e, 0xb35a36];

interface Bld { parts: Parts; tints: Map<MatKey, number> }

function house(w: number, d: number, h: number, seed: number): Bld {
  const r = rand(seed * 31 + 5), p = new Parts(), tints = new Map<MatKey, number>();
  const look = WALLS[Math.floor(r() * WALLS.length)], roofTint = ROOFS[Math.floor(r() * ROOFS.length)], hip = r() < 0.35;
  const wallMat = `${look.mat}#${look.tint.toString(16)}`, roofMat = `tiles#${roofTint.toString(16)}`;
  tints.set(wallMat, look.tint); tints.set(roofMat, roofTint);
  const top = h * 0.6, rise = h - top, glass = `glass${seed % 4}`;
  // plinth reaching into the ground, walls, roof
  p.add('plinth', box(w + 1.2, 6.5, d + 1.2, 0, -12));
  p.add(wallMat, walls(w, d, -5, top - 0.6, hip ? 0 : rise));
  const rf = roof(w, d, top, rise, 5, hip);
  p.add(roofMat, rf.slopes); p.add('trim', rf.trim);
  // chimney through the roof
  const cx = (r() - 0.5) * w * 0.5, cz = (r() < 0.5 ? -1 : 1) * d * 0.18;
  p.add(look.mat === 'brick' ? wallMat : 'brick#ffffff', box(7, rise + 10, 7, cx, top, cz));
  tints.set('brick#ffffff', 0xffffff);
  p.add('plinth', box(8.4, 1.4, 8.4, cx, top + rise + 9, cz));
  // front: a door with a small step and canopy; windows on every wall, a small one in each gable
  const door = (r() - 0.5) * w * 0.35, frame = 'frame', sill = 'stone';
  const front = (q: Parts) => {
    q.add(`door${seed % 4}`, box(11, 21, 0.8, door, 0, d / 2 + 0.3));
    q.add(frame, box(13, 22.2, 0.5, door, 0, d / 2 + 0.1));
    q.add('stone', box(17, 1.6, 5, door, -1, d / 2 + 2.5));
    q.add(roofMat, box(17, 1, 6, door, 24, d / 2 + 3));
    for (const u of spots(w, 24, door, 13)) windowOn(q, u, 22, 10, 13, d / 2, glass, frame, sill);
  };
  front(p);
  const back = onWall((q) => { for (const u of spots(w, 24)) windowOn(q, u, 22, 10, 13, d / 2, glass, frame, sill); }, 2);
  const ends = [1, 3].map((side) => onWall((q) => {
    for (const u of spots(d, 26)) windowOn(q, u, 22, 10, 13, w / 2, glass, frame, sill);
    if (!hip) windowOn(q, 0, top + rise * 0.42, 7, 9, w / 2, glass, frame, sill);
  }, side));
  for (const q of [back, ...ends]) p.list.push(...q.list);
  return { parts: p, tints };
}

function shed(w: number, d: number, h: number, seed: number): Bld {
  const r = rand(seed * 17 + 3), p = new Parts(), tints = new Map<MatKey, number>();
  const tint = [0x8a5a3a, 0x7d3b2c, 0x6f7a62, 0x9b8a72][Math.floor(r() * 4)], wallMat = `planks#${tint.toString(16)}`;
  tints.set(wallMat, tint);
  const top = h * 0.66, rise = h - top;
  p.add('plinth', box(w + 1, 5, d + 1, 0, -9));
  p.add(wallMat, walls(w, d, -4, top - 0.6, rise));
  const rf = roof(w, d, top, rise, 3.5, false);
  p.add('felt', rf.slopes); p.add('trim', rf.trim);
  // double doors on the front with a dark gap; a small window at one end
  p.add(`door${seed % 4}`, box(20, 21, 0.6, 0, 0, d / 2 + 0.3));
  p.add('frame', box(0.6, 21, 0.4, 0, 0, d / 2 + 0.75), box(22, 1, 0.8, 0, 21, d / 2 + 0.4));
  p.list.push(...onWall((q) => windowOn(q, 0, 19, 8, 8, w / 2, `glass${seed % 4}`, 'frame', 'trim'), 1).list);
  return { parts: p, tints };
}

function station(w: number, d: number, h: number, seed: number): Bld {
  const p = new Parts(), tints = new Map<MatKey, number>([['brick#ffffff', 0xffffff], ['slate', 0x55595f]]);
  // the building stands at the back of the footprint; a canopy covers the front (-z) towards the platform
  const bd = d * 0.64, z0 = d / 2 - bd / 2, top = h * 0.62, rise = h - top, glass = `glass${seed % 4}`;
  const walled = new Parts();
  walled.add('plinth', box(w + 1.4, 9, bd + 1.4, 0, -14));
  walled.add('brick#ffffff', walls(w, bd, -5, top, 0));
  // light stone bands and corner quoins
  walled.add('stone', box(w + 1, 2, bd + 1, 0, 14), box(w + 1.2, 2.4, bd + 1.2, 0, top - 2.4));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) walled.add('stone', box(4, top - 2, 4, sx * (w / 2 - 1.6), -2, sz * (bd / 2 - 1.6)));
  const rf = roof(w, bd, top, rise, 5, true);
  walled.add('slate', rf.slopes); walled.add('trim', rf.trim);
  for (const sx of [-0.3, 0.3]) walled.add('brick#ffffff', box(8, rise + 8, 6, sx * w, top + 2, -bd * 0.12));
  // tall windows with stone lintels, big doors in the middle of both long sides
  const tall = (q: Parts, len: number, face: number, doors: boolean) => {
    if (doors) { q.add('door1', box(16, 28, 0.8, 0, 0, face + 0.3)); q.add('stone', box(20, 3, 1.4, 0, 28, face + 0.6)); }
    for (const u of spots(len, 22, doors ? 0 : undefined, 18)) { windowOn(q, u, 28, 10, 22, face, glass, 'frame', 'stone'); q.add('stone', box(13, 2.4, 1.2, u, 39.5, face + 0.6)); }
  };
  for (const side of [0, 2]) walled.list.push(...onWall((q) => tall(q, w, bd / 2, true), side).list);
  for (const side of [1, 3]) walled.list.push(...onWall((q) => tall(q, bd, w / 2, false), side).list);
  // a clock and a blank name board over the platform door
  walled.add('frame', box(40, 6, 0.8, -8, top - 10, -bd / 2 - 0.4));
  const clock = new THREE.CylinderGeometry(4, 4, 1, 20).rotateX(Math.PI / 2).translate(24, top - 7, -bd / 2 - 0.5);
  walled.add('clock', mmUv(clock));
  for (const q of walled.list) q.geo.translate(0, 0, z0);
  p.list.push(...walled.list);
  // the canopy over the platform side: cast columns with brackets, a shallow roof with a valance
  const cz = -d / 2 + (d - bd) / 2, cw = w - 16, ch = top - 15;
  for (let x = -cw / 2 + 6; x <= cw / 2 - 5; x += cw / Math.max(1, Math.round(cw / 55))) {
    p.add('iron', cyl(1.2, 1.5, ch, x, -2, -d / 2 + 6));
    p.add('iron', box(1, 1.2, d - bd - 6, x, ch - 6, cz + 1));
  }
  const slope = new THREE.BoxGeometry(cw + 6, 1.2, d - bd + 4).rotateX(-0.12).translate(0, ch + 1, cz);
  p.add('slate', mmUv(slope));
  p.add('trim', box(cw + 6, 3.5, 0.6, 0, ch - 3, -d / 2 - 1.4));
  p.add('lamp', box(cw - 20, 0.6, 1.6, 0, ch - 2, cz));
  // built with the canopy at -z; turned so it faces local +z, the track side of a platform at the same angle
  for (const q of p.list) q.geo.rotateY(Math.PI);
  return { parts: p, tints };
}

function warehouse(w: number, d: number, h: number, seed: number): Bld {
  const r = rand(seed * 13 + 1), p = new Parts();
  const metalTint = [0xb7bec4, 0x9aa79a, 0xb59a7e, 0x8f9aa3][Math.floor(r() * 4)], metal = `metal#${metalTint.toString(16)}`;
  const tints = new Map<MatKey, number>([[metal, metalTint], ['brick#ffffff', 0xffffff], ['roofmetal', 0x8d9297]]);
  // the shed at the back; a raised loading dock along the front
  const bd = d * 0.8, z0 = d / 2 - bd / 2, top = h * 0.72, rise = h - top;
  const b = new Parts();
  b.add('plinth', box(w + 1, 6, bd + 1, 0, -10));
  b.add('brick#ffffff', walls(w + 0.4, bd + 0.4, -5, 18, 0));
  b.add(metal, walls(w, bd, 18, top - 0.6, rise));
  const rf = roof(w, bd, top, rise, 3, false);
  b.add('roofmetal', rf.slopes); b.add('trim', rf.trim);
  // sliding doors with their rail, a strip of high windows
  const doors = w > 150 ? [-w / 4, w / 4] : [0];
  const fr = (q: Parts) => {
    for (const u of doors) { q.add('slide', box(34, 34, 0.8, u, 12, bd / 2 + 0.4)); q.add('iron', box(72, 1.2, 1.2, u + 8, 46.5, bd / 2 + 0.9)); q.add('frame', box(0.6, 34, 1, u, 12, bd / 2 + 0.9)); }
    for (const u of spots(w, 14)) if (!doors.some((x) => Math.abs(u - x) < 24)) windowOn(q, u, top - 7, 9, 6, bd / 2, `glass${(seed + 2) % 4}`, 'frame', 'trim');
  };
  b.list.push(...onWall(fr, 0).list, ...onWall((q) => { for (const u of spots(w, 14)) windowOn(q, u, top - 7, 9, 6, bd / 2, `glass${seed % 4}`, 'frame', 'trim'); }, 2).list);
  for (const q of b.list) q.geo.translate(0, 0, z0);
  p.list.push(...b.list);
  // concrete loading dock with steps at one end, and a few crates
  const dz = -d / 2 + (d - bd) / 2;
  p.add('concrete', box(w - 16, 18, d - bd, 0, -6, dz));
  for (let s = 0; s < 2; s++) p.add('concrete', box(4, 14 - s * 4, d - bd - 4, w / 2 - 6 + s * 4, -6, dz));
  for (let k = 0; k < 3; k++) p.add('crate', box(6 + r() * 3, 6 + r() * 3, 6 + r() * 3, (r() - 0.5) * w * 0.7, 12, dz + (r() - 0.5) * 8));
  // the loading dock faces local +z, like the platform edge and the station canopy
  for (const q of p.list) q.geo.rotateY(Math.PI);
  return { parts: p, tints };
}

function platform(len: number, d: number, kind: string): Bld {
  const p = new Parts(), tints = new Map<MatKey, number>();
  const end = kind === 'platform-end', ht = end ? 6 : 12;
  p.add('concrete', box(len, ht + 6, d, 0, -6));
  if (!end) {
    // edge stones with the white safety line towards the track (local +z, as snapPlatform turns it)
    p.add('stone', box(len, 1.2, 5, 0, ht - 0.6, d / 2 - 2.5));
    p.add('paint', box(len, 0.2, 1.2, 0, ht + 0.6, d / 2 - 7));
  }
  if (kind === 'platform-canopy') {
    for (let x = -len / 2 + 14; x <= len / 2 - 13; x += Math.max(40, (len - 28) / Math.max(1, Math.round((len - 28) / 60)))) {
      p.add('iron', cyl(1.4, 1.8, 58, x, ht, -4));
      p.add('iron', box(1.2, 1.4, d - 6, x, ht + 54, -2));
    }
    p.add('slate', mmUv(new THREE.BoxGeometry(len, 1.4, d + 10).rotateX(-0.1).translate(0, 72, 0)));
    p.add('trim', box(len, 3, 0.6, 0, 66, d / 2 + 4.7));
    p.add('lamp', box(len - 20, 0.8, 2.5, 0, 68.4, 0));
    // a bench and a lamp-post every few metres
    for (let x = -len / 2 + 40; x < len / 2 - 30; x += 70) { p.add('bench', box(14, 1, 4, x, ht + 4, -10), box(14, 4, 0.8, x, ht + 5, -12)); p.add('iron', box(0.8, 4, 3, x - 6, ht, -10), box(0.8, 4, 3, x + 6, ht, -10)); }
  }
  return { parts: p, tints };
}

// ---- trees ----
type Rgb = [number, number, number];
const toRgb = (hex: number): Rgb => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
/** A lumpy blob of leaves: an icosphere pushed in and out by noise, smooth-shaded. */
function blob(rx: number, ry: number, rz: number, seed: number, lump = 0.22, detail = 1): Geo {
  let g: Geo = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g);
  const p = g.getAttribute('position');
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
    const n = noise(x * 2.1 + seed, y * 2.1 + z * 1.3, seed) * 0.7 + noise(x * 4.3 - z, y * 4.3 + seed, seed + 1) * 0.3;
    const s = 1 + (n - 0.5) * 2 * lump;
    p.setXYZ(k, x * rx * s, y * ry * s, z * rz * s);
  }
  g.computeVertexNormals();
  return g;
}
/** Colour every vertex: darker low in the crown and towards the inside, lighter on top and at the tips. */
function shadeFoliage(g: Geo, base: Rgb, y0: number, y1: number, cx: number, cz: number, rOut: number, seed: number) {
  const p = g.getAttribute('position'), col = new Float32Array(p.count * 3), r = rand(seed);
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
    const up = Math.min(1, Math.max(0, (y - y0) / (y1 - y0))), out = Math.min(1, Math.hypot(x - cx, z - cz) / rOut);
    const s = 0.5 + 0.32 * up + 0.22 * out + (r() - 0.5) * 0.12, warm = (r() - 0.5) * 0.06;
    col.set([base[0] * s + warm, base[1] * s, base[2] * s - warm * 0.5], k * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
}
function paint(g: Geo, c: (y: number, k: number) => Rgb): Geo {
  const p = g.getAttribute('position'), col = new Float32Array(p.count * 3);
  for (let k = 0; k < p.count; k++) col.set(c(p.getY(k), k), k * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
/** Trunk or branch from a to b, tapering. */
function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, seg = 6): Geo {
  const len = a.distanceTo(b), g = new THREE.CylinderGeometry(r1, r0, len, seg, 4);
  g.deleteAttribute('uv');
  g.translate(0, len / 2, 0);
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())));
  g.translate(a.x, a.y, a.z);
  return g;
}
const BARK: Rgb = toRgb(0x5a4434);
interface TreeGeo { leaves: Geo; wood: Geo }
function tree(kind: string, w: number, h: number, seed: number): TreeGeo {
  const r = rand(seed * 7 + 11), R = w / 2, V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const leaves: Geo[] = [], wood: Geo[] = [];
  const barkOf = (g: Geo, tint: Rgb = BARK) => paint(g, () => { const s = 0.8 + r() * 0.35; return [tint[0] * s, tint[1] * s, tint[2] * s]; });
  if (kind === 'conifer') {
    // a straight trunk; tiers of drooping, ragged cones that get smaller to the top
    const base = h * 0.1, top = h, tiers = 7 + Math.floor(r() * 3), green = toRgb([0x2c5e3f, 0x2f5a38, 0x335f45, 0x274f38][Math.floor(r() * 4)]);
    wood.push(barkOf(limb(V(0, -4, 0), V(0, h * 0.9, 0), R * 0.09, R * 0.03)));
    for (let i = 0; i < tiers; i++) {
      const t = i / tiers, y = base + (top - base) * t * 0.92, rad = R * (1 - t * 0.88) * (0.9 + r() * 0.15), th = (top - base) / tiers * 1.9;
      let g: Geo = new THREE.ConeGeometry(rad, th, 14, 2);
      g.deleteAttribute('uv'); g.deleteAttribute('normal');
      g = mergeVertices(g);
      const p = g.getAttribute('position');
      for (let k = 0; k < p.count; k++) {
        const x = p.getX(k), yy = p.getY(k), z = p.getZ(k), out = Math.hypot(x, z) / rad;
        // the outer ring hangs down and is ragged
        const j = noise(Math.atan2(z, x) * 3 + i * 5, i, seed) - 0.5;
        p.setXYZ(k, x * (1 + j * 0.35), yy - out * out * th * 0.22 * (1 + j), z * (1 + j * 0.35));
      }
      g.translate(0, y + th / 2, 0);
      g.computeVertexNormals();
      shadeFoliage(g, green, y, y + th, 0, 0, rad, seed + i);
      leaves.push(g);
    }
  } else if (kind === 'poplar') {
    // Lombardy poplar: a tall narrow column of upright clumps
    const stem = h * 0.12, green = toRgb(0x4f7f3c);
    wood.push(barkOf(limb(V(0, -4, 0), V(0, h * 0.85, 0), R * 0.16, R * 0.05)));
    const n = 9;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), y = stem + (h - stem) * (0.08 + t * 0.8), rad = R * (0.55 + Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.05)) * 0.45);
      const a = r() * Math.PI * 2, off = rad * 0.25;
      const g = blob(rad * 0.8, (h - stem) / n * 1.4, rad * 0.8, seed + i, 0.25);
      g.translate(Math.cos(a) * off, y, Math.sin(a) * off);
      leaves.push(g);
    }
    for (const g of leaves) shadeFoliage(g, green, stem, h, 0, 0, R, seed);
  } else {
    // broadleaf, birch or shrub: a trunk forking into branches, crowned with clumps of leaves
    const birch = kind === 'birch', shrub = kind === 'shrub';
    const stem = shrub ? 0 : h * (birch ? 0.34 : 0.3), crownH = h - stem, cy = stem + crownH * 0.52;
    const green = toRgb(birch ? 0x7a9e47 : shrub ? [0x5f8f43, 0x6b8f3f, 0x4f7f3c][Math.floor(r() * 3)] : [0x4f7f3a, 0x5a8a3c, 0x46753a, 0x63883f][Math.floor(r() * 4)]);
    const barkTint: Rgb = birch ? [0.86, 0.85, 0.8] : BARK;
    if (shrub) wood.push(barkOf(limb(V(0, -4, 0), V(0, h * 0.3, 0), R * 0.08, R * 0.04, 5)));
    else {
      const lean = V((r() - 0.5) * R * 0.15, 0, (r() - 0.5) * R * 0.15), fork = V(lean.x, stem + crownH * 0.15, lean.z);
      const t = limb(V(0, -4, 0), fork, R * (birch ? 0.08 : 0.13), R * (birch ? 0.065 : 0.1), 7);
      // birch: white bark with dark bands
      wood.push(birch ? paint(t, (y) => (noise(y * 0.35, 0, seed) > 0.62 ? [0.18, 0.17, 0.16] : [0.88 + r() * 0.06, 0.87, 0.82])) : barkOf(t));
      const nb = 3 + Math.floor(r() * 3);
      for (let i = 0; i < nb; i++) {
        const a = (i / nb) * Math.PI * 2 + r(), tip = V(fork.x + Math.cos(a) * R * 0.45, cy + crownH * (0.05 + r() * 0.2), fork.z + Math.sin(a) * R * 0.45);
        wood.push(barkOf(limb(fork, tip, R * 0.07, R * 0.025, 5), barkTint));
      }
    }
    const n = shrub ? 4 + Math.floor(r() * 3) : birch ? 9 : 8 + Math.floor(r() * 4), ry = crownH / 2;
    // a core clump, then clumps around it on the crown's ellipsoid
    const core = blob(R * 0.62, ry * 0.68, R * 0.62, seed, 0.2);
    core.translate(0, cy, 0); leaves.push(core);
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, e = (r() * 1.6 - 0.6) * 0.9, cr = R * (birch ? 0.3 : 0.38) * (0.8 + r() * 0.4);
      const px = Math.cos(a) * Math.cos(e) * (R - cr) * 1.05, py = Math.sin(e) * (ry - cr * 0.8), pz = Math.sin(a) * Math.cos(e) * (R - cr) * 1.05;
      const g = blob(cr, cr * (birch ? 1.15 : 0.9), cr, seed + i * 3, birch ? 0.3 : 0.24);
      g.translate(px, cy + py, pz);
      leaves.push(g);
    }
    for (const g of leaves) shadeFoliage(g, green, stem, h, 0, 0, R, seed);
  }
  return { leaves: mergeGeometries(leaves)!, wood: mergeGeometries(wood)! };
}

// ---- the whole scene ----
/** Each scenery object, built and merged by material; standing on the ground. */
export function buildScenery(items: SceneryItem[], ground: (x: number, y: number) => number, look: SceneryLook): THREE.Group {
  const g = new THREE.Group();
  const buckets = new Map<MatKey, Geo[]>(), tints = new Map<MatKey, number>();
  const put = (mat: MatKey, geo: Geo) => { let b = buckets.get(mat); if (!b) buckets.set(mat, (b = [])); b.push(geo); };
  // tree shapes: a few of each kind, reused turned and scaled a little
  const treeCache = new Map<string, TreeGeo>();
  const treeOf = (kind: string, w: number, h: number, v: number) => {
    const key = `${kind}:${v}`;
    let t = treeCache.get(key);
    if (!t) treeCache.set(key, (t = tree(kind, w, h, v * 101 + kind.length * 13)));
    return t;
  };
  for (const it of items) {
    const k = kindOf(it.kind);
    if (!k) continue;
    const seed = Math.abs(it.id * 2654435761) >>> 0, r = rand(seed);
    const cx = it.x, cy = it.y, a = (it.rot * Math.PI) / 180, gz = ground(cx, cy);
    const m = new THREE.Matrix4().makeTranslation(cx, gz, -cy).multiply(new THREE.Matrix4().makeRotationY(a));
    if (k.group === 'tree') {
      const t = treeOf(k.id, k.w, k.height, seed % 5), s = 0.88 + r() * 0.24;
      const mt = new THREE.Matrix4().makeTranslation(cx, gz, -cy).multiply(new THREE.Matrix4().makeRotationY(r() * Math.PI * 2)).multiply(new THREE.Matrix4().makeScale(s, s * (0.92 + r() * 0.16), s));
      // a slightly different green for every tree
      const leaves = t.leaves.clone().applyMatrix4(mt), col = leaves.getAttribute('color'), f = [0.9 + r() * 0.2, 0.92 + r() * 0.16, 0.85 + r() * 0.2];
      for (let q = 0; q < col.count; q++) col.setXYZ(q, col.getX(q) * f[0], col.getY(q) * f[1], col.getZ(q) * f[2]);
      put('leaves', leaves); put('wood', t.wood.clone().applyMatrix4(mt));
      continue;
    }
    // on a slope a building sinks its plinth into the ground at the high corner
    const w = widthOf(it), corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => ground(cx + (Math.cos(a) * u * w) / 2 - (Math.sin(a) * v * k.d) / 2, cy + (Math.sin(a) * u * w) / 2 + (Math.cos(a) * v * k.d) / 2));
    const base = k.group === 'platform' ? gz : Math.max(gz, ...corners) - 1;
    m.setPosition(cx, base, -cy);
    const b = k.group === 'platform' ? platform(w, k.d, k.id) : k.id === 'house' ? house(w, k.d, k.height, seed) : k.id === 'shed' ? shed(w, k.d, k.height, seed) : k.id === 'station' ? station(w, k.d, k.height, seed) : k.id === 'warehouse' ? warehouse(w, k.d, k.height, seed) : house(w, k.d, k.height, seed);
    for (const [mk, tint] of b.tints) tints.set(mk, tint);
    for (const q of b.parts.list) put(q.mat, q.geo.applyMatrix4(m));
  }
  // one material per kind of surface
  const std = (p: THREE.MeshStandardMaterialParameters) => look.snowy(new THREE.MeshStandardMaterial({ roughness: 0.9, ...p }));
  const texMat = (cv: HTMLCanvasElement, mm: number, tint: number, extra: THREE.MeshStandardMaterialParameters = {}) => { const t = look.tex(cv, mm); return std({ map: t, bumpMap: t, bumpScale: 0.6, color: tint, ...extra }); };
  const matOf = (key: MatKey): THREE.Material => {
    const [name, hex] = key.split('#'), tint = tints.get(key) ?? (hex ? parseInt(hex, 16) : 0xffffff);
    if (name.startsWith('glass')) return look.glass[+name.slice(5) % look.glass.length];
    switch (name) {
      case 'leaves': return look.snowy(leafMaterial(look.tex(leafCanvas())));
      case 'wood': return std({ vertexColors: true, roughness: 1 });
      case 'brick': return texMat(brickCanvas(), TEX_MM.brick, tint);
      case 'plaster': return texMat(plasterCanvas(), TEX_MM.plaster, tint);
      case 'planks': return texMat(plankCanvas(), TEX_MM.planks, tint);
      case 'metal': return texMat(metalCanvas(), TEX_MM.metal, tint, { roughness: 0.6, metalness: 0.2 });
      case 'tiles': return texMat(tileCanvas(), TEX_MM.tiles, tint, { side: THREE.DoubleSide });
      case 'slate': return texMat(tileCanvas(), TEX_MM.tiles * 0.8, 0x5a5f66, { side: THREE.DoubleSide });
      case 'roofmetal': return texMat(metalCanvas(), TEX_MM.metal * 1.5, tint, { side: THREE.DoubleSide, roughness: 0.55, metalness: 0.25 });
      case 'felt': return texMat(feltCanvas(), TEX_MM.felt, 0xffffff, { side: THREE.DoubleSide });
      case 'concrete': return texMat(concreteCanvas(), TEX_MM.concrete, 0xd6d2c8);
      case 'plinth': return texMat(concreteCanvas(), TEX_MM.concrete / 2, 0x8a8580);
      case 'stone': return std({ color: 0xd9d1bf });
      case 'trim': return std({ color: 0x3d3a37, roughness: 0.8 });
      case 'frame': return std({ color: 0xf1efe8, roughness: 0.6 });
      case 'door0': case 'door1': case 'door2': case 'door3': return std({ color: [0x5b3a29, 0x2f4a3a, 0x7a2d24, 0x34495e][+name.slice(4)], roughness: 0.7 });
      case 'slide': return std({ color: 0x7b3428, roughness: 0.7 });
      case 'iron': return std({ color: 0x2f4a3a, roughness: 0.6, metalness: 0.3 });
      case 'clock': return std({ color: 0xf6f4ee, roughness: 0.5 });
      case 'paint': return std({ color: 0xf2f0ea, roughness: 0.6 });
      case 'bench': return std({ color: 0x8a5a3a, roughness: 0.8 });
      case 'crate': return texMat(plankCanvas(), TEX_MM.planks / 2, 0xb08a5a);
      case 'lamp': return look.lamp;
      default: return std({ color: tint });
    }
  };
  for (const [key, geos] of buckets) {
    const merged = mergeGeometries(geos.map((q) => (q.index ? q.toNonIndexed() : q)));
    for (const q of geos) q.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, matOf(key));
    mesh.castShadow = true; mesh.receiveShadow = true;
    g.add(mesh);
  }
  for (const t of treeCache.values()) { t.leaves.dispose(); t.wood.dispose(); }
  return g;
}
