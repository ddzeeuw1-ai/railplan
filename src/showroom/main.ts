// Showroom: every model of rolling stock side by side under the sky, for checking the 3D models
// and liveries without laying track. Open preview/showroom.html; add #hour=21 for night,
// #view=front|side|top|all to choose the camera, #only=m3526 to show one model.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { skyAt } from '../sky.ts';
import { LOCOS, lookOf, WAGONS } from '../trains.ts';
import { buildVehicle, setLamps, setLampLevel } from '../vehicles3d.ts';

const params = new URLSearchParams(location.hash.slice(1));
const hour = Number(params.get('hour') ?? 14), only = params.get('only');
const canvas = document.querySelector('canvas')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
const sky = skyAt(hour);
scene.background = new THREE.Color(sky.horizon);
const hemi = new THREE.HemisphereLight(sky.ambient.sky, sky.ambient.ground, sky.ambient.intensity);
const sun = new THREE.DirectionalLight(sky.light.colour, sky.light.intensity);
sun.position.set(sky.light.dir.x * 2000, sky.light.dir.z * 2000, -sky.light.dir.y * 2000);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -1500, right: 1500, top: 600, bottom: -600, far: 5000 });
scene.add(hemi, sun);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(6000, 3000), new THREE.MeshStandardMaterial({ color: 0x8f8b82, roughness: 1 }));
floor.rotation.x = -Math.PI / 2; floor.position.y = -9; floor.receiveShadow = true; scene.add(floor);
setLampLevel(sky.lamps);

const models = [...LOCOS.filter((l) => l.look).map((l) => ({ id: l.id, len: l.len, loc: true })), ...WAGONS.filter((w) => w.look).map((w) => ({ id: w.id, len: w.len, loc: false }))]
  .filter((m) => !only || m.id === only);
const ROW = 90;
models.forEach((m, i) => {
  const g = buildVehicle(m.len, lookOf(m.id, m.loc));
  setLamps(g, { front: 'head', rear: 'tail' });
  g.position.set(0, 0, (i - (models.length - 1) / 2) * ROW);
  const rail = new THREE.Mesh(new THREE.BoxGeometry(m.len + 60, 1, 18), new THREE.MeshStandardMaterial({ color: 0x5b5048 }));
  rail.position.set(0, -0.5, g.position.z); scene.add(g, rail);
});

const camera = new THREE.PerspectiveCamera(30, 1, 5, 20000);
const controls = new OrbitControls(camera, canvas);
const view = params.get('view') ?? 'all', span = models.length * ROW;
const one = models.length === 1;
const at = { all: [700, 420 + span * 0.3, 900 + span * 0.6], front: [260, 60, 160], side: [0, 30, one ? 420 : 300 + span], top: [0, 800, 1] }[view] ?? [700, 400, 900];
camera.position.set(at[0], at[1], at[2]); controls.target.set(view === 'front' ? 80 : 0, 22, 0); controls.update();
const resize = () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();
renderer.setAnimationLoop(() => renderer.render(scene, camera));
Object.assign(window, { showroom: { camera, controls, models } });
