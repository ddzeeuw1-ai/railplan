// 3D of what holds raised track up besides piers: embankments and walls, and the bridges where
// raised track crosses other track. World in mm (x right, y back, z up); three.js gets (x, z, -y).
import * as THREE from 'three';
import { brickCanvas, concreteCanvas, masonryCanvas, materialCanvas, MATERIAL_MM } from './ground.ts';
import { BANKS, type Bank, type BankRun, type Bridge } from './supports.ts';

type V3 = [number, number, number];
const T = (x: number, y: number, z: number): V3 => [x, z, -y];

const canvases = new Map<string, HTMLCanvasElement>();
const canvasOf = (bank: Bank | 'masonry'): [HTMLCanvasElement, number] => {
  const size = bank === 'grass' || bank === 'gravel' ? MATERIAL_MM : bank === 'brick' ? 48 : bank === 'concrete' ? 96 : 64;
  if (!canvases.has(bank)) {
    canvases.set(bank,
      bank === 'grass' ? materialCanvas(1, 2) : bank === 'gravel' ? materialCanvas(5, 2) :
      bank === 'brick' ? brickCanvas() : bank === 'concrete' ? concreteCanvas() : masonryCanvas());
  }
  return [canvases.get(bank)!, size];
};
function material(kind: Bank | 'masonry', aniso: number, wrap?: (m: THREE.MeshStandardMaterial) => THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const [cv, mm] = canvasOf(kind);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / mm, 1 / mm);
  const m = new THREE.MeshStandardMaterial({ map: t, bumpMap: t, bumpScale: kind === 'grass' || kind === 'gravel' ? 1.2 : 0.8, roughness: kind === 'concrete' ? 0.85 : 0.95, side: THREE.DoubleSide });
  return wrap ? wrap(m) : m;
}

