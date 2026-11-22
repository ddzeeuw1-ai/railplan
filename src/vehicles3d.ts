// Rolling stock in 3D: every vehicle built from its look (steam, diesel, electric, coach,
// double-deck, freight) at true length, with bogies that turn on curves, buffers and couplers,
// and lamps that light up at the front and back of a train.
// Local axes: +x is the front, y is up from the rail top, z across; bodies are 33 mm wide
// (2.9 m in H0).
import * as THREE from 'three';
import { db216Side, dbDoubleSide, glowOf, icrSide, ns1600Nose, ns1600Side } from './livery.ts';
import type { Look } from './trains.ts';

// ---- materials ----
const mats = new Map<string, THREE.MeshStandardMaterial>();
const mat = (c: string, rough = 0.55, metal = 0) => {
  const k = `${c}|${rough}|${metal}`;
  if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color: new THREE.Color(c), roughness: rough, metalness: metal }));
  return mats.get(k)!;
};
const unit = new THREE.BoxGeometry(1, 1, 1);
const cylX = new THREE.CylinderGeometry(1, 1, 1, 18).rotateZ(Math.PI / 2); // axis along x
const cylZ = new THREE.CylinderGeometry(1, 1, 1, 16).rotateX(Math.PI / 2); // axis along z (wheels)
const cylY = new THREE.CylinderGeometry(1, 1, 1, 14);
const GLASS = '#1d2730', DARK = '#26282b', METAL = '#3b3e42';
// ---- lit interiors: windows glow at night, a good deal fainter than the lamps ----
const WARM = 0xffd49a;
const lit = new Map<THREE.MeshStandardMaterial, number>(); // material → how strongly it glows at full night
let litLevel = 0;
function glowing<T extends THREE.MeshStandardMaterial>(m: T, strength: number): T {
  m.emissive = m.emissive.getHex() ? m.emissive : new THREE.Color(WARM);
  m.emissiveIntensity = litLevel * strength;
  lit.set(m, strength);
  m.addEventListener('dispose', () => { if (!shared.has(m)) lit.delete(m); });
  return m;
}
const shared = new Set<THREE.Material>();
const sharedGlowing = (m: THREE.MeshStandardMaterial, strength: number) => { shared.add(m); return glowing(m, strength); };
const glassMat = sharedGlowing(new THREE.MeshStandardMaterial({ color: 0x1b252d, roughness: 0.1, metalness: 0.6 }), 0.14); // the driver's cab
const saloon = sharedGlowing(new THREE.MeshStandardMaterial({ color: 0x1d2730, roughness: 0.15, metalness: 0.4 }), 0.42); // passenger windows
const cabWin = sharedGlowing(new THREE.MeshStandardMaterial({ color: 0x1d2730, roughness: 0.15, metalness: 0.4 }), 0.25); // cab side windows