/** One embankment run: two sloping sides, a top and closed ends; uv in mm. */
function bankGeometry(run: BankRun): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const pts = run.pts;
  const along = [0];
  for (let i = 1; i < pts.length; i++) along.push(along[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const at = (q: BankRun['pts'][number], lat: number, z: number) => T(q.x - lat * Math.sin(q.h), q.y + lat * Math.cos(q.h), z);
  // a strip between two lines across the run
  const strip = (a: (i: number) => [V3, number], b: (i: number) => [V3, number]) => {
    const base = pos.length / 3;
    pts.forEach((_, i) => {
      const [pa, va] = a(i), [pb, vb] = b(i);
      pos.push(...pa, ...pb); uv.push(along[i], va, along[i], vb);
    });
    for (let i = 0; i < pts.length - 1; i++) { const k = base + i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  };
  const top = (i: number) => pts[i].z - 0.3, foot = -0.5;
  const slant = (i: number, w: number) => Math.hypot(w - pts[i].top, top(i) - foot);
  strip((i) => [at(pts[i], pts[i].left, foot), slant(i, pts[i].left)], (i) => [at(pts[i], pts[i].top, top(i)), 0]);
  strip((i) => [at(pts[i], pts[i].top, top(i)), pts[i].top], (i) => [at(pts[i], -pts[i].top, top(i)), -pts[i].top]);
  strip((i) => [at(pts[i], -pts[i].top, top(i)), 0], (i) => [at(pts[i], -pts[i].right, foot), slant(i, pts[i].right)]);
  // closed ends
  for (const i of [0, pts.length - 1]) {
    const q = pts[i], base = pos.length / 3;
    for (const [lat, z] of [[q.left, foot], [q.top, top(i)], [-q.top, top(i)], [-q.right, foot]] as [number, number][]) { pos.push(...at(q, lat, z)); uv.push(lat, z); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** All embankments, one mesh per surface. `wrap` lets the caller add snow and rain to grass and gravel. */
export function buildBanks(runs: BankRun[], aniso = 4, wrap?: (m: THREE.MeshStandardMaterial) => THREE.MeshStandardMaterial): THREE.Group {
  const g = new THREE.Group();
  const kinds = new Set(runs.map((r) => r.bank));
  for (const kind of kinds) {
    const mat = material(kind, aniso, kind === 'grass' || kind === 'gravel' ? wrap : undefined);
    for (const run of runs.filter((r) => r.bank === kind)) {
      const m = new THREE.Mesh(bankGeometry(run), mat);
      m.castShadow = true; m.receiveShadow = true;
      g.add(m);
    }
  }
  return g;
}
export const bankNames = BANKS;

// ---- bridges ----

/** A bridge's own frame: `p(t, lat, up)` with t along the span (0..L), lat to the left, up from the deck top. */
function frame(b: Bridge) {
  const dx = b.x1 - b.x0, dy = b.y1 - b.y0, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
  const zAt = (t: number) => b.z0 + ((b.z1 - b.z0) * t) / L;
  const p = (t: number, lat: number, up: number): V3 => T(b.x0 + ux * t - uy * lat, b.y0 + uy * t + ux * lat, zAt(t) + up);
  return { L, p, zAt, heading: Math.atan2(uy, ux) };
}

/** A straight bar with a rectangular section between two points; `w` across (horizontal), `h` the other way. */
function bar(out: number[], a: V3, b: V3, w: number, h = w) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  if (d.lengthSq() < 1e-6) return;
  d.normalize();
  const up = Math.abs(d.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const s = new THREE.Vector3().crossVectors(d, up).normalize().multiplyScalar(w / 2);
  const v = new THREE.Vector3().crossVectors(s, d).normalize().multiplyScalar(h / 2);
  const c = (o: V3, i: number, j: number): V3 => [o[0] + s.x * i + v.x * j, o[1] + s.y * i + v.y * j, o[2] + s.z * i + v.z * j];
  const ring = (o: V3) => [c(o, -1, -1), c(o, 1, -1), c(o, 1, 1), c(o, -1, 1)];
  const A = ring(a), B = ring(b);
  for (let k = 0; k < 4; k++) { const n = (k + 1) % 4; out.push(...A[k], ...B[k], ...A[n], ...A[n], ...B[k], ...B[n]); }
  out.push(...A[0], ...A[1], ...A[2], ...A[0], ...A[2], ...A[3], ...B[0], ...B[2], ...B[1], ...B[0], ...B[3], ...B[2]);
}
/** A box given by its eight corners (bottom four then top four, counter-clockwise from above). */
function block(out: number[], c: V3[]) {
  const f = (a: number, b: number, d: number, e: number) => out.push(...c[a], ...c[b], ...c[d], ...c[a], ...c[d], ...c[e]);
  f(0, 1, 2, 3); f(4, 7, 6, 5); f(0, 4, 5, 1); f(1, 5, 6, 2); f(2, 6, 7, 3); f(3, 7, 4, 0);
}

/** Triangles as a mesh; uv in mm, projected per triangle onto the plane it faces most (for masonry). */
function flatMesh(pos: number[], mat: THREE.Material) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const uv = new Float32Array((pos.length / 3) * 2);
  for (let k = 0; k < pos.length; k += 9) {
    const ax = pos[k + 3] - pos[k], ay = pos[k + 4] - pos[k + 1], az = pos[k + 5] - pos[k + 2];
    const bx = pos[k + 6] - pos[k], by = pos[k + 7] - pos[k + 1], bz = pos[k + 8] - pos[k + 2];
    const nx = Math.abs(ay * bz - az * by), ny = Math.abs(az * bx - ax * bz), nz = Math.abs(ax * by - ay * bx);
    for (let v = 0; v < 3; v++) {
      const x = pos[k + v * 3], y = pos[k + v * 3 + 1], z = pos[k + v * 3 + 2], o = (k / 3 + v) * 2;
      // walls get height as v, so courses of stone run level
      if (ny >= nx && ny >= nz) { uv[o] = x; uv[o + 1] = z; } else if (nx >= nz) { uv[o] = z; uv[o + 1] = y; } else { uv[o] = x; uv[o + 1] = y; }
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

/** Abutments: a block of masonry at each end, from the table up to under the deck. */
function abutments(out: number[], b: Bridge, half: number, deck: number) {
  const { L, p, zAt } = frame(b);
  for (const t0 of [-10, L - 4]) {
    const t1 = t0 + 14, base = (t: number) => -zAt(t) - 0.5;
    block(out, [p(t0, -half, base(t0)), p(t1, -half, base(t1)), p(t1, half, base(t1)), p(t0, half, base(t0)), p(t0, -half, -deck), p(t1, -half, -deck), p(t1, half, -deck), p(t0, half, -deck)]);
  }
}

/** The deck slab under the track across the span. */
function slab(out: number[], b: Bridge, half: number, depth: number) {
  const { L, p } = frame(b);
  block(out, [p(-4, -half, -depth), p(L + 4, -half, -depth), p(L + 4, half, -depth), p(-4, half, -depth), p(-4, -half, -0.4), p(L + 4, -half, -0.4), p(L + 4, half, -0.4), p(-4, half, -0.4)]);
}

/** One bridge as a group of meshes, in the model chosen for it. */
function buildBridge(b: Bridge, mats: { steel: THREE.Material; stone: THREE.Material; deck: THREE.Material }): THREE.Group {
  const g = new THREE.Group();
  const { L, p } = frame(b);
  const steel: number[] = [], stone: number[] = [], deck: number[] = [];
  const half = b.width / 2, side = half + 2, big = b.width > 60 ? 1.6 : 1;
  const deckDepth = 10;
  if (b.model !== 'arch') { slab(deck, b, half + 3, deckDepth); abutments(stone, b, half + 6, deckDepth); }
  switch (b.model) {
    case 'girder': {
      // two plate girders beside the track, deeper than the deck, with stiffeners
      for (const s of [-1, 1]) {
        const lat = s * side, lo = -16, hi = 10 * big;
        block(steel, [p(-2, lat - 1.2, lo), p(L + 2, lat - 1.2, lo), p(L + 2, lat + 1.2, lo), p(-2, lat + 1.2, lo), p(-2, lat - 1.2, hi), p(L + 2, lat - 1.2, hi), p(L + 2, lat + 1.2, hi), p(-2, lat + 1.2, hi)]);
        bar(steel, p(-2, lat, hi), p(L + 2, lat, hi), 4.5, 1.4); // top flange
        for (let t = 0; t <= L; t += 12) bar(steel, p(t, lat + s * 1.4, lo), p(t, lat + s * 1.4, hi), 1.2, 1.2);
      }
      break;
    }
    case 'truss': {
      // Warren through truss: chords, diagonals in a zigzag, cross bracing overhead
      const H = 70 * big, n = Math.max(3, Math.round(L / 32)), pp = L / n;
      for (const s of [-1, 1]) {
        const lat = s * (side + 1);
        bar(steel, p(0, lat, 0), p(L, lat, 0), 2.6, 4);
        bar(steel, p(pp / 2, lat, H), p(L - pp / 2, lat, H), 3, 3);
        for (let i = 0; i < n; i++) {
          bar(steel, p(i * pp, lat, 0), p((i + 0.5) * pp, lat, H), 2, 2);
          bar(steel, p((i + 0.5) * pp, lat, H), p((i + 1) * pp, lat, 0), 2, 2);
        }
      }
      for (let i = 0; i < n; i++) bar(steel, p((i + 0.5) * pp, -side - 1, H), p((i + 0.5) * pp, side + 1, H), 1.6, 1.6);
      for (let i = 0; i < n - 1; i++) {
        bar(steel, p((i + 0.5) * pp, -side - 1, H), p((i + 1.5) * pp, side + 1, H), 1, 1);
        bar(steel, p((i + 0.5) * pp, side + 1, H), p((i + 1.5) * pp, -side - 1, H), 1, 1);
      }
      break;
    }
    case 'lattice': {
      // a low lattice girder each side: two chords with diagonals crossing both ways, posts at the ends
      const H = 26 * big, n = Math.max(4, Math.round(L / 12)), pp = L / n;
      for (const s of [-1, 1]) {
        const lat = s * (side + 1);
        bar(steel, p(0, lat, -2), p(L, lat, -2), 2.4, 4);
        bar(steel, p(0, lat, H), p(L, lat, H), 3.5, 2.4);
        for (let i = 0; i < n; i++) {
          bar(steel, p(i * pp, lat, -2), p((i + 1) * pp, lat, H), 0.9, 0.9);
          bar(steel, p((i + 1) * pp, lat, -2), p(i * pp, lat, H), 0.9, 0.9);
        }
        for (const t of [0, L]) bar(steel, p(t, lat, -2), p(t, lat, H), 3, 3);
      }
      break;
    }
    case 'bowstring': {
      // a tied arch each side: a curved rib from end to end, the deck hung from it on hangers
      const H = Math.min(90 * big, 26 + L * 0.2), n = 20;
      const rise = (t: number) => (4 * H * t * (L - t)) / (L * L);
      for (const s of [-1, 1]) {
        const lat = s * (side + 1);
        bar(steel, p(0, lat, 0), p(L, lat, 0), 2.6, 4);
        for (let i = 0; i < n; i++) { const a = (i * L) / n, c = ((i + 1) * L) / n; bar(steel, p(a, lat, rise(a)), p(c, lat, rise(c)), 3.2, 3.2); }
        const hangers = Math.max(3, Math.round(L / 20));
        for (let i = 1; i < hangers; i++) { const t = (i * L) / hangers; bar(steel, p(t, lat, 0), p(t, lat, rise(t)), 0.8, 0.8); }
      }
      // wind bracing across the crown, only where the arch is high enough to clear a train
      for (let i = 1; i < 8; i++) { const t = (i * L) / 8; if (rise(t) > 64 * big) bar(steel, p(t, -side - 1, rise(t)), p(t, side + 1, rise(t)), 1.4, 1.4); }
      break;
    }
    case 'arch': {
      // a stone arch: a solid wall under the deck with a round-topped opening over the lower track
      // the opening is as high as the deck allows: a round arch on upright sides, or a flatter one when low
      const pier = 10, w = Math.max(20, L - 2 * pier), r = w / 2;
      const zMin = Math.min(b.z0, b.z1), top = Math.max(b.under + 20, zMin - 9 - 5);
      const spring = Math.max(b.under, top - r), yr = Math.max(8, top - spring);
      const shape = new THREE.Shape();
      shape.moveTo(-10, 0); shape.lineTo(pier, 0); shape.lineTo(pier, spring);
      for (let k = 0; k <= 24; k++) { const a = Math.PI - (k * Math.PI) / 24; shape.lineTo(L / 2 + r * Math.cos(a), spring + yr * Math.sin(a)); }
      shape.lineTo(L - pier, 0); shape.lineTo(L + 10, 0); shape.lineTo(L + 10, b.z1 - 0.4); shape.lineTo(-10, b.z0 - 0.4); shape.closePath();
      const width = 2 * (half + 4);
      const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, curveSegments: 4 });
      // shape x along the span, shape y up (world height), extrusion across
      const { heading } = frame(b);
      const m = new THREE.Matrix4().makeBasis(
        new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading)),
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading)),
      );
      m.setPosition(b.x0 - Math.sin(heading) * (width / 2), 0, -(b.y0 + Math.cos(heading) * (width / 2)));
      geo.applyMatrix4(m);
      const body = new THREE.Mesh(geo, mats.stone);
      body.castShadow = true; body.receiveShadow = true;
      g.add(body);
      // parapets
      for (const s of [-1, 1]) {
        const lat = s * (half + 2);
        block(stone, [p(-10, lat - 2, -0.4), p(L + 10, lat - 2, -0.4), p(L + 10, lat + 2, -0.4), p(-10, lat + 2, -0.4), p(-10, lat - 2, 10), p(L + 10, lat - 2, 10), p(L + 10, lat + 2, 10), p(-10, lat + 2, 10)]);
      }
      break;
    }
  }
  if (steel.length) g.add(flatMesh(steel, mats.steel));
  if (stone.length) g.add(flatMesh(stone, mats.stone));
  if (deck.length) g.add(flatMesh(deck, mats.deck));
  return g;
}

/** All bridges over lower track. */
export function buildBridges(bridges: Bridge[], aniso = 4): THREE.Group {
  const g = new THREE.Group();
  if (!bridges.length) return g;
  const stone = material('masonry', aniso);
  stone.color.set(0xd9d2c4);
  const mats = {
    steel: new THREE.MeshStandardMaterial({ color: 0x46524e, roughness: 0.55, metalness: 0.35, side: THREE.DoubleSide }),
    stone,
    deck: new THREE.MeshStandardMaterial({ color: 0x6d6a64, roughness: 0.9, side: THREE.DoubleSide }),
  };
  for (const b of bridges) g.add(buildBridge(b, mats));
  return g;
}