// ---- lamps: shared materials, switched per lamp; brightness follows the time of day ----
const LAMP = {
  whiteOff: new THREE.MeshStandardMaterial({ color: 0xcfcab9, roughness: 0.25, metalness: 0.3 }),
  whiteOn: new THREE.MeshStandardMaterial({ color: 0xfff6dc, emissive: 0xfff1c8, emissiveIntensity: 1 }),
  redOff: new THREE.MeshStandardMaterial({ color: 0x5c1612, roughness: 0.3, metalness: 0.2 }),
  redOn: new THREE.MeshStandardMaterial({ color: 0xff4a36, emissive: 0xff2412, emissiveIntensity: 1 }),
};
let glowTex: THREE.Texture | null = null;
const glow = () => {
  if (glowTex) return glowTex;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const c = cv.getContext('2d')!, g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,255,255,.75)'); g.addColorStop(0.5, 'rgba(255,255,255,.18)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  return (glowTex = new THREE.CanvasTexture(cv));
};
const GLOW = {
  white: new THREE.SpriteMaterial({ color: 0xfff1d0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
  red: new THREE.SpriteMaterial({ color: 0xff3020, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
};
/** 0 by day, 1 at night: how strongly lit lamps glow. */
export function setLampLevel(level: number) {
  litLevel = level;
  for (const [m, k] of lit) m.emissiveIntensity = level * k;
  LAMP.whiteOn.emissiveIntensity = 0.9 + 1.6 * level;
  LAMP.redOn.emissiveIntensity = 0.8 + 1.2 * level;
  for (const m of [GLOW.white, GLOW.red]) { m.map = glow(); m.opacity = 0.12 + 0.88 * level; m.needsUpdate = true; }
}
setLampLevel(0);

type End = 1 | -1;
interface Lamp { mesh: THREE.Mesh; kind: 'white' | 'red'; sprite: THREE.Sprite }
interface Parts { lamps: Record<string, Lamp[]>; bogies: THREE.Object3D[]; front: THREE.Vector3 }
const parts = (g: THREE.Object3D) => g.userData as Parts;
export type EndLight = 'head' | 'tail' | 'off';

/** Lights one end of a vehicle: head (white), tail (red) or nothing. */
export function setLamps(g: THREE.Object3D, s: { front: EndLight; rear: EndLight }) {
  for (const [end, want] of [['1', s.front], ['-1', s.rear]] as const)
    for (const l of parts(g).lamps?.[end] ?? []) {
      const on = (want === 'head' && l.kind === 'white') || (want === 'tail' && l.kind === 'red');
      l.mesh.material = on ? (l.kind === 'white' ? LAMP.whiteOn : LAMP.redOn) : (l.kind === 'white' ? LAMP.whiteOff : LAMP.redOff);
      l.sprite.visible = on;
    }
}
/** Turns the bogies to follow the track: `turn` is how many degrees the track bends between the pivots, `span` mm apart. */
export function setBogies(g: THREE.Object3D, turn: number, span: number) {
  for (const b of parts(g).bogies ?? []) b.rotation.y = ((turn * b.position.x) / span) * (Math.PI / 180);
}
/** Where the front headlights sit, in the vehicle's own axes (for the light they cast at night). */
export const frontOf = (g: THREE.Object3D) => parts(g).front;

export function buildVehicle(len: number, look: Look): THREE.Group {
  const g = new THREE.Group(), W = 33, half = len / 2;
  const P: Parts = { lamps: { '1': [], '-1': [] }, bogies: [], front: new THREE.Vector3(half, 14, 0) };
  g.userData = P;
  const put = (m: THREE.Mesh, parent: THREE.Object3D = g) => { m.castShadow = true; parent.add(m); return m; };
  const box = (l: number, h: number, w: number, c: string | THREE.Material, x: number, y: number, z = 0, parent: THREE.Object3D = g) => {
    const m = new THREE.Mesh(unit, typeof c === 'string' ? mat(c) : c);
    m.scale.set(l, h, w); m.position.set(x, y + h / 2, z); return put(m, parent);
  };
  const cyl = (geo: THREE.BufferGeometry, r: number, l: number, c: string | THREE.Material, x: number, y: number, z = 0, sy = 1, parent: THREE.Object3D = g) => {
    const m = new THREE.Mesh(geo, typeof c === 'string' ? mat(c, 0.5) : c);
    if (geo === cylX) m.scale.set(l, r * sy, r); else if (geo === cylY) m.scale.set(r, l, r); else m.scale.set(r, r * sy, l);
    m.position.set(x, y, z); return put(m, parent);
  };
  const wheelSet = (x: number, r: number, c = METAL, parent: THREE.Object3D = g) => {
    for (const z of [-12.5, 12.5]) { cyl(cylZ, r, 2.2, c, x, r, z, 1, parent); cyl(cylZ, r * 0.45, 2.6, '#8a8d90', x, r, z * 1.02, 1, parent); }
    cyl(cylZ, 0.9, 25, METAL, x, r, 0, 1, parent);
  };
  /** A bogie that turns on its pivot: frame, springs, two wheelsets. */
  const bogie = (x: number, wheelbase = 20, r = 5.2, colour = DARK) => {
    const b = new THREE.Group(); b.position.set(x, 0, 0); g.add(b); P.bogies.push(b);
    for (const z of [-13.8, 13.8]) {
      box(wheelbase + 12, 3.2, 1.6, colour, 0, r - 1.2, z, b);
      for (const s of [-1, 1]) cyl(cylY, 1.5, 3, '#4b4f53', s * wheelbase / 2, r + 2.2, z, 1, b);
    }
    box(5, 2.5, 26, colour, 0, r + 1.2, 0, b);
    wheelSet(-wheelbase / 2, r, METAL, b); wheelSet(wheelbase / 2, r, METAL, b);
    return b;
  };
  /** A lamp lens facing out of one end; registered so the view can switch it. */
  const lamp = (end: End, x: number, y: number, z: number, kind: 'white' | 'red', r = 1.25) => {
    const m = new THREE.Mesh(cylX, kind === 'white' ? LAMP.whiteOff : LAMP.redOff);
    m.scale.set(1, r, r); m.position.set(end * x, y, z);
    const s = new THREE.Sprite(GLOW[kind]); s.scale.setScalar(kind === 'white' ? 10 : 6.5); s.position.set(end * (x + 3.2), y, z); s.visible = false;
    g.add(m, s); P.lamps[String(end)].push({ mesh: m, kind, sprite: s });
  };
  /** The usual set at a driving end: two low lamps with a red one inside each, and one high up. */
  const cabLamps = (end: End, x: number, low: number, high: number, spread = 11) => {
    for (const z of [-spread, spread]) { lamp(end, x, low, z, 'white'); lamp(end, x, low, z - Math.sign(z) * 3.2, 'red', 1); }
    lamp(end, x, high, 0, 'white', 1.1);
    if (end === 1) P.front.set(x, low, 0);
  };
  /** Buffer beam, two buffers and a coupler at each end. */
  const endGear = (beamX: number, y = 6, colour = DARK, ends: End[] = [1, -1]) => {
    for (const e of ends) {
      box(2.2, 4.5, W - 4, colour, e * (beamX - 1.1), y);
      for (const z of [-10.5, 10.5]) { cyl(cylX, 1.6, 3.6, METAL, e * (beamX + 1.6), y + 2.6, z); cyl(cylX, 2.4, 0.6, '#5a5e62', e * (beamX + 3.4), y + 2.6, z); }
      box(4.5, 1.6, 2.6, '#2b2d30', e * (beamX + 2.1), y + 1.2, 0);
    }
  };
  /** Tail lamps of a coach: small red lamps at both ends. */
  const coachLamps = (x: number, y: number) => { for (const e of [1, -1] as End[]) for (const z of [-11, 11]) lamp(e, x, y, z, 'red', 0.9); };
  const quad = (pts: number[][], m: THREE.Material, parent: THREE.Object3D = g) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]); geo.computeVertexNormals();
    const q = new THREE.Mesh(geo, m); parent.add(q); return q;
  };
  /** A body from its side silhouette (x, y) extruded across the width, with the livery on both sides. */
  const shell = (outline: number[][], wall: THREE.Material, side: THREE.Texture | null, y0: number, h: number, w = W) => {
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
    const m = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: true, bevelThickness: 0.6, bevelSize: 0.6, bevelSegments: 2 }), [wall, wall]);
    m.position.z = -w / 2; put(m);
    if (side) {
      const t = side.clone(); t.repeat.set(1 / len, 1 / h); t.offset.set(half / len, -y0 / h); t.needsUpdate = true;
      const sm = new THREE.MeshStandardMaterial({ map: t, roughness: 0.42 });
      const gl = glowOf(side);
      if (gl) { const e = gl.clone(); e.repeat.copy(t.repeat); e.offset.copy(t.offset); e.needsUpdate = true; sm.emissiveMap = e; sm.emissive = new THREE.Color(0xffffff); glowing(sm, 0.45); }
      for (const k of [1, -1]) {
        const d = new THREE.Mesh(new THREE.ShapeGeometry(shape), sm);
        d.position.z = k * (w / 2 + 0.62); if (k < 0) d.rotation.y = Math.PI;
        g.add(d);
      }
    }
    return m;
  };
  const roofArc = (l: number, y: number, rise: number, c: string | THREE.Material, w = W, x = 0) => cyl(cylX, w / 2, l, c, x, y, 0, (rise * 2) / w);
  const pantograph = (x: number, y: number, up: boolean, facing: End, parent: THREE.Object3D = g) => {
    const metal = mat(METAL, 0.5, 0.4);
    const base = new THREE.Mesh(unit, metal); base.scale.set(10, 1.6, 14); base.position.set(x, y + 0.8, 0); put(base, parent);
    for (const z of [-5, 5]) cyl(cylY, 1.2, 2.2, '#c8c2b0', x, y - 0.5, z, 1, parent); // insulators
    const knee = up ? 15 : 7, rise = up ? 15 : 3, f = facing;
    const arm = (x0: number, y0: number, x1: number, y1: number, t = 1) => {
      const m = new THREE.Mesh(unit, metal), l = Math.hypot(x1 - x0, y1 - y0);
      m.scale.set(l, t, t); m.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0); m.rotation.z = Math.atan2(y1 - y0, x1 - x0); put(m, parent);
    };
    arm(x + f * 3, y + 1.6, x - f * knee, y + 1.6 + rise * 0.55, 1.4);
    arm(x - f * knee, y + 1.6 + rise * 0.55, x + f * 2, y + 1.6 + rise, 1);
    const head = new THREE.Mesh(unit, metal); head.scale.set(2, 0.9, 24); head.position.set(x + f * 2, y + 1.6 + rise + 0.5, 0); put(head, parent);
  };
  const lower = look.lower ?? DARK, roof = look.roof ?? '#6b6e70', body = look.body;
  const floor = 11;
  if (look.style.startsWith('lego')) { buildLego(); return g; }

  /**
   * A LEGO train, as built from bricks: 6 studs (48 mm) wide on a train base, small black wheels
   * in bogies, a body of bricks with a dark window band, and studs on the roof.
   */
  function buildLego() {
    const LW = 48, base = 9, plate = 3.2, end = half - 3;
    const glass = new THREE.MeshStandardMaterial({ color: 0x1b2a34, roughness: 0.15, metalness: 0.2 });
    const ABS = (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.35 });
    const legoWheels = (x: number, r = 5.6, n = 2, gap = 16) => {
      const b = new THREE.Group(); b.position.set(x, 0, 0); g.add(b); P.bogies.push(b);
      for (let i = 0; i < n; i++) {
        const ax = (i - (n - 1) / 2) * gap;
        for (const z of [-18.75, 18.75]) cyl(cylZ, r, 3, '#1b1b1b', ax, r, z, 1, b);
        cyl(cylZ, 1, 40, '#9a9c97', ax, r, 0, 1, b);
      }
      box(n * gap + 8, 3.2, 30, '#1b1b1b', 0, r + 1, 0, b);
    };
    /** studs on top of a surface, one every 8 mm */
    const studs = (x0: number, x1: number, y: number, w: number, c: string) => {
      const nx = Math.max(1, Math.floor((x1 - x0) / 8)), nz = Math.max(1, Math.floor(w / 8));
      const geo = new THREE.CylinderGeometry(2.4, 2.4, 1.7, 12);
      const inst = new THREE.InstancedMesh(geo, ABS(c), nx * nz);
      const m = new THREE.Matrix4();
      let i = 0;
      for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) { m.makeTranslation(x0 + 4 + a * 8, y + 0.85, -w / 2 + 4 + b * 8); inst.setMatrixAt(i++, m); }
      inst.castShadow = true; g.add(inst);
    };
    const buffers = () => { for (const e of [1, -1]) box(4, 6.4, 16, '#1b1b1b', e * (end + 1), base); };
    // the train base: a long dark plate over the bogies
    box(len - 6, plate, LW, lower, 0, base);
    buffers();
    const top = base + plate;
    switch (look.style) {
      case 'lego-steam': {
        // boiler on a red frame, three big driving wheels a side, cab at the back
        for (const d of [-0.05, 0.12, 0.29]) for (const z of [-18.75, 18.75]) cyl(cylZ, 10, 3, lower, d * len, 10, z);
        legoWheels(half - 34, 5.6, 2, 14);
        const bx = 0.12 * len, bl = len * 0.6;
        cyl(cylX, 17, bl, ABS(body), bx, top + 20, 0);
        cyl(cylX, 17.5, 10, '#1b1b1b', bx + bl / 2 - 5, top + 20, 0); // smokebox
        cyl(cylY, 5, 16, '#1b1b1b', bx + bl / 2 - 12, top + 40, 0); // chimney
        cyl(cylY, 6, 9, ABS(body), bx - 10, top + 38, 0); // dome
        const cx = -half + 40;
        box(56, 52, LW, ABS(body), cx, top);
        box(30, 16, LW + 0.4, glass, cx + 6, top + 24);
        box(64, plate, LW + 6, ABS(roof), cx, top + 52);
        cabLamps(1, half - 2, top + 8, top + 30, 12);
        for (const z of [-11, 11]) lamp(-1, half - 2, top + 8, z, 'red', 1.2);
        studs(cx - 28, cx + 28, top + 52 + plate, LW, roof);
        break;
      }
      case 'lego-tender': {
        legoWheels(-half + 28, 5.6, 2, 14); legoWheels(half - 28, 5.6, 2, 14);
        box(len - 10, 30, LW, ABS(body), 0, top);
        box(len - 24, 6, LW - 10, '#1b1b1b', -4, top + 30);
        studs(-half + 8, half - 8, top + 30, LW, body);
        break;
      }
      case 'lego-flat': {
        legoWheels(-half + 30); legoWheels(half - 30);
        box(len * 0.75, 42, LW - 4, ABS(body), 0, top);
        studs(-half + 4, -len * 0.375, top, LW, lower); studs(len * 0.375, half - 4, top, LW, lower);
        studs(-len * 0.375, len * 0.375, top + 42, LW - 4, body);
        coachLamps(half - 2, top + 4);
        break;
      }
      case 'lego-tank': {
        legoWheels(-half + 30); legoWheels(half - 30);
        cyl(cylX, 21, len * 0.78, ABS(body), 0, top + 22, 0);
        for (const e of [-1, 1]) box(4, 26, LW - 6, '#1b1b1b', e * len * 0.4, top);
        cyl(cylY, 5, 8, ABS(roof), 0, top + 44, 0);
        coachLamps(half - 2, top + 4);
        break;
      }
      default: {
        // locomotive or coach: walls of bricks, a dark window band, a roof with studs
        const loco = look.style === 'lego-loco', H = 64, roofY = top + H;
        legoWheels(-half + (loco ? 36 : 30)); legoWheels(half - (loco ? 36 : 30));
        box(len - 8, 9.6, LW, ABS(lower), 0, top);
        box(len - 8, H - 9.6, LW, ABS(body), 0, top + 9.6);
        // window band with pillars of the body colour every 32 mm (4 studs)
        const wb = top + 30, wh = 20, from = loco ? -half + 36 : -half + 16, to = loco ? half - 36 : half - 16;
        box(to - from, wh, LW + 0.6, glass, (from + to) / 2, wb);
        for (let x = from; x <= to + 0.1; x += 32) box(4, wh, LW + 1.2, ABS(body), x, wb);
        if (loco) {
          // driving cabs at both ends: a sloped nose and a big windscreen
          for (const e of [1, -1] as End[]) {
            const nx = e * (half - 14);
            box(22, 24, LW + 0.6, glass, nx, wb - 4);
            box(10, 18, LW, ABS(lower), e * (half - 6), top);
            cabLamps(e, half - 3, top + 12, top + 46, 13);
          }
        } else coachLamps(half - 4, top + 10);
        box(len - 4, plate, LW + 4, ABS(roof), 0, roofY);
        studs(-half + 6, half - 6, roofY + plate, LW, roof);
        if (!loco) for (const e of [1, -1]) box(3, H - 6, LW - 12, '#1b1b1b', e * (half - 3.5), top + 3); // gangways
        break;
      }
    }
    P.front.set(half - 2, top + 12, 0);
  }

  switch (look.style) {
    case 'ns1600': {
      // Alsthom 1600 ('nez cassé'): a deep nose in front of a windscreen that leans forward
      // under the roof edge; yellow body on a grey skirt; grey roof with two pantographs and the
      // brake resistor housing.
      const sk = 17, top = 40.2, noseTop = 31, yellow = mat('#f0b400', 0.42), grey = mat('#3b4044', 0.6);
      const outline = [[-half + 2, floor], [half - 2, floor], [half - 1.4, sk], [half - 0.9, noseTop - 0.6], [half - 8.6, noseTop + 0.5], [half - 6, top], [-half + 6, top], [-half + 8.6, noseTop + 0.5], [-half + 0.9, noseTop - 0.6], [-half + 1.4, sk]];
      shell(outline, yellow, ns1600Side(len, top - floor, { ...look, skirt: sk - floor, glass: noseTop + 0.5 - floor }), floor, top - floor);
      bogie(-0.27 * len, 22, 5.6); bogie(0.27 * len, 22, 5.6);
      box(len * 0.34, 5, W - 8, DARK, 0, 5.5); // transformer and tanks between the bogies
      const nose = new THREE.MeshStandardMaterial({ map: ns1600Nose(W, noseTop - 0.6 - sk, look), roughness: 0.42 });
      for (const k of [1, -1] as End[]) {
        const e = new THREE.Group(); e.rotation.y = k > 0 ? 0 : Math.PI; g.add(e);
        const w = W / 2 + 0.6, o = 0.65;
        // the nose face with its number plate, the grey skirt below it
        quad([[half - 1.4 + o, sk, w], [half - 1.4 + o, sk, -w], [half - 0.9 + o, noseTop - 0.6, -w], [half - 0.9 + o, noseTop - 0.6, w]], nose, e);
        quad([[half - 2 + o, floor, w], [half - 2 + o, floor, -w], [half - 1.4 + o, sk, -w], [half - 1.4 + o, sk, w]], grey, e);
        // windscreen: two panes in a dark frame, leaning forward
        const ws = (t: number) => [half - 8.6 + 2.6 * t + 0.75, noseTop + 0.5 + (top - noseTop - 0.5) * t];
        const [xa, ya] = ws(0.06), [xb, yb] = ws(0.94);
        quad([[xa, ya, w - 0.4], [xa, ya, -w + 0.4], [xb, yb, -w + 0.4], [xb, yb, w - 0.4]], mat('#202a30', 0.3), e);
        for (const [z0, z1] of [[W / 2 - 1.6, 0.7], [-0.7, -W / 2 + 1.6]]) {
          const [x0, y0] = ws(0.16), [x1, y1] = ws(0.88);
          quad([[x0 + 0.12, y0, z0], [x0 + 0.12, y0, z1], [x1 + 0.12, y1, z1], [x1 + 0.12, y1, z0]], glassMat, e);
        }
        // wipers
        for (const z of [-7, 8]) { const wp = new THREE.Mesh(unit, mat('#111', 0.6)); wp.scale.set(0.4, 7, 0.5); wp.position.set(ws(0.4)[0] + 0.3, ws(0.4)[1], z); wp.rotation.x = 0.5; e.add(wp); }
        // a pantograph over each cab end, the rear one raised
        pantograph(half * 0.56, top + 4.2, k < 0, 1, e);
        box(9, 2.4, 10, grey, half - 14, top + 3.2, 6, e);
      }
      cabLamps(1, half - 0.4, sk + 2.6, noseTop - 2.4); cabLamps(-1, half - 0.4, sk + 2.6, noseTop - 2.4);
      endGear(half - 1.5, 5.6, '#2b2f32');
      // roof: grey, curved, with the louvred resistor housing just off centre
      roofArc(len - 12, top, 4.3, grey);
      box(46, 4.6, 20, mat('#b9bec2', 0.35, 0.5), -6, top + 3.6);
      for (let x = -27; x <= 15; x += 3.5) box(0.5, 0.7, 20.4, '#7d8286', x, top + 7.6);
      box(14, 3, 16, grey, 22, top + 3.6);
      break;
    }
    case 'diesel-twin': {
      // V 160 family (class 216): a long body with a driving cab at each end, the windscreen
      // leaning back over a short, upright front; ventilation grilles along the machine room.
      const top = 38, ws0 = 27;
      const red = mat(body, 0.5);
      const outline = [[-half + 1.5, floor], [half - 1.5, floor], [half - 1, ws0], [half - 5.5, top - 1.4], [half - 7, top], [-half + 7, top], [-half + 5.5, top - 1.4], [-half + 1, ws0]];
      shell(outline, red, db216Side(len, top - floor, look), floor, top - floor);
      bogie(-0.3 * len, 20, 5.2); bogie(0.3 * len, 20, 5.2);
      box(len * 0.32, 6, W - 8, DARK, 0, 5); // fuel tank
      for (const k of [1, -1] as End[]) {
        const e = new THREE.Group(); e.rotation.y = k > 0 ? 0 : Math.PI; g.add(e);
        const w = W / 2 + 0.6, o = 0.65;
        const ws = (t: number) => [half - 1 - 4.5 * t + 1.05, ws0 + (top - 1.4 - ws0) * t];
        for (const [z0, z1] of [[W / 2 - 1.8, 0.8], [-0.8, -W / 2 + 1.8]]) {
          const [x0, y0] = ws(0.12), [x1, y1] = ws(0.9);
          quad([[x0, y0, z0], [x0, y0, z1], [x1, y1, z1], [x1, y1, z0]], glassMat, e);
        }
        quad([[half - 1.5 + o, floor, w], [half - 1.5 + o, floor, -w], [half - 1.4 + o, floor + 2.4, -w], [half - 1.4 + o, floor + 2.4, w]], mat('#1c1c1c'), e);
      }
      cabLamps(1, half - 0.6, floor + 5.5, ws0 - 2.2, 10.5); cabLamps(-1, half - 0.6, floor + 5.5, ws0 - 2.2, 10.5);
      endGear(half - 1.2, 5.5);
      roofArc(len - 14, top, 3.5, mat(roof, 0.6));
      for (const x of [-0.12, 0.12]) { cyl(cylY, 7, 1.6, '#3c3f42', x * len, top + 3.4); cyl(cylY, 5.5, 1.8, '#1f2224', x * len, top + 3.5); }
      box(16, 3.5, 9, '#3c3f42', 0, top + 2.5);
      break;
    }
    case 'coach': case 'double': case 'double-cab': {
      if (look.style !== 'coach') {
        // double-deck coach: high ends over the bogies, the middle dropped between them
        const cab = look.style === 'double-cab', e = 0.185 * len, lo = 6, hi = 14, top = 50.5;
        const outline: number[][] = [[-half + 1.5, hi], [-half + e, hi], [-half + e + 4, lo], [half - e - 4, lo], [half - e, hi], [half - 1.5, hi]];
        if (cab) outline.push([half - 0.6, 31], [half - 6, top - 1.6], [half - 9, top]); else outline.push([half - 1.5, top]);
        outline.push([-half + 1.5, top]);
        const red = mat(body, 0.45);
        shell(outline, red, look.livery === 'db-double' ? dbDoubleSide(len, top - hi, hi - lo, { cls: look.cls, cab }) : null, lo, top - lo);
        if (look.livery !== 'db-double') { // plain painted version
          for (const [y, h] of [[lo + 5, 10], [hi + 20, 11]]) for (const z of [-1, 1]) box(len - 2 * e - 8, h, 0.5, saloon, 0, y, z * (W / 2 + 0.6));
        }
        bogie(-0.37 * len, 25, 4.6); bogie(0.37 * len, 25, 4.6);
        roofArc(len - (cab ? 18 : 6), top, 3, mat(roof, 0.6), W, cab ? -6 : 0);
        for (const s of (cab ? [-1] : [-1, 1]) as End[]) { box(0.6, 26, 9, GLASS, s * (half - 1.1), hi + 6); } // gangway doors
        if (cab) {
          const w = W / 2 - 1.5;
          const ws = (t: number) => [half - 0.6 - 5.4 * t + 1.05, 31 + (top - 1.6 - 31) * t];
          const [x0, y0] = ws(0.05), [x1, y1] = ws(0.95);
          quad([[x0, y0, w], [x0, y0, -w], [x1, y1, -w], [x1, y1, w]], glassMat);
          cabLamps(1, half - 0.2, hi + 5, 28.5, 11.5);
          for (const z of [-11, 11]) lamp(-1, half - 1.2, hi + 4, z, 'red', 0.9);
          endGear(half - 1.2, 6);
        } else { coachLamps(half - 1.2, hi + 4); endGear(half - 1.2, 6); }
        break;
      }
      const H = 33;
      bogie(-half + 0.18 * len, 25, 4.8); bogie(half - 0.18 * len, 25, 4.8);
      box(len - 4, 3, W - 6, DARK, 0, floor - 3);
      if (look.livery === 'icr') {
        // painted sides (windows, doors, bands); the -z face of a box reads the same from outside
        const tex = icrSide(len - 4, H, look), gl = glowOf(tex);
        const side = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 });
        if (gl) { side.emissiveMap = gl; side.emissive = new THREE.Color(0xffffff); glowing(side, 0.45); }
        const end = mat(lower), m = new THREE.Mesh(unit, [end, end, mat(roof), end, side, side]);
        m.scale.set(len - 4, H, W); m.position.set(0, floor + H / 2, 0); put(m);
      } else {
        box(len - 4, H, W, body, 0, floor);
        box(len - 4.4, 5, W + 0.4, lower, 0, floor);
        const wins = (from: number, to: number) => { for (let x = from + 5; x <= to - 5 + 0.01; x += 15) for (const z of [-1, 1]) box(10, 11, 0.6, saloon, x, floor + 14, z * (W / 2 + 0.25)); };
        wins(-half + 18, half - 18);
      }
      roofArc(len - 6, floor + H, 4.5, roof);
      for (const s of [-1, 1]) box(0.6, 24, 9, GLASS, s * (half - 1.7), floor + 4);
      coachLamps(half - 1.6, floor + 4); endGear(half - 2, 6);
      break;
    }
    case 'freight-box': {
      const two = len < 130;
      if (two) { box(len * 0.5, 4, 22, DARK, 0, 4); wheelSet(-len * 0.28, 5.2); wheelSet(len * 0.28, 5.2); } else { bogie(-half + 0.18 * len); bogie(half - 0.18 * len); }
      box(len - 6, 3, W - 4, DARK, 0, floor - 3);
      box(len - 8, 31, W - 1, body, 0, floor);
      for (const z of [-1, 1]) box(len * 0.22, 26, 0.8, '#5a2a1e', 0, floor + 2, z * (W / 2));
      roofArc(len - 7, floor + 31, 4, roof, W - 1);
      endGear(half - 3, 6);
      break;
    }
    case 'freight-tank': {
      bogie(-half + 0.18 * len); bogie(half - 0.18 * len);
      box(len - 6, 4, W - 6, DARK, 0, floor - 3);
      cyl(cylX, 14, len - 18, body, 0, floor + 16);
      cyl(cylY, 5, 6, body, 0, floor + 31);
      endGear(half - 3, 6);
      break;
    }
    case 'electric': case 'diesel-cab': {
      bogie(-half + 0.22 * len); bogie(half - 0.22 * len);
      box(len - 2, 4, W - 4, DARK, 0, floor - 4);
      box(len - 3, 34, W, body, 0, floor);
      box(len - 3.4, 4, W + 0.4, lower, 0, floor);
      for (const s of [-1, 1]) box(0.6, 9, W - 8, glassMat, s * (half - 1.4), floor + 22);
      for (const s of [-1, 1]) for (const z of [-1, 1]) box(10, 8, 0.6, cabWin, s * (half - 12), floor + 22, z * (W / 2 + 0.25));
      for (let x = -half + 30; x < half - 30; x += 12) for (const z of [-1, 1]) box(8, 12, 0.5, lower, x, floor + 12, z * (W / 2 + 0.2));
      roofArc(len - 5, floor + 34, 3.5, roof);
      cabLamps(1, half - 1.3, floor + 6, floor + 30); cabLamps(-1, half - 1.3, floor + 6, floor + 30);
      endGear(half - 1.5, 5.5);
      if (look.style === 'electric') for (const s of [-1, 1] as End[]) pantograph(s * len * 0.26, floor + 38, s < 0, s);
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
      for (const z of [-1, 1]) box(cabL - 6, 9, 0.6, cabWin, cabX, floor + (small ? 20 : 24), z * (W / 2 + 0.25));
      for (const s of [-1, 1]) box(0.6, 9, W - 8, glassMat, cabX + s * (cabL / 2 + 0.3), floor + (small ? 20 : 24));
      const hoods = small ? [[cabX + cabL / 2, half - 2]] : [[-half + 2, -cabL / 2], [cabL / 2, half - 2]];
      for (const [a, b] of hoods) {
        box(b - a, small ? 18 : 24, W - 7, body, (a + b) / 2, floor + 2);
        roofArc(b - a, floor + 2 + (small ? 18 : 24), 2, body, W - 7);
        for (let x = a + 8; x < b - 6; x += 11) for (const z of [-1, 1]) box(7, 10, 0.5, lower, x, floor + 8, z * ((W - 7) / 2 + 0.2));
      }
      cabLamps(1, half - 1.6, floor + 5, floor + (small ? 18 : 24), 9); if (!small) cabLamps(-1, half - 1.6, floor + 5, floor + 24, 9);
      else for (const z of [-9, 9]) lamp(-1, half - 1.6, floor + 5, z, 'red', 1);
      endGear(half - 1.5, 5.5);
      break;
    }
    case 'steam': case 'steam-tender': {
      const tender = look.style === 'steam-tender', eng = tender ? len * 0.62 : len, ex = half - eng / 2;
      // engine: frame, footplate, boiler with smokebox, chimney and dome, cab at the back
      box(eng - 6, 6, 18, DARK, ex, 4);
      box(eng - 2, 2, W, lower, ex, floor);
      const cabL = Math.min(32, eng * 0.26), cabX = ex - eng / 2 + cabL / 2 + (tender ? 1 : 10);
      const bFront = ex + eng / 2 - 4, bBack = cabX + cabL / 2;
      cyl(cylX, 11, bFront - bBack, body, (bFront + bBack) / 2, floor + 15);
      cyl(cylX, 11.4, 10, DARK, bFront - 5, floor + 15);
      cyl(cylY, 3.6, 12, DARK, bFront - 7, floor + 28);
      cyl(cylY, 4.2, 6, body, (bFront + bBack) / 2, floor + 26.5);
      for (const f of [0.25, 0.5, 0.75]) cyl(cylX, 11.25, 0.6, '#b9a26a', bBack + (bFront - bBack) * f, floor + 15); // boiler bands
      box(cabL, 34, W, body, cabX, floor + 2);
      box(cabL + 3, 2, W + 2, DARK, cabX, floor + 36);
      for (const z of [-1, 1]) box(cabL - 12, 9, 0.6, cabWin, cabX, floor + 23, z * (W / 2 + 0.25));
      if (!tender) {
        for (const z of [-1, 1]) box(Math.max(20, (bFront - bBack) * 0.6), 17, 6, body, bBack + (bFront - bBack) * 0.35, floor + 2, z * (W / 2 - 3));
        box(16, 18, W, body, cabX - cabL / 2 - 8, floor + 2); // coal bunker
      }
      const n = eng > 150 ? 4 : 3, span = Math.min(eng * 0.55, n * 19);
      for (let i = 0; i < n; i++) wheelSet(ex + span / 2 - (i * span) / (n - 1) - eng * 0.05, 8.2, lower);
      wheelSet(bFront - 6, 4.6);
      box(span + 6, 1.2, 0.8, METAL, ex - eng * 0.05, 7, W / 2 - 2);
      box(span + 6, 1.2, 0.8, METAL, ex - eng * 0.05, 7, -(W / 2 - 2));
      for (const z of [-9, 9]) lamp(1, bFront + 2.4, floor + 6, z, 'white', 1.3);
      lamp(1, bFront - 1, floor + 26, 0, 'white', 1.1);
      P.front.set(bFront + 2.4, floor + 6, 0);
      endGear(half - 1, 5.5, '#8e2222', [1]);
      if (tender) {
        const tl = len - eng - 3, tx = -half + tl / 2;
        box(tl - 2, 5, 18, DARK, tx, 3.5);
        for (const d of [-0.3, 0, 0.3]) wheelSet(tx + d * tl, 5.2);
        box(tl, 24, W, body, tx, floor);
        box(tl - 6, 3, W - 6, '#151515', tx, floor + 24);
      }
      for (const z of [-9, 9]) { lamp(-1, half - 1, floor + 6, z, 'white', 1.1); lamp(-1, half - 1, floor + 9, z, 'red', 0.9); }
      endGear(half - 1, 5.5, DARK, [-1]);
      break;
    }
  }
  return g;
}
