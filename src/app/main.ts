// Editor: tafelvorm en baan tekenen, in de beeldtaal van een plankaart.
import { C_TRACK, OWNED_EXTRAS, OWNED_STOCK } from '../c-track.ts';
import { analyse, attach, exitOf, fitPlacements, matedConnectors, mates, mirrorPieces, pairReplacements, replacements, rotatePieces, snapGroup, worldConnectors, worldSamples, zOf, type Analysis, type Placed, type WorldConn } from '../layout.ts';
import { bounds, centrelines, renderPiece } from '../render.ts';
import { generate, type Proposal } from '../generator.ts';
import { createView, type View3D, type TrainView } from '../view3d.ts';
import { Station, toCsSpeed } from '../digital.ts';
import { AREAS, SCENERY, crossings, defaultArea, kindOf, outlineOf, populate, sceneryCounts, sceneryProblems, snapPlatform, widthOf, type Area, type AreaKind, type SceneryItem } from '../scenery.ts';
import { groundCanvas } from '../ground.ts';
import { SURFACES, clampTerrain, edgeDistance, edgeLimit, fitSurface, fitTerrain, isBlank, isFlat, paint, sculpt, surfaceAt, tunnels, type Brush, type Surface, type Terrain, type Tunnels } from '../terrain.ts';
import { advanceHead, blockedBy, bodyPoints, buildNetwork, createTrain, poseAt, zAt, recompose, reverse, stepTrain, vehiclePoses, type Network, type Switches, type Train } from '../sim.ts';
import { LOCOS, OWNED_GEAR, WAGONS, composition, gearUse, locoName, lookOf, newTrain, ownedTrains, type TrainSpec } from '../trains.ts';
import { drawPath, familyOf, snapPlacement, turnoutConnect, type Drawn } from '../draw.ts';
import { applyHeights, chainOf, gradeStats, neededLength, neighbourHeight, pierSpots, rampProfile, steepestOf, viaductProfile, type Link } from '../elevation.ts';
import { area, bbox, isSimple, perimeter, presets, resizeEdge, signedArea, snap, holeArea, type Hole, type Pt } from '../table.ts';

const STORE = 'modelspoor.blad.v2';
interface Signal { id: number; piece: number; conn: string; red: boolean; address?: number }
const MODES = ['project', 'table', 'track', 'drive'] as const;
type Mode = (typeof MODES)[number];
const $ = <T extends Element>(sel: string) => document.querySelector(sel) as T;
const svg = $<SVGSVGElement>('#blad');
const edit = $<HTMLInputElement>('#edit');

const state = {
  table: presets.rechthoek(2400, 1200) as Pt[],
  grid: 10,
  pieces: [] as Placed[],
  holes: [] as Hole[],
  favorites: [] as string[],
  showParts: false,
  trains: [newTrain(1)] as TrainSpec[],
  /** Seinen: staan rechts van het spoor bij een naad en gelden voor treinen die het stuk daar verlaten. */
  signals: [] as Signal[],
  /** Decor: bomen en gebouwen, vrij op de tafel geplaatst. */
  scenery: [] as SceneryItem[],
  /** Landschap: vlakken (bos, dorp, meer) en lijnen (rivier, weg), en het geboetseerde terrein. */
  areas: [] as Area[],
  terrain: null as Terrain | null,
  /** Painted ground surfaces (grass, sand, asphalt…). */
  surface: null as Surface | null,
  /** Digitaal: adres van de brug en decoderadressen van wissels (per railstuk). */
  digital: { url: 'ws://localhost:8731', turnouts: {} as Record<number, number> },
  /** Alleen eigen stukken gebruiken: bij genereren, en bij tekenen en vervangen. */
  own: { generate: true, build: true, trains: true },
  /** Materieel in bezit, per id; null tot het voor het eerst is ingevuld. */
  gear: null as Record<string, number> | null,
  /** Doorrijhoogte in mm en grootste helling in procenten. */
  rules: { clearance: 75, grade: 3 },
  nextId: 1,
  /** Project name, shown in the header, on the sheet and on the print. */
  name: '',
  /** Scale, track system and control, chosen on the start page. */
  system: { scale: 'H0', track: 'marklin-c', control: 'digital' as 'digital' | 'analog' },
  mode: 'track' as Mode,
  inventory: { enabled: false, stock: {} as Record<string, number> },
  view: { cx: 1200, cy: 600, s: 0.3 },
};
try {
  const saved = JSON.parse(localStorage.getItem(STORE) ?? 'null');
  if (saved?.table?.length >= 3)
    Object.assign(state, { table: saved.table, grid: saved.grid ?? 10, pieces: saved.pieces ?? [], nextId: saved.nextId ?? 1, inventory: saved.inventory ?? state.inventory, holes: saved.holes ?? [], favorites: saved.favorites ?? [], showParts: !!saved.showParts, trains: Array.isArray(saved.trains) && saved.trains.length ? saved.trains : state.trains, own: { ...state.own, ...(saved.own ?? {}) }, rules: { ...state.rules, ...(saved.rules ?? {}) }, gear: saved.gear ?? null, signals: Array.isArray(saved.signals) ? saved.signals : [], scenery: Array.isArray(saved.scenery) ? saved.scenery.filter((x: SceneryItem) => kindOf(x.kind)) : [], areas: Array.isArray(saved.areas) ? saved.areas : [], terrain: saved.terrain ?? null, surface: saved.surface ?? null, digital: { ...state.digital, ...(saved.digital ?? {}) }, name: typeof saved.name === 'string' ? saved.name : '', system: { ...state.system, ...(saved.system ?? {}) }, mode: MODES.includes(saved.mode) ? saved.mode : 'track' });
} catch { /* opslag niet beschikbaar: verder met de standaardtafel */ }
// Opgeslagen baan opschonen: onbekende of kapotte stukken eruit, dubbele nummers opnieuw nummeren.
{
  const seen = new Set<number>();
  state.pieces = state.pieces.filter((p) => C_TRACK[p.article] && [p.x, p.y, p.rot].every(Number.isFinite));
  for (const p of state.pieces) { if (seen.has(p.id) || !Number.isFinite(p.id)) p.id = Math.max(0, ...seen, ...state.pieces.map((q) => q.id || 0)) + 1; seen.add(p.id); }
  state.nextId = Math.max(state.nextId, ...state.pieces.map((p) => p.id + 1), 1);
}
// Treinen uit een oudere versie omzetten (soort + aantal wagens wordt een lijst wagens).
for (const t of state.trains as (TrainSpec & { wagon?: string; count?: number })[])
  if (!Array.isArray(t.cars)) t.cars = Array(Math.max(0, Math.min(20, t.count ?? 0))).fill(t.wagon ?? 'g115');
// Eerste keer met materieel: ons eigen materieel invullen en daar de treinen van maken.
if (!state.gear) {
  state.gear = { ...OWNED_GEAR };
  const t = state.trains;
  if (t.length === 1 && t[0].loco === 'br218' && t[0].cars.join() === 'g115,g115') state.trains = ownedTrains();
}
const gear = () => state.gear ?? {};
// Nog geen voorraad ingevuld: begin met de rails die we hebben, en reken daar ook mee.
if (!Object.values(state.inventory.stock).some((n) => n > 0)) state.inventory = { enabled: true, stock: { ...OWNED_STOCK } };
const save = () => {
  try {
    localStorage.setItem(STORE, JSON.stringify({ table: state.table, grid: state.grid, pieces: state.pieces, nextId: state.nextId, inventory: state.inventory, holes: state.holes, favorites: state.favorites, showParts: state.showParts, trains: state.trains, own: state.own, rules: state.rules, gear: state.gear, signals: state.signals, scenery: state.scenery, areas: state.areas, terrain: state.terrain, surface: state.surface, digital: state.digital, name: state.name, system: state.system, mode: state.mode }));
  } catch { /* idem */ }
};

// Interface: which sidebars are open, which sections are expanded, which pane shows on the right
const UI = 'modelspoor.ui.v1';
const ui: { left: boolean; right: boolean; open: Record<string, boolean>; pane: 'parts' | 'proposals'; startup: boolean } = { left: true, right: true, open: {}, pane: 'parts', startup: true };
try { Object.assign(ui, JSON.parse(localStorage.getItem(UI) ?? '{}')); } catch { /* defaults */ }
const saveUi = () => { try { localStorage.setItem(UI, JSON.stringify(ui)); } catch { /* not essential */ } };

// Selectie, laatste toevoeging en geschiedenis
let selConn: { piece: number; conn: string } | null = null;
const sel = new Set<number>(); // geselecteerde railstukken
const one = () => (sel.size === 1 ? [...sel][0] : null);
let lastReplace: { id: number; article: string; idx: number } | null = null;
let last: { id: number; target: { x: number; y: number; heading: number }; via: string } | null = null;
let note = '';
const history: string[] = [];
let ana: Analysis = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
const snapshot = (whole = false) => { history.push(JSON.stringify({ pieces: state.pieces, nextId: state.nextId, signals: state.signals, scenery: state.scenery, areas: state.areas, ...(whole ? { table: state.table, holes: state.holes, trains: state.trains, terrain: state.terrain, surface: state.surface } : {}) })); if (history.length > 200) history.shift(); };
/** Keeps hills on the table: off the table and in holes there is no terrain, and it slopes down to the edges. */
const keepTerrainOnTable = () => { if (state.terrain) { state.terrain = fitTerrain(state.terrain, state.table); clampTerrain(state.terrain, edgeLimit(state.table, state.holes)); } };
const changed = () => { keepTerrainOnTable(); ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance); net = null; sims.clear(); save(); render(); };

// Simulatie
let net: Network | null = null;
let v3: View3D | null = null, is3d = false;
/** Het uiteinde van de geselecteerde rij dat A heet; blijft staan als je B versleept. */
let aEnd: { id: number; conn: string } | null = null;
const sims = new Map<number, { train: Train; key: string; waiting: boolean; held?: boolean }>();
const station = new Station();
let selSignal: number | null = null;
let selScenery: number | null = null;
let selArea: number | null = null;
/** Een vlak of lijn die getekend wordt, en de terreinkwast. */
let areaTool: { kind: AreaKind; pts: Pt[] } | null = null;
let brush: Brush | 'paint' | null = null, glass = false, paintCode = 1;
let tun: Tunnels = { pieces: new Set(), portals: [], length: 0 };
const runningIds = new Set<number>();
let lastT = 0, looping = false;
const switches: Switches = {};

const size = () => ({ W: svg.clientWidth, H: svg.clientHeight });
const toWorld = (px: number, py: number): Pt => {
  const { W, H } = size(), v = state.view;
  return { x: (px - W / 2) / v.s + v.cx, y: v.cy - (py - H / 2) / v.s };
};
function fit() {
  // tafel en alle railstukken samen, zodat ook een verdwaald stuk in beeld komt
  const b = bbox([...state.table, ...state.pieces.flatMap(worldConnectors)]), { W, H } = size();
  const L = ui.left ? 290 : 10, R = ui.right ? 294 : 10; // room for the sidebars
  const s = Math.min((W - L - R - 80) / b.w, (H - 210) / b.h);
  state.view = { cx: b.x + b.w / 2 - (L - R) / 2 / s, cy: b.y + b.h / 2 - 34 / s, s };
}

const pieceSvg = new Map<string, string>();
const lineSvg = new Map<string, string>();
const xf = (p: Placed) => `transform="translate(${p.x.toFixed(2)} ${(-p.y).toFixed(2)}) rotate(${(-p.rot).toFixed(3)})"`;
const drawPiece = (p: Placed) => {
  if (!pieceSvg.has(p.article)) pieceSvg.set(p.article, renderPiece(C_TRACK[p.article], { connectors: false }));
  return `<g data-piece="${p.id}" ${xf(p)}>${pieceSvg.get(p.article)}</g>`;
};
const drawLine = (p: Placed, stroke: string, width: number, opacity: number) => {
  if (!lineSvg.has(p.article)) lineSvg.set(p.article, centrelines(C_TRACK[p.article]));
  return `<g ${xf(p)} stroke="${stroke}" stroke-width="${width}" stroke-opacity="${opacity}" pointer-events="none">${lineSvg.get(p.article)}</g>`;
};

/** Tafel, maatvoering en rails als SVG; u = millimeters per pixel. */
const PART_COLORS = ['#c2553a', '#2f6b9a', '#3f8f5f', '#b08a1e', '#7b4fa3', '#1f8a8a', '#c0457b', '#6b7a1f', '#d07a2a', '#4a5fc1', '#8a5a44', '#5d6b77'];
const partColor = (article: string) => PART_COLORS[[...ana.counts.keys()].sort().indexOf(article) % PART_COLORS.length];

function layers(u: number, tafel: boolean) {
  const t = state.table, n = t.length, vs = 1 / u;
  const f = (x: number) => x.toFixed(2);
  const holePath = (h: Hole) => h.kind === 'rect'
    ? `M${f(h.x - h.w / 2)} ${f(-(h.y - h.h / 2))}h${f(h.w)}v${f(-h.h)}h${f(-h.w)}Z`
    : `M${f(h.x - h.r)} ${f(-h.y)}a${f(h.r)} ${f(h.r)} 0 1 0 ${f(2 * h.r)} 0a${f(h.r)} ${f(h.r)} 0 1 0 ${f(-2 * h.r)} 0Z`;
  const table = `<path fill-rule="evenodd" d="M${t.map((p) => `${f(p.x)} ${f(-p.y)}`).join('L')}Z${state.holes.map(holePath).join('')}" fill="#fbfaf5" fill-opacity=".92" stroke="#1d2a35" stroke-width="${f(1.8 * u)}"/>`;

  const out = signedArea(t) > 0 ? 1 : -1;
  let dims = '', handles = '';
  t.forEach((a, i) => {
    const b = t[(i + 1) % n];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-6) return;
    const nx = (out * (b.y - a.y)) / len, ny = (-out * (b.x - a.x)) / len;
    const o = 24 * u, k = 5 * u;
    const P = (p: Pt, d: number) => `${f(p.x + nx * d)} ${f(-(p.y + ny * d))}`;
    dims += `<path d="M${P(a, 6 * u)}L${P(a, o + k)}M${P(b, 6 * u)}L${P(b, o + k)}M${P(a, o)}L${P(b, o)}" stroke="#1d2a35" stroke-width="${f(u)}" fill="none"/>`;
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    if (len * vs > 46)
      dims += `<text ${tafel ? `data-edge="${i}"` : ''} x="${f(mx + nx * (o + 13 * u))}" y="${f(-(my + ny * (o + 13 * u)) + 4 * u)}" font-size="${f(11 * u)}" text-anchor="middle" stroke="#f3f0e8" stroke-width="${f(4 * u)}" paint-order="stroke">${Math.round(len * 10) / 10}</text>`;
    if (tafel && len * vs > 60)
      handles += `<circle data-mid="${i}" cx="${f(mx)}" cy="${f(-my)}" r="${f(4.5 * u)}" fill="#fbfaf5" stroke="#1d2a35" stroke-width="${f(u)}"/>`;
  });
  if (tafel) t.forEach((p, i) => {
    const r = 4.5 * u;
    handles += `<rect data-v="${i}" x="${f(p.x - r)}" y="${f(-p.y - r)}" width="${f(2 * r)}" height="${f(2 * r)}" fill="#c2553a" stroke="#fbfaf5" stroke-width="${f(u)}"/>`;
  });

  for (const h of state.holes) {
    const label = h.kind === 'rect' ? `${Math.round(h.w)} × ${Math.round(h.h)}` : `⌀ ${Math.round(2 * h.r)}`;
    dims += `<text x="${f(h.x)}" y="${f(-h.y + 4 * u)}" font-size="${f(11 * u)}" text-anchor="middle" opacity=".7" pointer-events="none">${label}</text>`;
    if (!tafel) continue;
    handles += `<path data-hole="${h.id}" d="${holePath(h)}" fill="#c2553a" fill-opacity=".08" stroke="#c2553a" stroke-width="${f(1.5 * u)}" stroke-dasharray="${f(5 * u)} ${f(4 * u)}"/>`;
    const hx = h.kind === 'rect' ? h.x + h.w / 2 : h.x + h.r, hy = h.kind === 'rect' ? h.y + h.h / 2 : h.y, r = 4.5 * u;
    handles += `<rect data-hole-size="${h.id}" x="${f(hx - r)}" y="${f(-hy - r)}" width="${f(2 * r)}" height="${f(2 * r)}" fill="#c2553a" stroke="#fbfaf5" stroke-width="${f(u)}"/>`;
  }

  let track = landLayer(u), ends = '';
  // hoger spoor ligt bovenop; verhoogd spoor krijgt een brugdek eronder
  for (const p of [...state.pieces].sort((a, b) => zOf(a) - zOf(b))) {
    if (p.z) track += drawLine(p, '#1d2a35', 58, 1) + drawLine(p, '#ddd6c4', 53, 1);
    if (sel.has(p.id)) track += drawLine(p, '#1d2a35', 52, 0.3);
    track += drawPiece(p);
    if (tun.pieces.has(p.id)) track += drawLine(p, '#8a6f4d', 44, 0.5);
    if (ana.collisions.has(p.id) || ana.outside.has(p.id)) track += drawLine(p, '#c2553a', 40, 0.45);
  }
  const marked = new Set<string>();
  for (const p of state.pieces) if (p.z) for (const c of worldConnectors(p)) {
    const z = p.z[c.conn] ?? 0, key = `${Math.round(c.x / 4)},${Math.round(c.y / 4)}`;
    if (z < 0.5 || marked.has(key)) continue;
    marked.add(key);
    // hoogte naast de naad
    const h = (c.heading * Math.PI) / 180, nx = -Math.sin(h), ny = Math.cos(h), fs = Math.max(13, 9 * u);
    track += `<text x="${f(c.x + nx * (36 + fs * 0.9))}" y="${f(-(c.y + ny * (36 + fs * 0.9)) + fs * 0.35)}" font-size="${f(fs)}" text-anchor="middle" stroke="#fbfaf5" stroke-width="${f(fs * 0.3)}" paint-order="stroke" pointer-events="none">+${Math.round(z)}</text>`;
  }
  // pijlers: een dwarsstreep; verschoven pijlers (om lager spoor heen) gestippeld
  for (const pier of pierSpots(state.pieces).piers) {
    const h = (pier.heading * Math.PI) / 180, nx = -Math.sin(h) * 29, ny = Math.cos(h) * 29;
    track += `<line x1="${f(pier.x + nx)}" y1="${f(-(pier.y + ny))}" x2="${f(pier.x - nx)}" y2="${f(-(pier.y - ny))}" stroke="#1d2a35" stroke-width="${f(Math.max(3, 1.5 * u))}"${pier.moved ? ` stroke-dasharray="${f(6)} ${f(4)}"` : ''} pointer-events="none"/>`;
  }
  // pijltjes wijzen omhoog, met het hellingspercentage; rood boven de gekozen grens
  for (const p of state.pieces) if (p.z) {
    const route = C_TRACK[p.article].routes[0];
    if (!route.to) continue;
    const dz = (p.z[route.to] ?? 0) - (p.z[route.from] ?? 0), grade = (Math.abs(dz) / route.length) * 100;
    if (grade < 0.15) continue;
    const mid = poseAt({ piece: p.id, from: route.from, to: route.to, length: route.length, placed: p, route }, route.length / 2);
    const dir = mid.heading + (dz > 0 ? 0 : 180), col = grade > state.rules.grade + 0.05 ? '#c2553a' : '#1d2a35', fs = Math.max(11, 8 * u);
    track += `<g transform="translate(${f(mid.x)} ${f(-mid.y)}) rotate(${f(-dir)})" pointer-events="none"><path d="M-9 -7 L5 0 L-9 7" fill="none" stroke="#fbfaf5" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M-9 -7 L5 0 L-9 7" fill="none" stroke="${col}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></g>`;
    if (route.length / u > 46) {
      const h = (mid.heading * Math.PI) / 180, off = -(30 + fs * 0.8);
      track += `<text x="${f(mid.x - Math.sin(h) * off)}" y="${f(-(mid.y + Math.cos(h) * off) + fs * 0.35)}" font-size="${f(fs)}" text-anchor="middle" fill="${col}" stroke="#fbfaf5" stroke-width="${f(fs * 0.3)}" paint-order="stroke" pointer-events="none">${grade.toFixed(1)}%</text>`;
    }
  }
  // A en B aan de uiteinden van de geselecteerde rij
  const chosen = state.mode === 'track' ? selChain() : null;
  if (chosen) {
    const end = (id: number, conn: string, name: string) => {
      const c = worldConnectors(state.pieces.find((p) => p.id === id)!).find((x) => x.conn === conn);
      if (!c) return;
      const h = (c.heading * Math.PI) / 180, r = 11 * u, d = 34 + r;
      const x = c.x - Math.sin(h) * -d, y = c.y + Math.cos(h) * -d;
      ends += `<g><line x1="${f(c.x)}" y1="${f(-c.y)}" x2="${f(x)}" y2="${f(-y)}" stroke="#c2553a" stroke-width="${f(1.5 * u)}" pointer-events="none"/><circle data-end="${name}" cx="${f(x)}" cy="${f(-y)}" r="${f(r)}" fill="#c2553a" stroke="#fbfaf5" stroke-width="${f(1.5 * u)}" style="cursor:grab"><title>Drag ${name} along the track</title></circle><text pointer-events="none" x="${f(x)}" y="${f(-y + r * 0.42)}" font-size="${f(r * 1.2)}" font-weight="700" fill="#fff" text-anchor="middle">${name}</text></g>`;
    };
    end(chosen[0].id, chosen[0].entry, 'A');
    end(chosen[chosen.length - 1].id, chosen[chosen.length - 1].exit, 'B');
  }
  if (state.showParts) {
    // Losse stukken: kleur per artikel, een streep op elke naad en het artikelnummer erbij
    const fs = Math.max(15, 9 * u);
    for (const p of state.pieces) track += drawLine(p, partColor(p.article), 30, 0.6);
    for (const p of state.pieces) {
      for (const c of worldConnectors(p)) {
        const h = (c.heading * Math.PI) / 180, nx = -Math.sin(h) * 22, ny = Math.cos(h) * 22;
        track += `<line x1="${f(c.x + nx)}" y1="${f(-(c.y + ny))}" x2="${f(c.x - nx)}" y2="${f(-(c.y - ny))}" stroke="#1d2a35" stroke-width="${f(Math.max(2.5, 1.6 * u))}" pointer-events="none"/>`;
      }
      const route = C_TRACK[p.article].routes[0];
      if (route.length / u < 30) continue;
      const mid = poseAt({ piece: p.id, from: route.from, to: route.to, length: route.length, placed: p, route }, route.length / 2);
      const up = mid.heading > 90 && mid.heading <= 270 ? mid.heading + 180 : mid.heading;
      track += `<text transform="translate(${f(mid.x)} ${f(-mid.y)}) rotate(${f(-up)})" y="${f(fs * 0.36)}" font-size="${f(fs)}" font-weight="700" text-anchor="middle" stroke="#fbfaf5" stroke-width="${f(fs * 0.3)}" paint-order="stroke" pointer-events="none">${p.article.slice(2)}</text>`;
    }
  }
  return { table, dims, handles, track, ends: sceneryLayer(u) + landMarks(u) + ends + state.signals.map((sg) => signalSvg(sg, u, sg.id === selSignal)).join('') };
}

function render() {
  syncHeightForm();
  if (state.signals.some((sg) => !signalPose(sg))) state.signals = state.signals.filter((sg) => signalPose(sg));
  const { W, H } = size(), v = state.view, u = 1 / v.s; // u = millimeters per pixel
  const t = state.table, n = t.length, tafel = state.mode === 'table';
  const f = (x: number) => x.toFixed(2);
  const tl = toWorld(0, 0), br = toWorld(W, H);
  const minor = v.s >= 0.25;
  const grid = `<defs>
    <pattern id="g10" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="#1d2a35" stroke-opacity=".09" stroke-width="${f(u)}"/></pattern>
    <pattern id="g100" width="100" height="100" patternUnits="userSpaceOnUse">${minor ? '<rect width="100" height="100" fill="url(#g10)"/>' : ''}<path d="M100 0H0V100" fill="none" stroke="#1d2a35" stroke-opacity=".2" stroke-width="${f(u)}"/></pattern>
  </defs><rect x="${f(tl.x)}" y="${f(-tl.y)}" width="${f(br.x - tl.x)}" height="${f(tl.y - br.y)}" fill="url(#g100)"/>`;
  const { table, dims, handles, track, ends } = layers(u, tafel);
  let marks = '';
  if (state.mode === 'track') for (const c of ana.open) {
    const on = selConn?.piece === c.piece && selConn.conn === c.conn;
    const h = (c.heading * Math.PI) / 180, r = (on ? 8 : 6) * u;
    marks += `<line x1="${f(c.x)}" y1="${f(-c.y)}" x2="${f(c.x + Math.cos(h) * 18 * u)}" y2="${f(-(c.y + Math.sin(h) * 18 * u))}" stroke="#c2553a" stroke-width="${f(1.5 * u)}" pointer-events="none"/>`;
    marks += `<circle data-conn="${c.piece}:${c.conn}" cx="${f(c.x)}" cy="${f(-c.y)}" r="${f(r)}" fill="${on ? '#c2553a' : '#fbfaf5'}" stroke="#c2553a" stroke-width="${f(1.8 * u)}"/>`;
  }
  svg.innerHTML = `<g transform="translate(${f(W / 2 - v.cx * v.s)} ${f(H / 2 + v.cy * v.s)}) scale(${v.s})">${grid}${table}${track}${dims}${handles}${marks}${ends}${switchMarks(u)}<g id="dyn"></g><g id="ghost" pointer-events="none"></g></g>`;
  drawGhost();
  drawTrain();

  const b = bbox(t);
  $('#info').innerHTML = `<dt>Size</dt><dd>${Math.round(b.w)} × ${Math.round(b.h)} mm</dd><dt>Area</dt><dd>${((area(t) - state.holes.reduce((s, h) => s + holeArea(h), 0)) / 1e6).toFixed(2)} m²</dd><dt>Perimeter</dt><dd>${(perimeter(t) / 1000).toFixed(2)} m</dd>`;
  const tableMsgs = isSimple(t) ? [] : ['The table outline crosses itself.'];
  const count = state.pieces.length;
  $('#baan-info').innerHTML = `<dt>Track pieces</dt><dd>${count}</dd><dt>Track length</dt><dd>${(ana.length / 1000).toFixed(2)} m</dd><dt>Open ends</dt><dd>${ana.open.length}</dd>` + (state.pieces.some((p) => p.z) ? (() => { const g = gradeStats(state.pieces); return `<dt>Highest point</dt><dd>${Math.round(g.highest)} mm</dd><dt>Steepest grade</dt><dd>${(g.steepest * 100).toFixed(1)}%</dd><dt>Piers</dt><dd>${g.piers}${g.dropped ? ` (${g.dropped} dropped)` : ''}</dd>`; })() : '');
  const msgs: string[] = [];
  if (count && !ana.open.length) msgs.push('<span class="ok">Track closed</span>');
  const bumping = [...ana.collisions].filter((id) => !ana.lowClearance.has(id)).length;
  if (bumping) msgs.push(`${bumping} pieces collide`);
  if (ana.lowClearance.size) msgs.push(`${ana.lowClearance.size} pieces cross with less than ${state.rules.clearance} mm clearance`);
  if (ana.steps.size) msgs.push(`Height jump at a joint on ${ana.steps.size} pieces`);
  const gs = gradeStats(state.pieces);
  if (gs.steepest * 100 > state.rules.grade + 0.05) msgs.push(`Steepest grade ${(gs.steepest * 100).toFixed(1)}%, more than the recommended ${state.rules.grade}%`);
  if (ana.outside.size) msgs.push(`${ana.outside.size} pieces outside the table`);
  const inv = state.inventory;
  let short = 0;
  $('#stuklijst').innerHTML = [...ana.counts].sort().map(([a, c]) => {
    const have = inv.stock[a] ?? 0, miss = inv.enabled ? Math.max(0, c - have) : 0;
    short += miss;
    return `<dt>${state.showParts ? `<i class="vak" style="background:${partColor(a)}"></i>` : ''}${a} <span>${C_TRACK[a].name}</span></dt><dd>${c}×${inv.enabled ? ` / ${have}${miss ? ` <b class="tekort">−${miss}</b>` : ''}` : ''}</dd>`;
  }).join('') || '<dt class="leeg">No track pieces yet</dt>';
  if (tun.portals.length || tun.length) $('#baan-info').innerHTML += `<dt>Tunnels</dt><dd>${Math.ceil(tun.portals.length / 2)} · ${(tun.length / 1000).toFixed(2)} m</dd>`;
  $('#stuklijst').innerHTML += [...sceneryCounts([...state.scenery, ...grownItems()])].map(([k, n]) => `<dt>${kindOf(k)!.name} <span>scenery</span></dt><dd>${n}×</dd>`).join('');
  const sb = sceneryBad.track.size + sceneryBad.outside.size;
  if (sb) tableMsgs.push(`${sb} scenery item${sb > 1 ? 's are' : ' is'} too close to the track or off the table`);
  $('#stuk-kop').textContent = inv.enabled ? 'Parts list (used / owned)' : 'Parts list';
  if (short) msgs.push(`Short: ${short} track pieces`);
  $('#baan-warn').innerHTML = msgs.join('<br>');
  $('#warn').innerHTML = tableMsgs.join('<br>');
  $<HTMLElement>('#status').hidden = !note;
  $('#status-text').textContent = note;
  renderObjSel();
  const nice = [10, 20, 50, 100, 200, 500, 1000, 2000].find((m) => m * v.s >= 70) ?? 2000;
  $('#scale').innerHTML = `${nice} mm<i style="width:${(nice * v.s).toFixed(0)}px"></i>`;
  document.body.dataset.mode = state.mode;
  document.body.dataset.pane = ui.pane;
  document.body.dataset.control = state.system.control;
  document.body.classList.toggle('left-closed', !ui.left);
  document.body.classList.toggle('right-closed', !ui.right);
  const t1 = state.pieces.find((p) => p.id === one());
  const key = `${[...sel].join()}|${t1?.article}|${t1?.x.toFixed(0)},${t1?.rot.toFixed(0)}|${state.pieces.length}|${state.favorites.join()}|${state.inventory.enabled}|${[...ana.counts].join()}|${Object.entries(state.inventory.stock).join()}`;
  if (key !== paletteKey) { paletteKey = key; renderPalette(); }
  if (is3d) update3d();
}

// Baan bewerken
const findConn = (sel: { piece: number; conn: string }): WorldConn | undefined => {
  const p = state.pieces.find((x) => x.id === sel.piece);
  return p && worldConnectors(p).find((c) => c.conn === sel.conn);
};
function selectAfter(id: number, article: string, via: string) {
  const mine = ana.open.filter((c) => c.piece === id);
  const want = exitOf(article, via);
  const pick = mine.find((c) => c.conn === want) ?? mine[0] ?? ana.open[0];
  selConn = pick ? { piece: pick.piece, conn: pick.conn } : null;
}
/** Laatst gekozen bochtrichting, voor een bocht na een recht stuk. */
let turnLeft = true;
/** Een nieuwe bocht buigt door in de richting van de bocht waar hij op aansluit. */
/** Wat er van elk artikel nog over is als 'alleen eigen stukken' aan staat; anders null. */
function remaining(): Record<string, number> | null {
  if (!state.own.build) return null;
  const out: Record<string, number> = {};
  for (const a of Object.keys(C_TRACK)) out[a] = Math.max(0, (state.inventory.stock[a] ?? 0) - (ana.counts.get(a) ?? 0));
  return out;
}
function defaultVia(article: string, at: { piece: number; conn: string } | null): string {
  if (C_TRACK[article].category !== 'bocht') return 'a';
  const prev = at && state.pieces.find((p) => p.id === at.piece);
  if (prev && C_TRACK[prev.article].category === 'bocht') return at!.conn === 'b' ? 'a' : 'b';
  return turnLeft ? 'a' : 'b';
}
function addPiece(article: string) {
  note = '';
  let target: { x: number; y: number; heading: number } | undefined;
  if (!state.pieces.length) {
    const b = bbox(state.table);
    target = { x: b.x + b.w / 2 - 180, y: b.y + b.h / 2 - 360, heading: 0 };
  } else {
    if (!selConn || !ana.open.some((c) => c.piece === selConn!.piece && c.conn === selConn!.conn)) {
      const first = ana.open[0];
      selConn = first ? { piece: first.piece, conn: first.conn } : null;
    }
    target = selConn ? findConn(selConn) : undefined;
  }
  if (!target) { note = 'No open end: the track is closed.'; return render(); }
  snapshot();
  const id = state.nextId++, via = defaultVia(article, state.pieces.length ? selConn : null);
  state.pieces.push(attach(target, article, via, id));
  last = { id, target: { x: target.x, y: target.y, heading: target.heading }, via };
  sel.clear();
  ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
  selectAfter(id, article, via);
  changed();
}
function flipLast() {
  const i = last ? state.pieces.findIndex((p) => p.id === last!.id) : -1;
  if (!last || i < 0) return;
  const article = state.pieces[i].article;
  const ids = C_TRACK[article].connectors.map((c) => c.id);
  if (ids.length < 2) return;
  snapshot();
  last.via = ids[(ids.indexOf(last.via) + 1) % ids.length];
  state.pieces[i] = attach(last.target, article, last.via, last.id);
  if (C_TRACK[article].category === 'bocht') turnLeft = last.via === 'a';
  ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
  selectAfter(last.id, article, last.via);
  changed();
}
function removeSelected() {
  note = '';
  if (selArea != null) { snapshot(); state.areas = state.areas.filter((x) => x.id !== selArea); selArea = null; save(); return render(); }
  if (selScenery != null) { snapshot(); state.scenery = state.scenery.filter((x) => x.id !== selScenery); selScenery = null; save(); return render(); }
  if (selSignal != null) { state.signals = state.signals.filter((sg) => sg.id !== selSignal); selSignal = null; save(); return render(); }
  const ids = sel.size ? new Set(sel) : new Set(last ? [last.id] : []);
  if (!state.pieces.some((p) => ids.has(p.id))) return;
  snapshot();
  state.pieces = state.pieces.filter((p) => !ids.has(p.id));
  sel.clear(); last = null; selConn = null;
  ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
  if (ana.open[0]) selConn = { piece: ana.open[0].piece, conn: ana.open[0].conn };
  changed();
}
function undo() {
  note = '';
  const prev = history.pop();
  if (!prev) return;
  const old = JSON.parse(prev);
  const tableMoved = old.table && JSON.stringify(old.table) !== JSON.stringify(state.table);
  Object.assign(state, old);
  sel.clear(); last = null; selConn = null; selScenery = null; selSignal = null; selArea = null;
  if (old.table) renderTableForm();
  if (tableMoved) fit();
  changed();
}
/** De selectie, of de hele baan als er niets geselecteerd is. */
const selection = () => (sel.size ? new Set(sel) : new Set(state.pieces.map((p) => p.id)));
function rotateSel(deg: number) {
  const sc = state.scenery.find((x) => x.id === selScenery);
  if (sc) { sc.rot = (((sc.rot + deg) % 360) + 360) % 360; save(); return render(); }
  const ids = selection();
  if (!ids.size) return;
  snapshot();
  const cs = state.pieces.filter((p) => ids.has(p.id)).flatMap(worldConnectors);
  const xs = cs.map((c) => c.x), ys = cs.map((c) => c.y);
  state.pieces = rotatePieces(state.pieces, ids, deg, (Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2);
  last = null;
  changed();
}
function mirrorSel() {
  const ids = selection();
  if (!ids.size) return;
  snapshot();
  state.pieces = mirrorPieces(state.pieces, ids);
  last = null;
  changed();
}
function selectAll() { sel.clear(); for (const p of state.pieces) sel.add(p.id); selConn = null; render(); }

/** Vervangt het ene geselecteerde stuk; nog een keer hetzelfde artikel kiezen geeft de volgende stand. */
function replacePiece(article: string) {
  const id = one();
  const piece = state.pieces.find((p) => p.id === id);
  if (id == null || !piece) return;
  let opts = replacements(piece, state.pieces, article), loose = false;
  if (!opts.length) { opts = fitPlacements(article, matedConnectors(piece, state.pieces).slice(0, 1), id); loose = true; }
  if (!opts.length) return;
  let idx = 0;
  if (lastReplace && lastReplace.id === id && lastReplace.article === article) idx = (lastReplace.idx + 1) % opts.length;
  else if (piece.article === article) idx = (opts.findIndex((o) => Math.hypot(o.x - piece.x, o.y - piece.y) < 0.5 && Math.abs(o.rot - piece.rot) < 0.5) + 1) % opts.length;
  snapshot();
  const lifted = piece.z ? { ...opts[idx], z: Object.fromEntries(C_TRACK[article].connectors.map((c) => [c.id, zOf(piece)])) } : opts[idx];
  state.pieces = state.pieces.map((p) => (p.id === id ? lifted : p));
  lastReplace = { id, article, idx };
  last = null; selConn = null;
  note = loose ? 'This piece has a different shape: the track no longer connects on the other side.' : '';
  ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
  const free = ana.open.find((c) => c.piece === id);
  if (free) selConn = { piece: free.piece, conn: free.conn };
  changed();
}
/** R: het geselecteerde stuk in de volgende stand, anders het laatst toegevoegde stuk omkeren. */
function flip() {
  const id = one();
  if (id == null) return flipLast();
  replacePiece(lastReplace?.id === id ? lastReplace.article : state.pieces.find((p) => p.id === id)!.article);
}
function loadOval() {
  snapshot();
  state.pieces = []; selConn = null; last = null; ana = analyse([], state.table);
  for (const a of ['24188', '24172', ...Array(6).fill('24130'), '24188', '24172', ...Array(6).fill('24130')]) {
    const b = bbox(state.table);
    const target = state.pieces.length ? findConn(selConn!)! : { x: b.x + b.w / 2 - 180, y: b.y + b.h / 2 - 360, heading: 0 };
    const id = state.nextId++;
    state.pieces.push(attach(target, a, 'a', id));
    selConn = { piece: id, conn: 'b' };
  }
  selConn = null;
  changed();
}

/** De geselecteerde rij, gericht van A naar B. */
function selChain(): Link[] | null {
  const chain = sel.size ? chainOf(state.pieces, sel) : null;
  if (!chain) return null;
  const n = chain.length - 1;
  const flip = aEnd && !(chain[0].id === aEnd.id && chain[0].entry === aEnd.conn) && chain[n].id === aEnd.id && chain[n].exit === aEnd.conn;
  return flip ? [...chain].reverse().map((c) => ({ ...c, entry: c.exit, exit: c.entry })) : chain;
}
/** Kortste rij aansluitende stukken van `from` naar `to`, of null als ze niet verbonden zijn. */
function pathBetween(from: number, to: number): number[] | null {
  const conns = new Map(state.pieces.map((p) => [p.id, worldConnectors(p)]));
  const prev = new Map<number, number>([[from, from]]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift()!;
    if (cur === to) break;
    for (const q of state.pieces) if (!prev.has(q.id) && conns.get(cur)!.some((a) => conns.get(q.id)!.some((b) => mates(a, b)))) { prev.set(q.id, cur); queue.push(q.id); }
  }
  if (!prev.has(to)) return null;
  const out = [to];
  while (out[0] !== from) out.unshift(prev.get(out[0])!);
  return out;
}
/** Versleept A of B naar het railstuk onder de cursor; het andere uiteinde blijft liggen. */
function dragEnd(which: 'A' | 'B', fixed: { id: number; conn: string }, w: { x: number; y: number }) {
  let best = -1, bd = Math.max(60, 30 / state.view.s);
  for (const q of state.pieces) for (const sm of worldSamples(q)) { const d = Math.hypot(sm.x - w.x, sm.y - w.y); if (d < bd) { bd = d; best = q.id; } }
  if (best < 0) return;
  const path = pathBetween(fixed.id, best);
  if (!path) return;
  const ids = new Set(path), chain = chainOf(state.pieces, ids);
  if (!chain) return;
  // richt de rij zo dat het vaste uiteinde zijn letter houdt
  const n = chain.length - 1;
  const startsAtFixed = n ? chain[0].id === fixed.id : chain[0].entry === fixed.conn;
  const fromFixed = startsAtFixed ? chain : [...chain].reverse().map((c) => ({ ...c, entry: c.exit, exit: c.entry }));
  // een rij die bij het vaste stuk de andere kant op loopt, laat dat stuk los van zijn oude uiteinde: dat mag
  const a = which === 'B' ? fromFixed[0] : fromFixed[n];
  aEnd = which === 'B' ? { id: a.id, conn: fromFixed[0].entry } : { id: a.id, conn: fromFixed[n].exit };
  sel.clear(); for (const id of ids) sel.add(id);
  selConn = null;
  render();
}

// Muis en toetsen
type Drag =
  | { kind: 'pan'; x: number; y: number }
  | { kind: 'vertex'; i: number }
  | { kind: 'layout'; x: number; y: number; moved: boolean }
  | { kind: 'hole'; id: number; dx: number; dy: number }
  | { kind: 'holeSize'; id: number }
  | { kind: 'marquee'; x0: number; y0: number }
  | { kind: 'end'; which: 'A' | 'B'; fixed: { id: number; conn: string } }
  | { kind: 'scenery'; id: number; dx: number; dy: number; moved: boolean }
  | { kind: 'area'; id: number; x: number; y: number; moved: boolean }
  | { kind: 'apt'; id: number; i: number; moved: boolean }
  | { kind: 'brush' }
  | { kind: 'draw'; from: WorldConn; x: number; y: number; moved: boolean; key: string }
  | null;
let drag: Drag = null;
let lastClick = { i: -1, t: 0 };
const local = (e: PointerEvent | WheelEvent) => {
  const r = svg.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
};
svg.addEventListener('pointerdown', (e) => {
  commitEdit();
  const el = e.target as Element;
  const p = local(e);
  const pieceEl = el.closest('[data-piece]');
  if (state.mode === 'table' && areaTool) {
    const w = toWorld(p.x, p.y), pts = areaTool.pts, lastPt = pts[pts.length - 1], min = AREAS[areaTool.kind].line ? 2 : 3;
    const close = (q: Pt | undefined) => !!q && Math.hypot(q.x - w.x, q.y - w.y) * state.view.s < 12;
    if (pts.length >= min && (close(lastPt) || (!AREAS[areaTool.kind].line && close(pts[0])))) return finishArea();
    if (!close(lastPt)) pts.push({ x: Math.round(w.x), y: Math.round(w.y) });
    return render();
  }
  if (state.mode === 'table' && brush) {
    snapshot(true);
    if (brush === 'paint') state.surface = fitSurface(state.surface, state.table);
    else state.terrain = fitTerrain(state.terrain, state.table);
    drag = { kind: 'brush' };
    svg.setPointerCapture(e.pointerId);
    return stroke(toWorld(p.x, p.y));
  }
  if (el.hasAttribute('data-edge')) return startEdit(Number(el.getAttribute('data-edge')));
  const sigEl = el.closest('[data-signal]');
  if (sigEl) {
    const sg = state.signals.find((x) => x.id === Number(sigEl.getAttribute('data-signal')));
    if (sg && state.mode === 'drive') { sg.red = !sg.red; station.send({ kind: 'accessory', protocol: 'mm2', address: signalAddress(sg), position: sg.red ? 0 : 1 }); save(); startLoop(); }
    else if (sg && state.mode === 'track') { selSignal = sg.id; sel.clear(); selConn = null; }
    return render();
  }
  selSignal = null;
  const scEl = el.closest('[data-scenery]');
  if (scEl && state.mode === 'table') {
    const it = state.scenery.find((x) => x.id === Number(scEl.getAttribute('data-scenery')));
    if (!it) return;
    const w = toWorld(p.x, p.y);
    selScenery = it.id; sel.clear(); selConn = null;
    drag = { kind: 'scenery', id: it.id, dx: it.x - w.x, dy: it.y - w.y, moved: false };
    svg.setPointerCapture(e.pointerId);
    return render();
  }
  selScenery = null;
  if (state.mode === 'table' && selArea != null && (el.hasAttribute('data-apt') || el.hasAttribute('data-amid'))) {
    const a = state.areas.find((x) => x.id === selArea)!;
    const w = toWorld(p.x, p.y), min = AREAS[a.kind].line ? 2 : 3;
    if (el.hasAttribute('data-amid')) {
      snapshot();
      const i = Number(el.getAttribute('data-amid')) + 1;
      a.pts.splice(i, 0, { x: Math.round(w.x), y: Math.round(w.y) });
      drag = { kind: 'apt', id: a.id, i, moved: true };
    } else {
      const i = Number(el.getAttribute('data-apt')), now = performance.now();
      // double-click a point to remove it (pointer capture swallows the browser's own dblclick)
      if (lastClick.i === 1000 + i && now - lastClick.t < 400 && a.pts.length > min) {
        snapshot(); a.pts.splice(i, 1); lastClick = { i: -1, t: 0 }; save(); return render();
      }
      lastClick = { i: 1000 + i, t: now };
      drag = { kind: 'apt', id: a.id, i, moved: false };
    }
    svg.setPointerCapture(e.pointerId);
    return render();
  }
  const arEl = el.closest('[data-area]');
  if (arEl && state.mode === 'table' && !pieceEl) {
    const w = toWorld(p.x, p.y);
    selArea = Number(arEl.getAttribute('data-area')); sel.clear(); selConn = null;
    drag = { kind: 'area', id: selArea, x: w.x, y: w.y, moved: false };
    svg.setPointerCapture(e.pointerId);
    return render();
  }
  selArea = null;
  if (el.hasAttribute('data-end')) {
    const chain = selChain();
    if (!chain) return;
    const which = el.getAttribute('data-end') as 'A' | 'B', n = chain.length - 1;
    aEnd = { id: chain[0].id, conn: chain[0].entry };
    drag = { kind: 'end', which, fixed: which === 'B' ? { id: chain[0].id, conn: chain[0].entry } : { id: chain[n].id, conn: chain[n].exit } };
    svg.setPointerCapture(e.pointerId);
    return;
  }
  if (el.hasAttribute('data-conn')) {
    const [piece, conn] = el.getAttribute('data-conn')!.split(':');
    selConn = { piece: Number(piece), conn }; sel.clear(); last = null;
    const from = ana.open.find((c) => c.piece === Number(piece) && c.conn === conn);
    render();
    if (from) { drag = { kind: 'draw', from, x: p.x, y: p.y, moved: false, key: '' }; svg.setPointerCapture(e.pointerId); }
    return;
  }
  if (el.hasAttribute('data-hole-size')) drag = { kind: 'holeSize', id: Number(el.getAttribute('data-hole-size')) };
  else if (el.hasAttribute('data-hole')) {
    const h = state.holes.find((x) => x.id === Number(el.getAttribute('data-hole')))!, w = toWorld(p.x, p.y);
    drag = { kind: 'hole', id: h.id, dx: h.x - w.x, dy: h.y - w.y };
  } else if (el.hasAttribute('data-v')) {
    // Dubbelklik zelf herkennen: door de pointer capture komt er geen dblclick op het hoekpunt aan.
    const i = Number(el.getAttribute('data-v')), now = performance.now();
    if (lastClick.i === i && now - lastClick.t < 400 && state.table.length > 3) {
      state.table.splice(i, 1); lastClick = { i: -1, t: 0 }; return changed();
    }
    lastClick = { i, t: now };
    drag = { kind: 'vertex', i };
  } else if (el.hasAttribute('data-mid')) {
    const i = Number(el.getAttribute('data-mid'));
    const w = toWorld(p.x, p.y);
    state.table.splice(i + 1, 0, { x: snap(w.x, state.grid), y: snap(w.y, state.grid) });
    drag = { kind: 'vertex', i: i + 1 };
    render();
  } else if (pieceEl && state.mode === 'drive') {
    const id = Number(pieceEl.getAttribute('data-piece'));
    if (C_TRACK[state.pieces.find((q) => q.id === id)!.article].category === 'wissel') {
      switches[id] = (switches[id] ?? 0) + 1;
      station.send({ kind: 'accessory', protocol: 'mm2', address: turnoutAddress(id), position: switches[id] % 2 === 0 ? 1 : 0 });
      render();
    }
    return;
  } else if (pieceEl && state.mode === 'track') {
    const id = Number(pieceEl.getAttribute('data-piece'));
    if (ui.pane !== 'parts') setPane('parts');
    if (e.shiftKey) { if (sel.has(id)) sel.delete(id); else sel.add(id); return render(); }
    if (!sel.has(id)) { sel.clear(); sel.add(id); }
    drag = { kind: 'layout', x: p.x, y: p.y, moved: false };
    render();
  } else {
    if (state.mode === 'track' && e.shiftKey) drag = { kind: 'marquee', x0: p.x, y0: p.y };
    else {
      if (sel.size || selScenery != null || selArea != null) { sel.clear(); render(); }
      drag = { kind: 'pan', x: p.x, y: p.y }; svg.classList.add('pan');
    }
  }
  svg.setPointerCapture(e.pointerId);
});
svg.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (e.buttons === 0) return cancelDrag(); // de knop is losgelaten zonder dat we het merkten
  const p = local(e);
  if (drag.kind === 'end') return dragEnd(drag.which, drag.fixed, toWorld(p.x, p.y));
  if (drag.kind === 'brush') return stroke(toWorld(p.x, p.y));
  if (drag.kind === 'apt') {
    const d = drag, a = state.areas.find((x) => x.id === d.id), w = toWorld(p.x, p.y);
    if (!a) return;
    if (!d.moved) { snapshot(); d.moved = true; }
    a.pts[d.i] = { x: Math.round(w.x), y: Math.round(w.y) };
    return render();
  }
  if (drag.kind === 'area') {
    const d = drag, a = state.areas.find((x) => x.id === d.id), w = toWorld(p.x, p.y);
    if (a && Math.hypot(w.x - d.x, w.y - d.y) * state.view.s > 3) {
      if (!d.moved) snapshot();
      d.moved = true;
      a.pts = a.pts.map((q) => ({ x: Math.round(q.x + w.x - d.x), y: Math.round(q.y + w.y - d.y) }));
      d.x = w.x; d.y = w.y; render();
    }
    return;
  }
  if (drag.kind === 'scenery') {
    const d = drag, it = state.scenery.find((x) => x.id === d.id), w = toWorld(p.x, p.y);
    if (it) {
      if (!d.moved) snapshot();
      d.moved = true;
      const sn = snapPlatform(it.kind, w, state.pieces);
      if (sn) Object.assign(it, sn); else { it.x = Math.round(w.x + d.dx); it.y = Math.round(w.y + d.dy); }
      render();
    }
    return;
  }
  if (drag.kind === 'draw') {
    if (!drag.moved && Math.hypot(p.x - drag.x, p.y - drag.y) < 5) return;
    drag.moved = true;
    const w = toWorld(p.x, p.y), from = drag.from, reach = 28 / state.view.s;
    // hangt de cursor boven een ander open uiteinde, dan daar precies op aansluiten
    const to = ana.open.filter((c) => c !== from && Math.hypot(c.x - w.x, c.y - w.y) <= reach)
      .sort((a, b) => Math.hypot(a.x - w.x, a.y - w.y) - Math.hypot(b.x - w.x, b.y - w.y))[0] ?? null;
    // hangt de cursor boven een bestaand spoor, dan daar een wissel in zetten en op de aftakking aansluiten
    const over = to ? undefined : state.pieces.find((q) => q.id !== from.piece && worldSamples(q).some((m) => Math.hypot(m.x - w.x, m.y - w.y) < 24));
    const key = to ? `${to.piece}:${to.conn}` : over ? `wissel:${over.id}` : '';
    if (over && key !== drag.key) ghost = turnoutInto(over, from, w);
    if (over && ghost?.swap) { drag.key = key; return drawGhost(); }
    if (!to || key !== drag.key) {
      const left = remaining(), curve = drawCurve(from, left);
      ghost = drawPath(state.pieces, from, w, to, state.table, state.holes, curve, 900000, left);
    }
    drag.key = key;
    return drawGhost();
  }
  if (drag.kind === 'pan') {
    state.view.cx -= (p.x - drag.x) / state.view.s;
    state.view.cy += (p.y - drag.y) / state.view.s;
    drag.x = p.x; drag.y = p.y;
    render();
  } else if (drag.kind === 'vertex') {
    const w = toWorld(p.x, p.y);
    state.table[drag.i] = { x: snap(w.x, state.grid), y: snap(w.y, state.grid) };
    ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
    render();
  } else if (drag.kind === 'hole' || drag.kind === 'holeSize') {
    const w = toWorld(p.x, p.y), id = drag.id, g = state.grid;
    const h = state.holes.find((x) => x.id === id)!;
    if (drag.kind === 'hole') { h.x = snap(w.x + drag.dx, g); h.y = snap(w.y + drag.dy, g); }
    else if (h.kind === 'rect') { h.w = Math.max(100, snap(2 * (w.x - h.x), g)); h.h = Math.max(100, snap(2 * (w.y - h.y), g)); }
    else h.r = Math.max(50, snap(Math.hypot(w.x - h.x, w.y - h.y), g));
    ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
    render();
  } else if (drag.kind === 'marquee') {
    const k = $<HTMLElement>('#kader');
    Object.assign(k.style, { display: 'block', left: `${Math.min(p.x, drag.x0)}px`, top: `${Math.min(p.y, drag.y0)}px`, width: `${Math.abs(p.x - drag.x0)}px`, height: `${Math.abs(p.y - drag.y0)}px` });
  } else {
    if (!drag.moved && Math.hypot(p.x - drag.x, p.y - drag.y) < 4) return;
    if (!drag.moved) { snapshot(); drag.moved = true; last = null; }
    const dx = (p.x - drag.x) / state.view.s, dy = -(p.y - drag.y) / state.view.s;
    state.pieces = state.pieces.map((q) => (sel.has(q.id) ? { ...q, x: q.x + dx, y: q.y + dy } : q));
    drag.x = p.x; drag.y = p.y;
    ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
    render();
  }
});
/** Breekt elke lopende sleepactie af en haalt de voorvertoning weg. */
function cancelDrag() {
  drag = null; ghost = null; carry = null;
  document.body.classList.remove('sleept');
  svg.classList.remove('pan');
  $<HTMLElement>('#kader').style.display = 'none';
  render();
}
svg.addEventListener('pointercancel', cancelDrag);
window.addEventListener('pointercancel', () => { if (carry) cancelDrag(); });
window.addEventListener('blur', () => { if (drag || carry || ghost) cancelDrag(); });
svg.addEventListener('pointerup', (e) => {
  if (drag?.kind === 'draw') {
    const done = drag.moved ? ghost : null;
    drag = null; ghost = null;
    if (done?.pieces.length) commitGhost(done.pieces, null, done.swap);
    else drawGhost();
    return;
  }
  if (drag?.kind === 'end') { drag = null; return render(); }
  if (drag?.kind === 'scenery' || drag?.kind === 'area' || drag?.kind === 'brush' || drag?.kind === 'apt') { drag = null; save(); return render(); }
  if (drag?.kind === 'marquee') {
    const p = local(e), a = toWorld(Math.min(p.x, drag.x0), Math.max(p.y, drag.y0)), b = toWorld(Math.max(p.x, drag.x0), Math.min(p.y, drag.y0));
    for (const q of state.pieces) if (worldSamples(q).some((w) => w.x >= a.x && w.x <= b.x && w.y >= a.y && w.y <= b.y)) sel.add(q.id);
    $<HTMLElement>('#kader').style.display = 'none';
    drag = null; selConn = null;
    return render();
  }
  if (drag?.kind === 'layout' && drag.moved) {
    // een verplaatst deel klikt vast op een open uiteinde in de buurt
    if (sel.size < state.pieces.length) state.pieces = snapGroup(state.pieces, sel, Math.max(25, 14 / state.view.s));
    drag = null;
    return changed();
  }
  if (drag && drag.kind !== 'pan' && drag.kind !== 'layout') { save(); renderTableForm(); }
  drag = null; svg.classList.remove('pan');
});
svg.addEventListener('wheel', (e) => {
  e.preventDefault();
  const p = local(e), before = toWorld(p.x, p.y);
  state.view.s = Math.min(6, Math.max(0.05, state.view.s * Math.exp(-e.deltaY * 0.0015)));
  const after = toWorld(p.x, p.y);
  state.view.cx += before.x - after.x; state.view.cy += before.y - after.y;
  render();
}, { passive: false });
window.addEventListener('keydown', (e) => {
  if ((e.target as Element).matches('input,select')) return;
  if (is3d) { if (e.key === 'Escape' && cabId != null) leaveCab(); return; } // 3D is for viewing only
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); return undo(); }
  const key = e.key.toLowerCase();
  if (state.mode === 'table') {
    if (key === 'q' && selScenery != null) rotateSel(15);
    if (key === 'e' && selScenery != null) rotateSel(-15);
    if ((e.key === 'Delete' || e.key === 'Backspace') && (selScenery != null || selArea != null)) { e.preventDefault(); removeSelected(); }
    if (e.key === 'Enter' && areaTool) finishArea();
    if (e.key === 'Escape') { cancelDrag(); areaTool = null; setBrush(null); selScenery = null; selArea = null; note = ''; render(); }
    return;
  }
  if (state.mode !== 'track') return;
  if ((e.metaKey || e.ctrlKey) && key === 'a') { e.preventDefault(); return selectAll(); }
  if (key === 'r') { if (carry) { carry.rot = (carry.rot + 30) % 360; return moveCarry(); } flip(); }
  if (key === 'q') rotateSel(15);
  if (key === 'e') rotateSel(-15);
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSelected(); }
  if (e.key === 'Escape') { sel.clear(); cancelDrag(); note = ''; render(); }
});

// Maat intypen op een zijde
let editing = -1;
function startEdit(i: number) {
  const a = state.table[i], b = state.table[(i + 1) % state.table.length];
  const el = svg.querySelector(`[data-edge="${i}"]`)!.getBoundingClientRect();
  const host = svg.getBoundingClientRect();
  editing = i;
  edit.value = String(Math.round(Math.hypot(b.x - a.x, b.y - a.y) * 10) / 10);
  edit.style.left = `${el.left + el.width / 2 - host.left}px`;
  edit.style.top = `${el.top + el.height / 2 - host.top}px`;
  edit.style.display = 'block';
  setTimeout(() => { edit.focus(); edit.select(); });
}
function commitEdit() {
  if (editing < 0) return;
  const v = Number(edit.value.replace(',', '.'));
  if (v > 0) state.table = resizeEdge(state.table, editing, v);
  editing = -1; edit.style.display = 'none'; renderTableForm(); changed();
}
edit.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') commitEdit();
  if (e.key === 'Escape') { editing = -1; edit.style.display = 'none'; }
});
edit.addEventListener('blur', commitEdit);

// Panelen
const num = (id: string) => Math.max(100, Number($<HTMLInputElement>(id).value) || 0);
for (const key of ['rechthoek', 'l', 'u'] as const)
  $(`#vorm-${key}`).addEventListener('click', () => {
    state.table = presets[key](num('#breedte'), num('#diepte'));
    fit(); renderTableForm(); changed();
  });
$('#passend').addEventListener('click', () => { if (is3d) v3?.resetView(); else { fit(); render(); } });
const gridSel = $<HTMLSelectElement>('#raster');
gridSel.value = String(state.grid);
gridSel.addEventListener('change', () => { state.grid = Number(gridSel.value); save(); });
function setMode(m: Mode) {
  commitEdit(); cancelDrag();
  if (state.mode === 'drive' && m !== 'drive') { runningIds.clear(); state.trains.forEach(tellSpeed); if (cabId != null) leaveCab(); }
  state.mode = m; sel.clear(); selConn = null; selScenery = null; selArea = null; selSignal = null;
  areaTool = null; setBrush(null); note = '';
  save(); render();
  if (m === 'drive') renderTrains();
}
for (const m of MODES) $(`#mode-${m}`).addEventListener('click', () => setMode(m));
// sidebars fold away with the handle on their inner edge
for (const side of ['left', 'right'] as const)
  $(`#toggle-${side}`).addEventListener('click', () => {
    ui[side] = !ui[side]; saveUi();
    const b = $<HTMLButtonElement>(`#toggle-${side}`);
    b.textContent = (side === 'left') === ui[side] ? '‹' : '›';
    b.title = ui[side] ? 'Hide panel' : 'Show panel';
    render();
    setTimeout(() => { if (is3d) v3?.resize(); }, 260);
  });
for (const side of ['left', 'right'] as const) {
  const b = $<HTMLButtonElement>(`#toggle-${side}`);
  b.textContent = (side === 'left') === ui[side] ? '‹' : '›';
  b.title = ui[side] ? 'Hide panel' : 'Show panel';
}
// sections remember whether they are open
for (const d of document.querySelectorAll<HTMLDetailsElement>('details.sec')) {
  if (d.id in ui.open) d.open = ui.open[d.id];
  d.addEventListener('toggle', () => { ui.open[d.id] = d.open; saveUi(); });
}
// each wheel names the button under the cursor in its caption
const brushSize = $<HTMLInputElement>('#brush-r');
const capText = (b: HTMLButtonElement) => (b.id === 'tw-bigger' || b.id === 'tw-smaller' ? `${b.dataset.label} · now ${brushSize.value} mm` : b.dataset.label!);
for (const wheel of document.querySelectorAll<HTMLElement>('.wheel')) {
  const cap = wheel.querySelector<HTMLElement>('.cap')!;
  for (const b of wheel.querySelectorAll<HTMLButtonElement>('button')) {
    b.setAttribute('aria-label', b.dataset.label!);
    b.title = b.dataset.label!;
    const show = () => { cap.textContent = capText(b); };
    b.addEventListener('pointerenter', show); b.addEventListener('focus', show);
    b.addEventListener('pointerleave', () => { cap.textContent = cap.dataset.default!; });
    b.addEventListener('blur', () => { cap.textContent = cap.dataset.default!; });
  }
}
$('#tw-select').addEventListener('click', () => { setBrush(null); areaTool = null; note = ''; render(); });
for (const [id, k] of [['tw-raise', 'op'], ['tw-lower', 'af'], ['tw-smooth', 'glad']] as const)
  $(`#${id}`).addEventListener('click', () => { setBrush(brush === k ? null : k); note = brush ? 'Drag over the table to sculpt the terrain. Esc or the arrow on the wheel stops.' : ''; render(); });
$('#tw-delete').addEventListener('click', () => { if (selScenery != null || selArea != null) removeSelected(); else { note = 'Select an object or area first.'; render(); } });
$('#tw-rotate').addEventListener('click', () => { if (selScenery != null) rotateSel(-15); else { note = 'Select a tree, building or platform to rotate it.'; render(); } });
for (const [id, d] of [['tw-bigger', 40], ['tw-smaller', -40]] as const)
  $(`#${id}`).addEventListener('click', (e) => {
    brushSize.value = String(Math.max(80, Math.min(450, Number(brushSize.value) + d)));
    $<HTMLElement>('#twheel .cap').textContent = capText(e.currentTarget as HTMLButtonElement);
  });
$('#tw-undo').addEventListener('click', undo);
$('#status-x').addEventListener('click', () => { note = ''; render(); });
function setPane(p: 'parts' | 'proposals') {
  ui.pane = p; saveUi();
  $<HTMLElement>('#palet').hidden = p !== 'parts';
  $<HTMLElement>('#voorstellen').hidden = p !== 'proposals';
  document.body.dataset.pane = p;
}
$('#pane-parts').addEventListener('click', () => setPane('parts'));
$('#pane-props').addEventListener('click', () => setPane('proposals'));
/** The selected object or area in the Table tab, with its properties. */
function renderObjSel() {
  const box = $<HTMLElement>('#obj-sel');
  const it = state.mode === 'table' ? state.scenery.find((x) => x.id === selScenery) : undefined;
  const ar = state.mode === 'table' ? state.areas.find((x) => x.id === selArea) : undefined;
  box.hidden = !it && !ar;
  if (!it && !ar) { box.dataset.key = ''; return; }
  const key = it ? `s${it.id}` : `a${ar!.id}`;
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  if (it) {
    box.innerHTML = `<b>${kindOf(it.kind)!.name}</b> selected. Drag it to move it; rotate it with the wheel or Q and E.<div class="row wrap"><button data-o="del">Delete</button></div>`;
    return;
  }
  const def = AREAS[ar!.kind], w = ar!.width ?? def.width;
  box.innerHTML = `<b>${def.name}</b> selected. Drag a point to reshape; click a small circle to add a point; double-click a point to remove it.` +
    (def.line ? `<div class="row"><label for="ar-w">Width</label><input id="ar-w" type="range" min="20" max="300" step="5" value="${w}"><input id="ar-wn" type="number" min="20" max="300" step="5" value="${w}"><span class="mm">mm</span></div>` : '') +
    `<label class="check" style="font-weight:400;margin:6px 0 0"><input type="checkbox" id="ar-round" ${ar!.round ? 'checked' : ''}> Round corners</label>` +
    `<div class="row wrap"><button data-o="del">Delete</button></div>`;
}
$('#obj-sel').addEventListener('click', (e) => {
  if ((e.target as HTMLElement).dataset.o === 'del') { removeSelected(); $<HTMLElement>('#obj-sel').dataset.key = ''; }
});
$('#obj-sel').addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement, a = state.areas.find((x) => x.id === selArea);
  if (!a) return;
  if (el.id === 'ar-w' || el.id === 'ar-wn') {
    a.width = Math.max(20, Math.min(300, Number(el.value) || 20));
    const other = $<HTMLInputElement>(el.id === 'ar-w' ? '#ar-wn' : '#ar-w');
    if (other) other.value = String(a.width);
  }
  if (el.id === 'ar-round') a.round = el.checked;
  save(); render();
});
$('#flip').addEventListener('click', flip);
$('#selall').addEventListener('click', selectAll);
$('#rotl').addEventListener('click', () => rotateSel(15));
$('#rotr').addEventListener('click', () => rotateSel(-15));
$('#mirror').addEventListener('click', mirrorSel);
$('#del').addEventListener('click', removeSelected);
$('#undo').addEventListener('click', undo);
$('#oval').addEventListener('click', loadOval);
$('#clear').addEventListener('click', () => { ghost = null; drag = null; carry = null; if (!state.pieces.length) return render(); snapshot(); state.pieces = []; selConn = null; last = null; sel.clear(); changed(); });

const groups: [string, string][] = [['recht', 'Straight'], ['bocht', 'Curves'], ['wissel', 'Turnouts'], ['kruising', 'Crossings'], ['stootblok', 'Buffer stops']];
const thumbs = new Map<string, string>();
let paletteKey = '';
function renderPalette() {
  const target = state.pieces.find((p) => p.id === one());
  // welke stukken passen op de plek van het geselecteerde stuk?
  const hemmed = target ? matedConnectors(target, state.pieces).length >= 2 : false;
  const left = remaining();
  const fits = new Set(target && hemmed ? Object.keys(C_TRACK).filter((a) => replacements(target, state.pieces, a).length > 0 && (!left || left[a] > 0 || a === target.article)) : []);
  const row = (article: string) => {
    const p = C_TRACK[article], fav = state.favorites.includes(article);
    if (!thumbs.has(article)) {
      const b = bounds(p), k = 0.2;
      thumbs.set(article, `<svg viewBox="${b.x} ${b.y} ${b.w} ${b.h}" width="${(b.w * k).toFixed(0)}" height="${(b.h * k).toFixed(0)}">${renderPiece(p, { connectors: false })}</svg>`);
    }
    const inv = state.inventory, rest = (inv.stock[article] ?? 0) - (ana.counts.get(article) ?? 0);
    const badge = inv.enabled ? `<em class="rest${rest <= 0 ? ' op' : ''}">${rest > 0 ? `${rest} left` : rest < 0 ? `${-rest} short` : inv.stock[article] > 0 ? 'all used' : 'not owned'}</em>` : '';
    const dim = (hemmed && !fits.has(article)) || (state.own.build && inv.enabled && !hemmed && rest <= 0 && !(inv.stock[article] > 0)) ? ' dim' : '';
    return `<div class="stuk${dim}" role="button" tabindex="0" data-add="${article}" title="${p.name}">${thumbs.get(article)}<span><b>${article}</b>${p.name}${badge}</span><button class="ster${fav ? ' aan' : ''}" data-fav="${article}" title="${fav ? 'Remove from favourites' : 'Add to favourites'}" aria-pressed="${fav}">${fav ? '★' : '☆'}</button></div>`;
  };
  let top = '';
  if (target) {
    const others = [...fits].filter((a) => a !== target.article);
    top = `<div class="keuze"><b>${target.article}</b> selected. Click a piece to replace it${hemmed ? '' : '; any piece fits an open end'}.</div>`;
    if (hemmed) top += `<h2>Fits this spot</h2>${others.map(row).join('') || '<div class="hint">No other piece has exactly this shape.</div>'}`;
    const pairs = pairsFor(target);
    if (pairs.length) top += `<h2>Two pieces instead</h2>` + pairs.map((pr, i) => pairRow(pr, i)).join('');
  } else if (sel.size > 1) top = `<div class="keuze"><b>${sel.size} pieces</b> selected. Drag to move, or use the tool wheel.</div>`;
  const favs = state.favorites.filter((a) => C_TRACK[a]);
  $('#palet').innerHTML = top + (favs.length ? `<h2>Favourites</h2>${favs.map(row).join('')}` : '') +
    groups.map(([cat, title]) => `<h2>${title}</h2>` + Object.values(C_TRACK).filter((p) => p.category === cat).map((p) => row(p.article)).join('')).join('') +
    `<h2>Signals</h2><div class="stuk" data-obj="sein" title="Drag onto a joint in the track"><svg viewBox="-12 -20 24 40" width="22" height="36"><rect x="-7" y="-16" width="14" height="26" rx="4" fill="#22272b"/><circle cy="-8" r="4.5" fill="#e0342c"/><circle cy="3" r="4.5" fill="#2fb35a"/><rect x="-1.2" y="10" width="2.4" height="9" fill="#22272b"/></svg><span><b>Light signal</b>Drag onto the track<em class="rest">red / green</em></span></div>`;
  if (target) $('#right-body').scrollTop = 0;
}
renderPalette();
/** Pairs of pieces that can take the place of the selected one (cached: the search takes a moment). */
let pairMemo: { pieces: Placed[]; id: number; own: boolean; out: [Placed, Placed][] } | null = null;
function pairsFor(target: Placed): [Placed, Placed][] {
  const own = state.own.build && state.inventory.enabled;
  if (pairMemo && pairMemo.pieces === state.pieces && pairMemo.id === target.id && pairMemo.own === own) return pairMemo.out;
  const left = remaining();
  // with "own pieces only", both pieces must be in stock (the replaced piece comes back into stock)
  const have = (a: string, n = 1) => !left || (left[a] ?? 0) + (a === target.article ? 1 : 0) >= n;
  const arts = Object.keys(C_TRACK).filter((a) => have(a));
  const all = pairReplacements(target, state.pieces, arts, state.nextId).filter(([p, q]) => have(p.article, p.article === q.article ? 2 : 1));
  // turnouts and crossings first: those are the interesting swaps
  const rank = (pr: [Placed, Placed]) => (pr.some((p) => ['wissel', 'kruising'].includes(C_TRACK[p.article].category)) ? 0 : 1);
  const out = all.sort((a, b) => rank(a) - rank(b)).slice(0, 24);
  pairMemo = { pieces: state.pieces, id: target.id, own, out };
  return out;
}
function pairRow(pr: [Placed, Placed], i: number): string {
  const cs = pr.flatMap(worldConnectors), m = 30;
  const x0 = Math.min(...cs.map((c) => c.x)) - m, x1 = Math.max(...cs.map((c) => c.x)) + m, y0 = Math.min(...cs.map((c) => -c.y)) - m, y1 = Math.max(...cs.map((c) => -c.y)) + m;
  const k = Math.min(0.2, 90 / (x1 - x0));
  const svg = `<svg viewBox="${x0} ${y0} ${x1 - x0} ${y1 - y0}" width="${((x1 - x0) * k).toFixed(0)}" height="${((y1 - y0) * k).toFixed(0)}">${pr.map((p, j) => `<g ${xf(p)} opacity="${j ? 0.75 : 1}">${renderPiece(C_TRACK[p.article], { connectors: false })}</g>`).join('')}</svg>`;
  return `<div class="stuk" role="button" tabindex="0" data-pair="${i}" title="Replace by ${pr[0].article} and ${pr[1].article}">${svg}<span><b>${pr[0].article} + ${pr[1].article}</b>${C_TRACK[pr[0].article].name} + ${C_TRACK[pr[1].article].name}</span></div>`;
}
/** Puts two pieces in the place of the selected one; any extra end (a turnout's branch) stays open. */
function replaceByPair(i: number) {
  const target = state.pieces.find((p) => p.id === one());
  const pr = target && pairsFor(target)[i];
  if (!target || !pr) return;
  snapshot();
  const z = target.z ? zOf(target) : 0;
  const lift = (p: Placed): Placed => (z ? { ...p, z: Object.fromEntries(C_TRACK[p.article].connectors.map((c) => [c.id, z])) } : p);
  const [a, b] = pr, second = { ...lift(b), id: state.nextId++ };
  state.pieces = state.pieces.map((p) => (p.id === target.id ? lift(a) : p)).concat(second);
  sel.clear(); sel.add(second.id); last = null; lastReplace = null;
  ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
  const free = ana.open.find((c) => c.piece === a.id || c.piece === second.id);
  selConn = free ? { piece: free.piece, conn: free.conn } : null;
  note = `Replaced by ${a.article} and ${b.article}.` + (free ? ' The open end is selected: add track there.' : '');
  changed();
}
/** Objects for the Table tab: landscape areas and lines, platforms, trees and buildings. */
function renderAssets() {
  $('#assets').innerHTML = `<h2>Landscape</h2>` + (Object.keys(AREAS) as AreaKind[]).map((a) => `<div class="stuk" role="button" tabindex="0" data-area-tool="${a}" title="Click, then draw on the table"><svg viewBox="0 0 30 20" width="30" height="20">${AREAS[a].line ? `<path d="M2 16C10 16 12 4 28 4" fill="none" stroke="${AREAS[a].colour}" stroke-width="6" stroke-linecap="round"/>` : `<path d="M3 5L20 2L28 12L16 18L4 15Z" fill="${AREAS[a].colour}" fill-opacity=".6" stroke="#1d2a35"/>`}</svg><span><b>${AREAS[a].name}</b>${AREAS[a].hint}</span></div>`).join('') +
    (['perron', 'boom', 'gebouw'] as const).map((grp) => `<h2>${{ perron: 'Platforms', boom: 'Trees', gebouw: 'Buildings' }[grp]}</h2>` + SCENERY.filter((k) => k.group === grp).map((k) => `<div class="stuk" data-obj="${k.id}" title="Drag onto the table"><svg viewBox="${-k.w / 2 - 4} ${-k.d / 2 - 4} ${k.w + 8} ${k.d + 8}" width="${Math.max(14, k.w * 0.2).toFixed(0)}" height="${Math.max(14, k.d * 0.2).toFixed(0)}">${sceneryShape(k.id, 2)}</svg><span><b>${k.name}</b>${k.group === 'perron' ? 'snaps beside straight track' : k.shape === 'rond' ? `⌀ ${k.w} mm` : `${k.w} × ${k.d} mm`}</span></div>`).join('')).join('');
}
$('#palet').addEventListener('click', (e) => {
  const star = (e.target as Element).closest('[data-fav]');
  if (star) {
    const a = star.getAttribute('data-fav')!;
    state.favorites = state.favorites.includes(a) ? state.favorites.filter((x) => x !== a) : [...state.favorites, a];
    save(); paletteKey = ''; render();
    return;
  }
  const pair = (e.target as Element).closest('[data-pair]');
  if (pair && !skipClick) return replaceByPair(Number(pair.getAttribute('data-pair')));
  const btn = (e.target as Element).closest('[data-add]');
  if (!btn || skipClick) return;
  if (one() != null) replacePiece(btn.getAttribute('data-add')!); else addPiece(btn.getAttribute('data-add')!);
});
$('#palet').addEventListener('keydown', (e) => {
  const el = e.target as Element;
  if ((e as KeyboardEvent).key === 'Enter' && el.matches('[data-pair]')) return replaceByPair(Number(el.getAttribute('data-pair')));
  if ((e as KeyboardEvent).key === 'Enter' && el.matches('[data-add]')) { if (one() != null) replacePiece(el.getAttribute('data-add')!); else addPiece(el.getAttribute('data-add')!); }
});

// Voorvertoning tijdens tekenen en slepen
let ghost: (Drawn & { swap?: Placed }) | null = null;
function drawCurve(from: WorldConn, left: Record<string, number> | null): string {
  const prev = state.pieces.find((q) => q.id === from.piece);
  const fav = state.favorites.find((a) => familyOf(a) === a);
  let curve = prev && C_TRACK[prev.article].category === 'bocht' ? familyOf(prev.article) : fav ?? '24130';
  if (left && !(left[curve] > 0)) curve = ['24130', '24230', '24330', '24430', '24530'].find((a) => left[a] > 0) ?? curve;
  return curve;
}
function turnoutInto(over: Placed, from: WorldConn, cursor: Pt): (Drawn & { swap?: Placed }) | null {
  const left = remaining();
  return turnoutConnect(state.pieces, over, from, cursor, state.table, state.holes, drawCurve(from, left), left, state.rules.clearance);
}
function drawGhost() {
  const g = document.getElementById('ghost');
  if (!g) return;
  if (!ghost) { g.innerHTML = ''; return; }
  const colour = ghost.clean ? (ghost.connected ? '#2f6b4a' : '#1d2a35') : '#c2553a';
  g.innerHTML = [...(ghost.swap ? [ghost.swap] : []), ...ghost.pieces].map((p) => `<g opacity=".6">${drawPiece(p)}</g>${drawLine(p, colour, 8, 0.9)}`).join('');
}
/** Zet de voorvertoning om in echte railstukken. */
function commitGhost(pieces: Placed[], snapped: { target: WorldConn; via: string } | null, swap?: Placed) {
  snapshot();
  if (swap) state.pieces = state.pieces.map((p) => (p.id === swap.id ? (p.z ? { ...swap, z: Object.fromEntries(C_TRACK[swap.article].connectors.map((c) => [c.id, zOf(p)])) } : swap) : p));
  const fresh = pieces.map((p) => ({ ...p, id: state.nextId++ }));
  state.pieces.push(...fresh);
  sel.clear(); note = '';
  const lastOne = fresh[fresh.length - 1];
  last = snapped && fresh.length === 1 ? { id: lastOne.id, target: { x: snapped.target.x, y: snapped.target.y, heading: snapped.target.heading }, via: snapped.via } : null;
  ana = analyse(state.pieces, state.table, state.holes, state.rules.clearance);
  const free = ana.open.filter((c) => c.piece === lastOne.id);
  const next = free[free.length - 1] ?? ana.open[0];
  selConn = next ? { piece: next.piece, conn: next.conn } : null;
  changed();
}

// Een railstuk uit de lijst naar de tafel slepen
let carry: { article: string; x: number; y: number; cx: number; cy: number; active: boolean; rot: number; snap: { target: WorldConn; via: string } | null } | null = null;
let skipClick = false;
function moveCarry() {
  if (!carry?.active) return;
  const r = svg.getBoundingClientRect();
  const over = document.elementFromPoint(carry.cx, carry.cy);
  if (!over || !svg.contains(over)) { ghost = null; carry.snap = null; return drawGhost(); }
  const w = toWorld(carry.cx - r.left, carry.cy - r.top);
  const hit = snapPlacement(carry.article, w, carry.rot, ana.open, 60 / state.view.s, 900000);
  carry.snap = hit.target ? { target: hit.target, via: hit.via } : null;
  const a = analyse([...state.pieces, hit.placed], state.table, state.holes);
  ghost = { pieces: [hit.placed], connected: !!hit.target, clean: !a.collisions.has(900000) && !a.outside.has(900000) };
  drawGhost();
}
$('#right-body').addEventListener('dragstart', (e) => e.preventDefault());
$('#palet').addEventListener('pointerdown', (ev) => {
  const e = ev as PointerEvent;
  const row = (e.target as Element).closest('[data-add]');
  if (!row || (e.target as Element).closest('[data-fav]') || one() != null) return;
  carry = { article: row.getAttribute('data-add')!, x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, active: false, rot: 0, snap: null };
});
window.addEventListener('pointermove', (e) => {
  if (!carry) return;
  if (e.buttons === 0) return cancelDrag();
  if (!carry.active && Math.hypot(e.clientX - carry.x, e.clientY - carry.y) < 6) return;
  carry.active = true; carry.cx = e.clientX; carry.cy = e.clientY;
  document.body.classList.add('sleept');
  moveCarry();
});
window.addEventListener('pointerup', () => {
  if (!carry) return;
  const c = carry, done = ghost;
  carry = null; ghost = null;
  document.body.classList.remove('sleept');
  if (!c.active) return;
  skipClick = true;
  setTimeout(() => (skipClick = false));
  if (done?.pieces.length) {
    if (c.snap && C_TRACK[c.article].category === 'bocht') turnLeft = c.snap.via === 'a';
    commitGhost(done.pieces, c.snap);
  } else drawGhost();
});

// Tafel: zijden en gaten met exacte maten
function renderTableForm() {
  const t = state.table, b = bbox(t);
  $('#zijden').innerHTML = t.map((a, i) => {
    const c = t[(i + 1) % t.length], horizontal = Math.abs(c.y - a.y) < Math.abs(c.x - a.x);
    return `<label class="maat"><span>Side ${i + 1} <i>${horizontal ? '↔' : '↕'}</i></span><input type="number" min="1" step="1" data-zijde="${i}" value="${Math.round(Math.hypot(c.x - a.x, c.y - a.y) * 10) / 10}"> mm</label>`;
  }).join('');
  $('#gaten').innerHTML = state.holes.map((h) => {
    const inp = (key: string, label: string, v: number) => `<label>${label}<input type="number" step="1" data-gat="${h.id}" data-key="${key}" value="${Math.round(v)}"></label>`;
    return `<div class="gat"><b>${h.kind === 'rect' ? 'Square hole' : 'Round hole'}</b><button data-gat-weg="${h.id}" title="Remove hole">×</button>
      ${inp('x', 'from left', h.x - b.x)}${inp('y', 'from bottom', h.y - b.y)}${h.kind === 'rect' ? inp('w', 'width', h.w) + inp('h', 'depth', h.h) : inp('d', 'diameter', 2 * h.r)}</div>`;
  }).join('') || '<div class="hint">No holes yet.</div>';
}
$('#zijden').addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement, v = Number(el.value);
  if (el.dataset.zijde === undefined || !(v > 0)) return renderTableForm();
  state.table = resizeEdge(state.table, Number(el.dataset.zijde), v);
  renderTableForm(); changed();
});
function addHole(kind: 'rect' | 'circle') {
  const b = bbox(state.table), id = Math.max(0, ...state.holes.map((h) => h.id)) + 1;
  const x = snap(b.x + b.w / 2, 10), y = snap(b.y + b.h / 2, 10);
  state.holes.push(kind === 'rect' ? { id, kind, x, y, w: 600, h: 600 } : { id, kind, x, y, r: 350 });
  renderTableForm(); changed();
}
$('#gat-vierkant').addEventListener('click', () => addHole('rect'));
$('#gat-rond').addEventListener('click', () => addHole('circle'));
$('#gaten').addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement, h = state.holes.find((x) => x.id === Number(el.dataset.gat)), v = Number(el.value);
  if (!h || !Number.isFinite(v)) return renderTableForm();
  const b = bbox(state.table), key = el.dataset.key;
  if (key === 'x') h.x = b.x + v;
  else if (key === 'y') h.y = b.y + v;
  else if (key === 'w' && h.kind === 'rect') h.w = Math.max(50, v);
  else if (key === 'h' && h.kind === 'rect') h.h = Math.max(50, v);
  else if (key === 'd' && h.kind === 'circle') h.r = Math.max(25, v / 2);
  renderTableForm(); changed();
});
$('#gaten').addEventListener('click', (e) => {
  const id = (e.target as HTMLElement).dataset.gatWeg;
  if (id === undefined) return;
  state.holes = state.holes.filter((h) => h.id !== Number(id));
  renderTableForm(); changed();
});
renderTableForm();
for (const k of ['generate', 'build', 'trains'] as const) {
  const box = $<HTMLInputElement>(`#own-${k}`);
  box.checked = state.own[k];
  box.addEventListener('change', () => { state.own[k] = box.checked; save(); paletteKey = ''; render(); if (state.mode === 'drive') renderTrains(); });
}
// Hoogte: hellingen en viaducten
const hInfo = (text: string) => { $<HTMLElement>('#h-info').textContent = text; };
function selectedChain() {
  const chain = selChain();
  if (!chain) hInfo('First select a continuous run of track (Shift+click or Shift+drag), without branches.');
  return chain;
}
const turned = (chain: Link[]): Link[] => [...chain].reverse().map((c) => ({ ...c, entry: c.exit, exit: c.entry }));
/** Hoogte aan het begin van de rij: die van het aansluitende spoor, anders die van het stuk zelf. */
const endHeight = (chain: Link[]) => neighbourHeight(state.pieces, chain) ?? state.pieces.find((p) => p.id === chain[0].id)?.z?.[chain[0].entry] ?? 0;
const hA = $<HTMLInputElement>('#h-a'), hB = $<HTMLInputElement>('#h-b'), hTop = $<HTMLInputElement>('#h-top');
let hKey = '?';
/** Vult de hoogtevelden in zodra de selectie verandert. */
function syncHeightForm() {
  const chain = state.mode === 'track' ? selChain() : null;
  const key = chain ? chain.map((c) => c.id).join(',') : '';
  $<HTMLElement>('#h-keuze').style.display = chain ? '' : 'none';
  if (key === hKey) return;
  hKey = key;
  if (!chain) return hInfo(sel.size ? 'This selection is not a continuous run of track without branches.' : 'Select a run of track (Shift+click or Shift+drag) to raise it.');
  const a = endHeight(chain), b = endHeight(turned(chain));
  hA.value = String(Math.round(a)); hB.value = String(Math.round(b));
  hTop.value = String(Math.round(Math.max(a, b) + state.rules.clearance));
  hInfo('');
}
function lift(kind: 'viaduct' | 'ramp' | 'zero') {
  const chain = selectedChain();
  if (!chain) return;
  const g = state.rules.grade / 100, num = (el: HTMLInputElement) => Math.max(0, Number(el.value) || 0);
  const a = num(hA), b = num(hB), top = num(hTop);
  const total = chain.reduce((n, c) => n + c.length, 0);
  let joints: number[], text: string, need = 0;
  if (kind === 'zero') { joints = chain.map(() => 0).concat(0); text = 'The selection is back on the table.'; }
  else if (kind === 'ramp') {
    joints = rampProfile(chain, a, b, g);
    need = neededLength(Math.abs(b - a), g);
    text = Math.abs(a - b) < 0.5 ? `The selection is level at ${Math.round(a)} mm.` : `Ramp from A (${Math.round(a)} mm) to B (${Math.round(b)} mm).`;
  } else {
    if (top < Math.max(a, b)) return hInfo('The top must be at least as high as A and B.');
    joints = viaductProfile(chain, a, top, b, g);
    need = neededLength(top - a, g) + neededLength(top - b, g);
    text = `Viaduct from A (${Math.round(a)} mm) over ${Math.round(top)} mm to B (${Math.round(b)} mm).`;
  }
  const steep = steepestOf(chain, joints) * 100;
  if (kind !== 'zero' && steep > 0.05) {
    text += ` Steepest part ${steep.toFixed(1)}%.`;
    if (steep > state.rules.grade + 0.05) text += ` Note: that is more than ${state.rules.grade}%. ${state.rules.grade}% needs about ${(need / 1000).toFixed(1)} m; the selection is ${(total / 1000).toFixed(1)} m.`;
  }
  snapshot();
  state.pieces = applyHeights(state.pieces, chain, joints, 0);
  const h = $<HTMLElement>('#h-info');
  h.classList.toggle('ok', steep <= state.rules.grade + 0.05);
  hInfo(text);
  changed();
}
for (const [id, kind] of [['h-viaduct', 'viaduct'], ['h-ramp', 'ramp'], ['h-zero', 'zero']] as const)
  $(`#${id}`).addEventListener('click', () => lift(kind));
const hDoel = $<HTMLSelectElement>('#h-doel'), hMax = $<HTMLSelectElement>('#h-max');
hDoel.value = String(state.rules.clearance); hMax.value = String(state.rules.grade);
hDoel.addEventListener('change', () => { state.rules.clearance = Number(hDoel.value); changed(); });
hMax.addEventListener('change', () => { state.rules.grade = Number(hMax.value); changed(); });

const partsBox = $<HTMLInputElement>('#parts');
partsBox.checked = state.showParts;
partsBox.addEventListener('change', () => { state.showParts = partsBox.checked; save(); render(); });

// Fase 4: voorraad (voorlopige invulling: aantallen per artikel, standaard uit)
function renderStock() {
  const inv = state.inventory;
  $('#voorraad').innerHTML = `<label class="check"><input type="checkbox" id="inv-on" ${inv.enabled ? 'checked' : ''}> Use inventory</label>
    <div class="hint" style="margin:6px 0 10px">When this is on, the parts list shows what you are short of, the parts on the Track tab show how many are left, and the "own pieces only" options use what you have. Accessories: ${OWNED_EXTRAS.join(', ')}.</div>
    <div class="row wrap"><button id="inv-ons">Fill in our stock</button><button id="inv-c1">Fill in C1 starter set</button><button id="inv-leeg">Clear</button></div>
    <div class="hint" style="margin:0 0 6px">${Object.values(inv.stock).reduce((n, v) => n + v, 0)} track pieces owned.</div>` +
    `<h3>Track pieces</h3>` + Object.values(C_TRACK).map((p) => `<label class="voorraad"><span><b>${p.article}</b>${p.name}</span><input type="number" min="0" step="1" data-stock="${p.article}" value="${inv.stock[p.article] ?? 0}"></label>`).join('') +
    `<h3>Rolling stock</h3><div class="hint" style="margin:0 0 6px">Locomotives and wagons you own. On the Drive tab, "Own rolling stock only" limits the trains to these.</div>` +
    [...LOCOS, ...WAGONS].sort((p, q) => Number(!!q.article) - Number(!!p.article)).map((m) => `<label class="voorraad"><span><b>${m.article ?? ('kind' in m ? 'Locomotive' : 'Wagon')}</b>${m.name}${m.note ? ` (${m.note})` : ''}</span><input type="number" min="0" step="1" data-gear="${m.id}" value="${gear()[m.id] ?? 0}"></label>`).join('');
}
$('#voorraad').addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.id === 'inv-on') state.inventory.enabled = el.checked;
  else if (el.dataset.stock) state.inventory.stock[el.dataset.stock] = Math.max(0, Math.floor(Number(el.value) || 0));
  else if (el.dataset.gear) state.gear = { ...gear(), [el.dataset.gear]: Math.max(0, Math.floor(Number(el.value) || 0)) };
  save(); render();
});
$('#voorraad').addEventListener('click', (e) => {
  const id = (e.target as Element).id;
  if (id === 'inv-ons') state.inventory.stock = { ...OWNED_STOCK };
  else if (id === 'inv-c1') Object.assign(state.inventory.stock, { '24130': 12, '24188': 2, '24172': 2 });
  else if (id === 'inv-leeg') state.inventory.stock = {};
  else return;
  save(); renderStock(); render();
});

// Decor
/** Plattegrondsymbool van een object, om (0,0); `u` is de lijndikte in mm. */
function sceneryShape(kind: string, u: number, flag = '', width?: number): string {
  const k0 = kindOf(kind);
  if (!k0) return '';
  const k = { ...k0, w: width ?? k0.w };
  const line = flag || '#1d2a35', sw = (flag ? 2.4 : 1.2) * u;
  if (k.shape === 'rond') {
    const r = k.w / 2;
    return `<circle r="${r}" fill="${k.colour}" fill-opacity=".55" stroke="${line}" stroke-width="${sw.toFixed(1)}"/><circle r="${Math.max(2.5, r * 0.12).toFixed(1)}" fill="${line}"/>`;
  }
  if (k.group === 'perron') {
    // de perronrand (witte streep) ligt aan de spoorzijde; een kap is gearceerd, een oprit loopt schuin af
    const x = -k.w / 2, y = -k.d / 2, extra = kind === 'perronkap' ? `<rect x="${x + 6}" y="${y + 9}" width="${k.w - 12}" height="${k.d - 16}" fill="#5a3a32" fill-opacity=".35" stroke="${line}" stroke-width="${(sw * 0.6).toFixed(1)}" stroke-dasharray="${(5 * u).toFixed(1)}"/>` : kind === 'perroneind' ? `<path d="M${x} ${y}L${x + k.w} ${y + k.d}M${x + k.w} ${y}L${x} ${y + k.d}" stroke="${line}" stroke-width="${(sw * 0.5).toFixed(1)}" stroke-opacity=".5"/>` : '';
    return `<rect x="${x}" y="${y}" width="${k.w}" height="${k.d}" fill="${k.colour}" stroke="${line}" stroke-width="${sw.toFixed(1)}"/><path d="M${x} ${-y - 5}H${x + k.w}" stroke="#fbfaf5" stroke-width="3.5"/>${extra}`;
  }
  return `<rect x="${-k.w / 2}" y="${-k.d / 2}" width="${k.w}" height="${k.d}" fill="${k.colour}" fill-opacity=".8" stroke="${line}" stroke-width="${sw.toFixed(1)}"/><path d="M${-k.w / 2} 0H${k.w / 2}" stroke="${line}" stroke-width="${(sw * 0.7).toFixed(1)}" stroke-opacity=".6"/>`;
}
let sceneryBad = { track: new Set<number>(), outside: new Set<number>() };
function sceneryLayer(u: number): string {
  sceneryBad = sceneryProblems(state.scenery, state.pieces, state.table, state.holes);
  return state.scenery.map((it) => {
    const bad = sceneryBad.track.has(it.id) || sceneryBad.outside.has(it.id);
    const ring = it.id === selScenery ? `<circle r="${(Math.max(widthOf(it), kindOf(it.kind)!.d) / 2 + 8 * u).toFixed(1)}" fill="none" stroke="#c2553a" stroke-width="${(1.5 * u).toFixed(1)}" stroke-dasharray="${(4 * u).toFixed(1)}"/>` : '';
    return `<g data-scenery="${it.id}" transform="translate(${it.x} ${-it.y}) rotate(${-it.rot})" style="cursor:move">${sceneryShape(it.kind, u, bad ? '#c2553a' : '', it.w)}${ring}</g>`;
  }).join('');
}

// Landschap: vlakken, lijnen en terrein
const grown = new Map<number, { key: string; items: SceneryItem[] }>();
/** De bomen en huizen waarmee de bossen en dorpen gevuld zijn. */
function grownItems(): SceneryItem[] {
  return state.areas.flatMap((a) => {
    const key = JSON.stringify(a) + '|' + state.pieces.length + '|' + ana.length.toFixed(0) + '|' + state.holes.length;
    const hit = grown.get(a.id);
    if (hit?.key === key) return hit.items;
    const items = populate(a, state.pieces, state.holes);
    grown.set(a.id, { key, items });
    return items;
  });
}
const pathOf = (pts: Pt[], closed: boolean) => `M${pts.map((q) => `${q.x} ${-q.y}`).join('L')}${closed ? 'Z' : ''}`;
// painted ground in plan: a textured picture, made in the background after each change
// (until it is ready, the plain coloured cells are shown, so the ground never disappears)
let paintPic: { key: string; url: string } | null = null, paintBusy = '';
function paintedUrl(sf: Surface): string | null {
  let sum = 0; for (let i = 0; i < sf.s.length; i++) sum = (Math.imul(sum, 31) + sf.s[i] + 1) | 0;
  const key = `${sf.x0},${sf.y0},${sf.cols},${sf.rows},${sf.cell}|${sum}`;
  if (paintPic?.key === key) return paintPic.url;
  if (paintBusy !== key) {
    paintBusy = key;
    setTimeout(() => {
      if (paintBusy !== key) return;
      try {
        const w = sf.cols * sf.cell, h = sf.rows * sf.cell, ppm = Math.min(0.7, 2400 / Math.max(w, h));
        const cv = groundCanvas({ x0: sf.x0, y0: sf.y0, w, h, ppm, code: (x, y) => surfaceAt(sf, x, y) || -1 });
        paintPic = { key, url: cv.toDataURL('image/png') };
      } catch { paintPic = null; }
      paintBusy = '';
      render();
    }, 30);
  }
  return null;
}
function landLayer(u: number): string {
  let out = '';
  const t = state.terrain, sf = state.surface;
  tun = tunnels(state.pieces, t);
  // everything on the ground is clipped to the table, holes included
  const f = (x: number) => x.toFixed(1);
  const hole = (h: Hole) => h.kind === 'rect' ? `M${f(h.x - h.w / 2)} ${f(-(h.y - h.h / 2))}h${f(h.w)}v${f(-h.h)}h${f(-h.w)}Z` : `M${f(h.x - h.r)} ${f(-h.y)}a${f(h.r)} ${f(h.r)} 0 1 0 ${f(2 * h.r)} 0a${f(h.r)} ${f(h.r)} 0 1 0 ${f(-2 * h.r)} 0Z`;
  out += `<clipPath id="ground"><path clip-rule="evenodd" d="M${state.table.map((p) => `${f(p.x)} ${f(-p.y)}`).join('L')}Z${state.holes.map(hole).join('')}"/></clipPath><g clip-path="url(#ground)" pointer-events="none">`;
  const pic = sf && !isBlank(sf) && drag?.kind !== 'brush' ? paintedUrl(sf) : null;
  if (pic && sf) out += `<image href="${pic}" x="${sf.x0}" y="${-(sf.y0 + sf.rows * sf.cell)}" width="${sf.cols * sf.cell}" height="${sf.rows * sf.cell}" preserveAspectRatio="none"/>`;
  if (sf && !isBlank(sf) && !pic) {
    // while painting: one rectangle per run of equal cells in a row (the textured picture follows when the stroke ends)
    for (let j = 0; j < sf.rows; j++) {
      let i = 0;
      while (i < sf.cols) {
        const code = sf.s[j * sf.cols + i];
        let k = i + 1;
        while (k < sf.cols && sf.s[j * sf.cols + k] === code) k++;
        if (code) out += `<rect x="${sf.x0 + i * sf.cell}" y="${-(sf.y0 + (j + 1) * sf.cell)}" width="${(k - i) * sf.cell + 0.5}" height="${sf.cell + 0.5}" fill="${SURFACES.find((x) => x.id === code)!.colour}"/>`;
        i = k;
      }
    }
  }
  if (t && !isFlat(t)) {
    // hoogte als bruine tint per rastervak: hoe hoger, hoe donkerder
    for (let j = 0; j < t.rows; j++) for (let i = 0; i < t.cols; i++) {
      const h = t.h[j * t.cols + i];
      if (h < 3) continue;
      const band = Math.ceil(h / 25);
      out += `<rect x="${t.x0 + (i - 0.5) * t.cell}" y="${-(t.y0 + (j + 0.5) * t.cell)}" width="${t.cell}" height="${t.cell}" fill="#8a6f4d" fill-opacity="${Math.min(0.78, 0.1 + band * 0.055).toFixed(2)}"/>`;
    }
  }
  out += '</g>';
  for (const a of state.areas) {
    const def = AREAS[a.kind], chosen = a.id === selArea, edge = chosen ? '#c2553a' : '#1d2a35';
    const shape = outlineOf(a);
    if (def.line) out += `<path data-area="${a.id}" d="${pathOf(shape, false)}" fill="none" stroke="${def.colour}" stroke-width="${a.width ?? def.width}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity=".85" style="cursor:move"/>` + (chosen ? `<path d="${pathOf(shape, false)}" fill="none" stroke="#c2553a" stroke-width="${(1.5 * u).toFixed(1)}" stroke-dasharray="${(5 * u).toFixed(1)}" pointer-events="none"/>` : '');
    else out += `<path data-area="${a.id}" d="${pathOf(shape, true)}" fill="${def.colour}" fill-opacity="${a.kind === 'meer' ? 0.75 : 0.16}" stroke="${edge}" stroke-width="${((chosen ? 1.8 : 0.8) * u).toFixed(1)}" stroke-dasharray="${a.kind === 'meer' ? '' : (5 * u).toFixed(1)}" style="cursor:move"/>`;
  }
  out += `<g pointer-events="none">${grownItems().map((it) => `<g transform="translate(${it.x} ${-it.y}) rotate(${-it.rot})">${sceneryShape(it.kind, u)}</g>`).join('')}</g>`;
  return out;
}
/** Bruggen, overwegen, tunnelmonden en het vlak dat getekend wordt: boven het spoor. */
function landMarks(u: number): string {
  let out = '';
  for (const c of crossings(state.areas, state.pieces)) {
    const half = c.span / 2;
    out += `<g transform="translate(${c.x.toFixed(1)} ${(-c.y).toFixed(1)}) rotate(${(-c.heading).toFixed(1)})" pointer-events="none" fill="none" stroke="${c.kind === 'brug' ? '#1d2a35' : '#c2553a'}" stroke-width="${Math.max(3, 1.6 * u).toFixed(1)}" stroke-linecap="round">` +
      (c.kind === 'brug' ? `<path d="M${-half - 10} -36L${-half} -27H${half}L${half + 10} -36M${-half - 10} 36L${-half} 27H${half}L${half + 10} 36"/>` : `<path d="M-14 -44L14 -30M-14 -30L14 -44M-14 30L14 44M-14 44L14 30"/>`) + `</g>`;
  }
  for (const q of tun.portals) out += `<g transform="translate(${q.x.toFixed(1)} ${(-q.y).toFixed(1)}) rotate(${(-q.heading).toFixed(1)})" pointer-events="none"><path d="M0 -30V30" stroke="#1d2a35" stroke-width="${Math.max(5, 2.4 * u).toFixed(1)}" stroke-linecap="round"/><path d="M-9 -30H9M-9 30H9" stroke="#1d2a35" stroke-width="${Math.max(3, 1.5 * u).toFixed(1)}"/></g>`;
  // points of the selected area, with a small circle between each pair to add one
  const ar = state.mode === 'table' ? state.areas.find((x) => x.id === selArea) : undefined;
  if (ar) {
    const closed = !AREAS[ar.kind].line, n = ar.pts.length;
    out += `<path d="${pathOf(ar.pts, closed)}" fill="none" stroke="#c2553a" stroke-width="${(0.8 * u).toFixed(1)}" stroke-dasharray="${(3 * u).toFixed(1)}" pointer-events="none"/>`;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = ar.pts[i], b = ar.pts[(i + 1) % n];
      out += `<circle data-amid="${i}" cx="${(a.x + b.x) / 2}" cy="${-(a.y + b.y) / 2}" r="${(4 * u).toFixed(1)}" fill="#fbfaf5" stroke="#c2553a" stroke-width="${u.toFixed(1)}" style="cursor:copy"/>`;
    }
    out += ar.pts.map((q, i) => `<rect data-apt="${i}" x="${q.x - 5 * u}" y="${-q.y - 5 * u}" width="${10 * u}" height="${10 * u}" fill="#c2553a" stroke="#fbfaf5" stroke-width="${u.toFixed(1)}" style="cursor:move"/>`).join('');
  }
  if (areaTool?.pts.length) {
    const def = AREAS[areaTool.kind];
    out += `<path d="${pathOf(areaTool.pts, false)}" fill="none" stroke="#c2553a" stroke-width="${(2 * u).toFixed(1)}" stroke-dasharray="${(6 * u).toFixed(1)}" pointer-events="none"/>` + areaTool.pts.map((q, i) => `<circle cx="${q.x}" cy="${-q.y}" r="${((i === 0 && !def.line ? 6 : 4) * u).toFixed(1)}" fill="${i === areaTool!.pts.length - 1 || (i === 0 && !def.line) ? '#c2553a' : '#fbfaf5'}" stroke="#c2553a" stroke-width="${u.toFixed(1)}" pointer-events="none"/>`).join('');
  }
  return out;
}
function finishArea() {
  const t = areaTool;
  areaTool = null;
  if (t && t.pts.length >= (AREAS[t.kind].line ? 2 : 3)) {
    snapshot();
    const id = Math.max(0, ...state.areas.map((a) => a.id)) + 1;
    state.areas.push({ id, kind: t.kind, pts: t.pts, round: true });
    selArea = id;
    note = `${AREAS[t.kind].name} placed. Drag to move it, Delete to remove it.`;
    save();
  } else note = '';
  render();
}
$('#assets').addEventListener('click', (e) => {
  const row = (e.target as Element).closest('[data-area-tool]');
  if (!row || skipAreaClick) return;
  setBrush(null);
  const kind = row.getAttribute('data-area-tool') as AreaKind;
  areaTool = { kind, pts: [] };
  sel.clear(); selConn = null;
  note = `Drawing a ${AREAS[kind].name.toLowerCase()}: click the ${AREAS[kind].line ? 'points of the line' : 'corners'} on the table. Click the last point again${AREAS[kind].line ? '' : ' or the first one'}, or press Enter, to finish. Esc cancels.`;
  render();
});
/** Eén kwaststreek op het terrein. */
function stroke(w: Pt) {
  const r = Number($<HTMLInputElement>('#brush-r').value);
  if (brush === 'paint' && state.surface) {
    const dist = edgeDistance(state.table, state.holes);
    paint(state.surface, w.x, w.y, r / 2, paintCode, (x, y) => dist(x, y) > 0);
  } else if (brush && brush !== 'paint' && state.terrain) sculpt(state.terrain, w.x, w.y, r, brush === 'glad' ? 12 : 7, brush, edgeLimit(state.table, state.holes));
  else return;
  render();
}
function setBrush(b: Brush | 'paint' | null) {
  brush = b;
  if (b) areaTool = null;
  for (const [id, k] of [['tw-raise', 'op'], ['tw-lower', 'af'], ['tw-smooth', 'glad']] as const) $(`#${id}`).classList.toggle('aan', b === k);
  $('#tw-select').classList.toggle('aan', !b);
  for (const el of document.querySelectorAll<HTMLElement>('[data-surf]')) el.classList.toggle('aan', b === 'paint' && Number(el.dataset.surf) === paintCode);
  svg.style.cursor = b ? 'crosshair' : '';
}
// ground surfaces: pick one and paint; Erase paints the bare table back
$('#swatches').innerHTML = SURFACES.map((x) => `<button data-surf="${x.id}" title="Paint ${x.name.toLowerCase()}"><i style="background:${x.colour}"></i>${x.name}</button>`).join('') +
  `<button data-surf="0" title="Erase the paint"><i style="background:#fbfaf5"></i>Erase</button>`;
$('#swatches').addEventListener('click', (e) => {
  const el = (e.target as Element).closest<HTMLElement>('[data-surf]');
  if (!el) return;
  const code = Number(el.dataset.surf);
  if (brush === 'paint' && paintCode === code) { setBrush(null); note = ''; return render(); }
  paintCode = code; setBrush('paint');
  note = code ? `Painting ${SURFACES.find((x) => x.id === code)!.name.toLowerCase()}: drag over the table. Esc or the arrow on the wheel stops.` : 'Erasing paint: drag over the table. Esc stops.';
  render();
});
// clearing the terrain takes the painted ground with it; the paint can also be cleared on its own
$('#terrein-wis').addEventListener('click', () => {
  if (isFlat(state.terrain) && (!state.surface || isBlank(state.surface))) return;
  snapshot(true); state.terrain = null; state.surface = null;
  note = 'Terrain and painted ground cleared. Undo brings them back.'; save(); render();
});
$('#grond-wis').addEventListener('click', () => {
  if (!state.surface || isBlank(state.surface)) return;
  snapshot(true); state.surface = null;
  note = 'Painted ground cleared. Undo brings it back.'; save(); render();
});
$<HTMLInputElement>('#terrein-glas').addEventListener('change', (e) => { glass = (e.target as HTMLInputElement).checked; render(); });

// Seinen
/** Plek van een sein: rechts van het spoor, gezien in de rijrichting waarvoor het geldt. */
function signalPose(sg: { piece: number; conn: string }) {
  const p = state.pieces.find((q) => q.id === sg.piece);
  const c = p && worldConnectors(p).find((x) => x.conn === sg.conn);
  if (!p || !c) return null;
  const h = ((c.heading - 90) * Math.PI) / 180;
  return { x: c.x + 38 * Math.cos(h), y: c.y + 38 * Math.sin(h), heading: c.heading, cx: c.x, cy: c.y, z: p.z?.[sg.conn] ?? 0 };
}
function signalSvg(sg: { id?: number; piece: number; conn: string; red: boolean }, u: number, chosen = false, ghostly = false): string {
  const f = (n: number) => n.toFixed(1);
  const q = signalPose(sg);
  if (!q) return '';
  const k = Math.max(1, 0.8 * u), col = sg.red ? '#e0342c' : '#2fb35a';
  const h = (q.heading * Math.PI) / 180, nx = -Math.sin(h) * 20, ny = Math.cos(h) * 20;
  // een dwarsstreep op de naad laat zien waar de trein stopt
  const bar = `<line x1="${f(q.cx + nx)}" y1="${f(-(q.cy + ny))}" x2="${f(q.cx - nx)}" y2="${f(-(q.cy - ny))}" stroke="${col}" stroke-width="${f(3 * k)}" stroke-linecap="round" pointer-events="none"/>`;
  const body = `<g transform="translate(${f(q.x)} ${f(-q.y)}) rotate(${f(-q.heading)}) scale(${f(k)})"><rect x="-13" y="-8" width="26" height="16" rx="5" fill="#22272b"${chosen ? ' stroke="#c2553a" stroke-width="3"' : ''}/><circle cx="${sg.red ? -5 : 5}" r="5" fill="${col}"/><circle cx="${sg.red ? 5 : -5}" r="3" fill="#4a5258"/></g>`;
  return `<g ${sg.id != null ? `data-signal="${sg.id}" style="cursor:pointer"` : 'pointer-events="none"'}${ghostly ? ' opacity=".7"' : ''}>${bar}${body}</g>`;
}
/** De naad het dichtst bij de cursor; de kant van het spoor bepaalt voor welke rijrichting het sein geldt. */
function signalSpot(w: { x: number; y: number }): { piece: number; conn: string } | null {
  let best: { piece: number; conn: string } | null = null, score = Math.max(110, 60 / state.view.s);
  for (const p of state.pieces) for (const c of worldConnectors(p)) {
    const d = Math.hypot(c.x - w.x, c.y - w.y);
    const h = ((c.heading - 90) * Math.PI) / 180, right = (w.x - c.x) * Math.cos(h) + (w.y - c.y) * Math.sin(h) > 0;
    const sc = d + (right ? 0 : 60);
    if (sc < score) { score = sc; best = { piece: p.id, conn: c.conn }; }
  }
  return best;
}
/** Staat de kop van de trein vlak voor een rood sein? */
function redAhead(train: Train): boolean {
  if (!net || !state.signals.length) return false;
  const r = net.routes[train.head.route], exit = train.head.forward ? r.to : r.from;
  const room = train.head.forward ? r.length - train.head.s : train.head.s;
  return room < 45 && state.signals.some((sg) => sg.red && sg.piece === r.piece && sg.conn === exit);
}
let skipAreaClick = false;
let carrySignal: { x: number; y: number; active: boolean; kind: string; at: { x: number; y: number; rot?: number; w?: number } | null; spot: { piece: number; conn: string } | null } | null = null;
$('#right-body').addEventListener('pointerdown', (ev) => {
  const e = ev as PointerEvent;
  const row = (e.target as Element).closest('[data-obj],[data-area-tool]');
  if (row) carrySignal = { x: e.clientX, y: e.clientY, active: false, kind: row.getAttribute('data-obj') ?? `area:${row.getAttribute('data-area-tool')}`, at: null, spot: null };
});
window.addEventListener('pointermove', (e) => {
  if (!carrySignal) return;
  if (e.buttons === 0) { carrySignal = null; document.body.classList.remove('sleept'); return drawGhost(); }
  if (!carrySignal.active && Math.hypot(e.clientX - carrySignal.x, e.clientY - carrySignal.y) < 6) return;
  carrySignal.active = true;
  document.body.classList.add('sleept');
  const r = svg.getBoundingClientRect(), over = document.elementFromPoint(e.clientX, e.clientY);
  const w = over && svg.contains(over) ? toWorld(e.clientX - r.left, e.clientY - r.top) : null;
  const g = document.getElementById('ghost');
  if (carrySignal.kind.startsWith('area:')) {
    const kind = carrySignal.kind.slice(5) as AreaKind, def = AREAS[kind];
    carrySignal.at = w ? { x: Math.round(w.x), y: Math.round(w.y) } : null;
    const shape = carrySignal.at ? outlineOf({ id: 0, kind, pts: defaultArea(kind, carrySignal.at), round: true }) : [];
    if (g) g.innerHTML = carrySignal.at ? (def.line ? `<path d="${pathOf(shape, false)}" fill="none" stroke="${def.colour}" stroke-width="${def.width}" stroke-linecap="round" opacity=".7"/>` : `<path d="${pathOf(shape, true)}" fill="${def.colour}" fill-opacity=".45" stroke="#1d2a35" stroke-width="${(1 / state.view.s).toFixed(1)}"/>`) : '';
    return;
  }
  if (carrySignal.kind !== 'sein') {
    const sn = w ? snapPlatform(carrySignal.kind, w, state.pieces) : null;
    carrySignal.at = sn ?? (w ? { x: Math.round(w.x), y: Math.round(w.y) } : null);
    if (g) g.innerHTML = carrySignal.at ? `<g transform="translate(${carrySignal.at.x} ${-carrySignal.at.y}) rotate(${-(sn?.rot ?? 0)})" opacity=".7">${sceneryShape(carrySignal.kind, 1 / state.view.s, '', sn?.w)}</g>` : '';
    return;
  }
  carrySignal.spot = w ? signalSpot(w) : null;
  if (g) g.innerHTML = carrySignal.spot ? signalSvg({ ...carrySignal.spot, red: true }, 1 / state.view.s, false, true) : '';
});
window.addEventListener('pointerup', () => {
  const c = carrySignal;
  if (!c) return;
  carrySignal = null;
  document.body.classList.remove('sleept');
  if (c.kind.startsWith('area:')) {
    if (!c.active) return; // a plain click: the list's click handler starts drawing point by point
    skipAreaClick = true; setTimeout(() => (skipAreaClick = false));
    const g = document.getElementById('ghost'); if (g) g.innerHTML = '';
    if (c.at) {
      snapshot();
      const kind = c.kind.slice(5) as AreaKind, id = Math.max(0, ...state.areas.map((a) => a.id)) + 1;
      state.areas.push({ id, kind, pts: defaultArea(kind, c.at), round: true });
      selArea = id; selScenery = null; setBrush(null); areaTool = null;
      note = `${AREAS[kind].name} placed. Drag its points to reshape it${AREAS[kind].line ? ', and set its width on the left' : ''}.`;
      save();
    }
    return render();
  }
  if (c.kind !== 'sein') {
    if (c.active && c.at) { snapshot(); const id = Math.max(0, ...state.scenery.map((x) => x.id)) + 1; state.scenery.push({ id, kind: c.kind, rot: 0, ...c.at }); selScenery = id; sel.clear(); save(); }
    else if (!c.active) note = 'Drag the object onto the table. You can then move, rotate and delete it.';
    return render();
  }
  if (!c.active) { note = 'Drag the signal onto a joint in the track. The side of the track decides which running direction it guards.'; return render(); }
  if (c.spot && !state.signals.some((sg) => sg.piece === c.spot!.piece && sg.conn === c.spot!.conn)) {
    const id = Math.max(0, ...state.signals.map((sg) => sg.id)) + 1;
    state.signals.push({ id, ...c.spot, red: true });
    selSignal = id; sel.clear();
    save();
  }
  render();
});

// Digitaal: alle opdrachten gaan via het station (logboek, en met een brug naar de Central Station)
const turnoutIds = () => state.pieces.filter((p) => C_TRACK[p.article].category === 'wissel').map((p) => p.id);
const turnoutAddress = (id: number) => state.digital.turnouts[id] ?? turnoutIds().indexOf(id) + 1;
const signalAddress = (sg: Signal) => sg.address ?? 100 + sg.id;
const locoAddress = (spec: TrainSpec) => ({ protocol: spec.protocol ?? 'mm2', address: spec.address ?? spec.id });
function tellSpeed(spec: TrainSpec) {
  station.send({ kind: 'speed', loco: locoAddress(spec), speed: runningIds.has(spec.id) ? toCsSpeed(spec.speed) : 0 });
}
function renderDigital() {
  $('#dig-status').textContent = { simulatie: 'simulation only', verbinden: 'connecting…', verbonden: 'connected to the bridge', fout: 'no connection to the bridge' }[station.state];
  $('#dig-verbind').textContent = station.state === 'verbonden' || station.state === 'verbinden' ? 'Disconnect' : 'Connect';
  const num = (kind: string, id: number, value: number) => `<input type="number" min="1" max="9999" data-adr="${kind}" data-id="${id}" value="${value}">`;
  const locs = state.trains.map((t, i) => `<div class="row"><span>Train ${i + 1} · ${locoName(t)}</span><select data-proto="${t.id}">${(['mm2', 'dcc', 'mfx'] as const).map((pr) => `<option value="${pr}"${(t.protocol ?? 'mm2') === pr ? ' selected' : ''}>${pr.toUpperCase()}</option>`).join('')}</select>${num('loc', t.id, locoAddress(t).address)}</div>`).join('');
  const wissels = turnoutIds().map((id, i) => `<div class="row"><span>Turnout ${i + 1} · ${state.pieces.find((p) => p.id === id)!.article}</span>${num('wissel', id, turnoutAddress(id))}</div>`).join('');
  const seinen = state.signals.map((sg, i) => `<div class="row"><span>Signal ${i + 1}</span>${num('sein', sg.id, signalAddress(sg))}</div>`).join('');
  const key = locs + wissels + seinen;
  const box = $<HTMLElement>('#dig-adressen');
  if (box.dataset.key !== key && !box.contains(document.activeElement)) { box.dataset.key = key; box.innerHTML = `${locs}${wissels || ''}${seinen || ''}`; }
  $('#dig-log').innerHTML = station.log.slice(0, 12).map((l) => `<div${l.sent ? ' class="uit"' : ''}><b>${l.text}</b><code>${l.hex}</code></div>`).join('') || '<div class="leeg">No commands yet.</div>';
}
station.onChange = () => { if (state.mode === 'drive') renderDigital(); };
station.onEvent((e) => { if (e.kind === 'power' && !e.on) { runningIds.clear(); renderTrains(); } });
$<HTMLInputElement>('#dig-url').value = state.digital.url;
$('#dig-verbind').addEventListener('click', () => {
  if (station.state === 'verbonden' || station.state === 'verbinden') return station.disconnect();
  state.digital.url = $<HTMLInputElement>('#dig-url').value.trim(); save();
  station.connect(state.digital.url);
});
$('#dig-stop').addEventListener('click', () => { runningIds.clear(); station.send({ kind: 'power', on: false }); renderTrains(); });
$('#dig-go').addEventListener('click', () => station.send({ kind: 'power', on: true }));
$('#dig-adressen').addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement | HTMLSelectElement;
  if (el.dataset.proto) { const t = state.trains.find((x) => x.id === Number(el.dataset.proto)); if (t) t.protocol = el.value as TrainSpec['protocol']; }
  const id = Number(el.dataset.id), v = Math.max(1, Math.round(Number(el.value) || 1));
  if (el.dataset.adr === 'loc') { const t = state.trains.find((x) => x.id === id); if (t) t.address = v; }
  if (el.dataset.adr === 'wissel') state.digital.turnouts[id] = v;
  if (el.dataset.adr === 'sein') { const sg = state.signals.find((x) => x.id === id); if (sg) sg.address = v; }
  save();
});

// Fase 5: rijden met een of meer treinen
const TRAIN_COLORS = ['#1d2a35', '#c2553a', '#2f6b9a', '#3f8f5f', '#b08a1e', '#7b4fa3'];
const colorOf = (spec: TrainSpec) => TRAIN_COLORS[state.trains.indexOf(spec) % TRAIN_COLORS.length];
function ensureSim() {
  if (!net) { net = buildNetwork(state.pieces); sims.clear(); }
  for (const id of [...sims.keys()]) if (!state.trains.some((t) => t.id === id)) sims.delete(id);
  const routes = net.routes.length, n = state.trains.length;
  if (!routes) return;
  state.trains.forEach((spec, i) => {
    const vehicles = composition(spec), key = JSON.stringify(vehicles);
    const cur = sims.get(spec.id);
    if (cur?.key === key) return;
    // andere samenstelling: de trein blijft staan waar hij is
    if (cur) { recompose(net!, cur.train, vehicles, switches); cur.key = key; return; }
    // treinen verspreid over de baan neerzetten
    const t = createTrain(net!, Math.floor((i * routes) / n) % routes, vehicles);
    stepTrain(net!, t, t.length + 5, switches);
    sims.set(spec.id, { train: t, key, waiting: false });
  });
}
function switchMarks(u: number): string {
  if (state.mode !== 'drive') return '';
  ensureSim();
  const done = new Set<number>();
  let out = '';
  for (const [key, cands] of net!.byConn) {
    if (cands.length < 2) continue;
    const pick = cands[(switches[Number(key.split(':')[0])] ?? 0) % cands.length];
    if (done.has(pick)) continue;
    done.add(pick);
    const r = net!.routes[pick], pts: string[] = [];
    for (let d = 0; d <= r.length + 0.01; d += 6) { const q = poseAt(r, Math.min(d, r.length)); pts.push(`${q.x.toFixed(1)},${(-q.y).toFixed(1)}`); }
    out += `<polyline points="${pts.join(' ')}" fill="none" stroke="#c2553a" stroke-width="${Math.max(5, 3 * u).toFixed(1)}" stroke-linecap="round" pointer-events="none"/>`;
  }
  return out;
}
function drawTrain() {
  const g = document.getElementById('dyn');
  if (!g) return;
  let out = '';
  if (state.mode === 'drive') for (const spec of state.trains) {
    const sim = sims.get(spec.id);
    if (!sim) continue;
    const colour = colorOf(spec);
    out += vehiclePoses(sim.train).map((v) => {
      // seen from above: the body in the model's colour, the roof down the middle, the train's colour as outline
      const h = v.len / 2, look = lookOf(v.model, v.loc), roof = look.roof ?? look.body;
      const steam = look.style.startsWith('steam');
      return `<g transform="translate(${v.x.toFixed(2)} ${(-v.y).toFixed(2)}) rotate(${(-v.angle).toFixed(2)})" pointer-events="none"><rect x="${-h}" y="-16.5" width="${v.len}" height="33" rx="6" fill="${look.body}" stroke="${colour}" stroke-width="3"/>` +
        (steam ? `<rect x="${-h + 30}" y="-10" width="${v.len - 42}" height="20" rx="10" fill="#3a3c40"/><circle cx="${h - 16}" r="4" fill="#111"/>` : `<rect x="${-h + 5}" y="-11" width="${v.len - 10}" height="22" rx="5" fill="${roof}" opacity=".85"/>`) +
        (v.loc && !steam ? `<rect x="${h - 9}" y="-11" width="5" height="22" rx="2" fill="#1d2730"/>` : '') + `</g>`;
    }).join('');
    const status = document.querySelector(`[data-status="${spec.id}"]`);
    if (status) status.textContent = !runningIds.has(spec.id) ? 'stopped' : sim.held ? 'waiting at a red signal' : sim.waiting ? 'waiting for the train ahead' : `running ${spec.speed} mm/s`;
  }
  g.innerHTML = out;
  if (is3d) v3?.setTrains(trainViews());
  $<HTMLElement>('#rij-info').textContent = !state.pieces.length ? 'Lay some track first.' : '';
}
function tick(t: number) {
  if (!runningIds.size || state.mode !== 'drive' || !net) { looping = false; return drawTrain(); }
  const dt = Math.min(0.05, (t - lastT) / 1000);
  lastT = t;
  const bodies = new Map([...sims].map(([id, s]) => [id, bodyPoints(s.train)]));
  for (const spec of state.trains) {
    const sim = sims.get(spec.id);
    if (!sim || !runningIds.has(spec.id)) continue;
    const others = [...bodies].filter(([id]) => id !== spec.id).flatMap(([, pts]) => pts);
    sim.held = redAhead(sim.train);
    sim.waiting = sim.held || blockedBy(net, sim.train, others, switches);
    if (!sim.waiting) { stepTrain(net, sim.train, spec.speed * dt, switches); bodies.set(spec.id, bodyPoints(sim.train)); }
  }
  drawTrain();
  requestAnimationFrame(tick);
}
function startLoop() {
  if (looping || !runningIds.size) return;
  looping = true; lastT = performance.now();
  requestAnimationFrame(tick);
}
function renderTrains() {
  ensureSim();
  renderDigital();
  const trackLen = ana.length, own = state.own.trains, have = gear(), use = gearUse(state.trains);
  const tag = (m: { article?: string; note?: string }) => (m.article ? ` · ${m.article}` : '');
  $('#treinen').innerHTML = `<h2>Trains</h2>` + state.trains.map((spec, i) => {
    const len = sims.get(spec.id)?.train.length ?? 0, on = runningIds.has(spec.id);
    const opt = (l: (typeof LOCOS)[number]) => `<option value="${l.id}"${l.id === spec.loco ? ' selected' : ''}>${l.name} (${l.len} mm)${tag(l)}</option>`;
    // een locomotief die al in een andere trein rijdt is niet meer vrij
    const freeLoco = (l: (typeof LOCOS)[number]) => l.id === spec.loco || (have[l.id] ?? 0) - (use.get(l.id) ?? 0) > 0;
    const mine = LOCOS.filter((l) => (have[l.id] ?? 0) > 0);
    const locoOpts = (mine.length ? `<optgroup label="Owned">${mine.filter((l) => !own || freeLoco(l)).map(opt).join('')}</optgroup>` : '') +
      (own ? (LOCOS.some((l) => l.id === spec.loco) && !(have[spec.loco] > 0) ? `<optgroup label="Not owned">${opt(LOCOS.find((l) => l.id === spec.loco)!)}</optgroup>` : '')
        : (['stoom', 'diesel', 'elektrisch'] as const).map((kind) => `<optgroup label="${{ stoom: 'Steam', diesel: 'Diesel', elektrisch: 'Electric' }[kind]}">${LOCOS.filter((l) => l.kind === kind && !(have[l.id] > 0)).map(opt).join('')}</optgroup>`).join(''));
    const cars = spec.cars.map((id, k) => {
      const w = WAGONS.find((x) => x.id === id) ?? WAGONS[0];
      return `<div class="wagen"><span>${k + 1}. ${w.name}${tag(w)} <i>${w.len} mm</i></span><button data-act="car-del" data-i="${k}" title="Remove wagon">×</button></div>`;
    }).join('') || '<div class="hint" style="margin:0 0 4px">Locomotive only, no wagons.</div>';
    const left = (id: string) => (have[id] ?? 0) - (use.get(id) ?? 0);
    const addable = WAGONS.filter((w) => (own ? left(w.id) > 0 : true));
    const addOpts = addable.map((w) => `<option value="${w.id}">${w.name} (${w.len} mm)${tag(w)}${have[w.id] > 0 ? ` · ${Math.max(0, left(w.id))} left` : ''}</option>`).join('');
    const over = [...new Set([spec.loco, ...spec.cars])].filter((id) => id !== 'eigen' && (use.get(id) ?? 0) > (have[id] ?? 0))
      .map((id) => LOCOS.find((l) => l.id === id)?.name ?? WAGONS.find((w) => w.id === id)?.name ?? id);
    const notes = [LOCOS.find((l) => l.id === spec.loco), ...spec.cars.map((id) => WAGONS.find((w) => w.id === id))].filter((m) => m?.note).map((m) => `${m!.article}: ${m!.note}`);
    return `<div class="trein" data-trein="${spec.id}">
      <div class="kop"><i class="vak" style="background:${colorOf(spec)}"></i><b>Train ${i + 1}: ${locoName(spec)}</b><button data-act="del" title="Remove train">×</button></div>
      <label>Locomotive<select data-f="loco">${locoOpts}<option value="eigen"${spec.loco === 'eigen' ? ' selected' : ''}>Custom model…</option></select></label>
      ${spec.loco === 'eigen' ? `<label>Locomotive length (mm)<input type="number" min="40" max="400" data-f="customLen" value="${spec.customLen}"></label>` : ''}
      <label style="margin-bottom:2px">Wagons</label>${cars}
      ${spec.cars.length < 20 ? `<select data-f="addcar" style="margin:2px 0 6px"><option value="">${addable.length ? '+ Add wagon…' : 'No owned wagons left'}</option>${addOpts}</select>` : ''}
      <label>Speed<input type="range" min="50" max="600" step="10" data-f="speed" value="${spec.speed}"></label>
      <div class="row"><button data-act="run">${on ? 'Pause' : 'Start'}</button><button data-act="rev">Reverse</button><button data-act="cab" title="Ride along in the driver's cab (3D)">${cabId === spec.id ? 'Leave cab' : 'Cab view'}</button></div>
      <div class="hint" style="margin-top:4px">Length ${Math.round(len)} mm · <span data-status="${spec.id}"></span></div>
      ${over.length ? `<div class="warn" style="font-weight:400">Not owned, or used more often than owned: ${[...new Set(over)].join(', ')}.</div>` : ''}
      ${notes.length ? `<div class="hint" style="margin-top:4px">${[...new Set(notes)].join('; ')}.</div>` : ''}
      ${len > trackLen && trackLen ? '<div class="warn">This train is longer than the track.</div>' : ''}
    </div>`;
  }).join('') + `<div class="row" style="margin-top:10px"><button id="trein-plus">+ Add train</button></div>`;
  drawTrain();
}
const specOf = (el: Element) => state.trains.find((t) => t.id === Number(el.closest('[data-trein]')?.getAttribute('data-trein')));
$('#treinen').addEventListener('click', (e) => {
  const el = e.target as HTMLElement;
  if (el.id === 'trein-plus') {
    const fresh = newTrain(Math.max(0, ...state.trains.map((t) => t.id)) + 1);
    if (state.own.trains) {
      const use = gearUse(state.trains);
      fresh.loco = LOCOS.find((l) => (gear()[l.id] ?? 0) - (use.get(l.id) ?? 0) > 0)?.id ?? 'eigen';
      fresh.cars = [];
    }
    state.trains.push(fresh);
    save(); return renderTrains();
  }
  const spec = specOf(el), act = el.dataset.act;
  if (!spec || !act) return;
  if (act === 'del') { state.trains = state.trains.filter((t) => t !== spec); runningIds.delete(spec.id); save(); }
  if (act === 'run') { if (runningIds.has(spec.id)) runningIds.delete(spec.id); else runningIds.add(spec.id); tellSpeed(spec); startLoop(); }
  if (act === 'car-del') { spec.cars.splice(Number(el.dataset.i), 1); save(); }
  if (act === 'rev') { const sim = sims.get(spec.id); if (sim) reverse(sim.train); }
  if (act === 'cab') {
    if (cabId === spec.id) leaveCab();
    else {
      // into 3D, in the cab of this train, and off it goes
      if (!is3d) show3d(true);
      if (v3) { enterCab(spec.id); if (!runningIds.has(spec.id)) { runningIds.add(spec.id); tellSpeed(spec); startLoop(); } }
    }
  }
  renderTrains();
});
$('#treinen').addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement, spec = specOf(el);
  if (spec && el.dataset.f === 'speed') { spec.speed = Number(el.value); drawTrain(); if (runningIds.has(spec.id)) tellSpeed(spec); }
});
$('#treinen').addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement, spec = specOf(el), f = el.dataset.f;
  if (!spec || !f) return;
  if (f === 'loco') spec.loco = el.value;
  else if (f === 'addcar') { if (el.value && spec.cars.length < 20) spec.cars.push(el.value); }
  else if (f === 'customLen') spec.customLen = Math.max(40, Math.min(400, Number(el.value) || 200));
  save();
  if (f !== 'speed') renderTrains();
});
$('#rij-start').addEventListener('click', () => { ensureSim(); for (const t of state.trains) if (sims.has(t.id)) { runningIds.add(t.id); tellSpeed(t); } startLoop(); renderTrains(); });
$('#rij-pauze').addEventListener('click', () => { runningIds.clear(); state.trains.forEach(tellSpeed); renderTrains(); });
$('#rij-reset').addEventListener('click', () => { sims.clear(); renderTrains(); });

// Fase 6: generator
let proposals: Proposal[] = [];
const shortOf = (p: Proposal) => {
  const miss = [...p.counts].reduce((n, [a, c]) => n + Math.max(0, c - (state.inventory.stock[a] ?? 0)), 0);
  return miss ? ` · <b class="tekort">${miss} short</b>` : state.own.generate ? '' : ' · all owned';
};
$('#gen').addEventListener('click', () => {
  proposals = generate(state.table, state.own.generate ? state.inventory.stock : null, state.holes, { seed: (Date.now() & 0xfffff) + proposals.length });
  const b = bbox(state.table);
  setPane('proposals');
  $('#voorstellen').innerHTML = (proposals.map((p, i) =>
    `<button class="voorstel" data-prop="${i}"><svg viewBox="${b.x - 30} ${-(b.y + b.h) - 30} ${b.w + 60} ${b.h + 60}" width="230" height="${(230 * (b.h + 60) / (b.w + 60)).toFixed(0)}"><polygon points="${state.table.map((q) => `${q.x},${-q.y}`).join(' ')}" fill="#fff" stroke="#1d2a35" stroke-width="8"/>${p.pieces.map((q) => drawLine(q, '#1d2a35', 22, 1)).join('')}</svg><span><b>${p.name}</b>${(p.length / 1000).toFixed(2)} m · ${p.pieces.length} track pieces${shortOf(p)}<br><i>${p.note}</i></span></button>`).join('')
    || `<div class="hint">No closed layout found that fits this table${state.own.generate ? ' with only your own track pieces. Untick "Own pieces only" to also use pieces you do not have' : ''}.</div>`);
});
$('#voorstellen').addEventListener('click', (e) => {
  const btn = (e.target as Element).closest('[data-prop]');
  if (!btn) return;
  snapshot();
  const p = proposals[Number(btn.getAttribute('data-prop'))];
  state.pieces = p.pieces.map((q, i) => ({ ...q, id: state.nextId + i }));
  state.nextId += p.pieces.length;
  selConn = null; last = null; sel.clear();
  // back to the parts, so you can carry on building; the proposals stay one click away
  setPane('parts');
  note = `"${p.name}" laid on the table. The other proposals are still under Proposals.`;
  changed();
});

// Fase 7: afdrukken op schaal, opslaan en openen
function printSheet() {
  const b = bbox(state.table);
  const N = [5, 10, 20, 25, 50, 100].find((k) => { const m = 60 * 0.2646 * k; return (b.w + 2 * m) / k <= 273 && (b.h + 2 * m) / k <= 160; }) ?? 100;
  const u = 0.2646 * N, m = 60 * u;
  const L = layers(u, false);
  const inv = state.inventory;
  const rows = [...ana.counts].sort().map(([a, c]) => {
    const have = inv.stock[a] ?? 0;
    return `<tr><td>${a}</td><td>${C_TRACK[a].name}</td><td>${c}</td>${inv.enabled ? `<td>${have}</td><td>${Math.max(0, c - have) || ''}</td>` : ''}</tr>`;
  }).join('') + [...sceneryCounts([...state.scenery, ...grownItems()])].map(([k, n]) => `<tr><td>scenery</td><td>${kindOf(k)!.name}</td><td>${n}</td>${inv.enabled ? `<td>0</td><td>${n}</td>` : ''}</tr>`).join('');
  $('#print').innerHTML = `<header><h1>${esc(state.name || 'Model railway')}</h1><div>Märklin H0 · C track · scale 1:${N} · dimensions in mm · ${new Date().toLocaleDateString('en-GB')}</div></header>
    <svg viewBox="${b.x - m} ${-(b.y + b.h) - m} ${b.w + 2 * m} ${b.h + 2 * m}" width="${((b.w + 2 * m) / N).toFixed(1)}mm" height="${((b.h + 2 * m) / N).toFixed(1)}mm">${L.table}${L.track}${L.ends}${L.dims}</svg>
    <h2>Parts list${inv.enabled ? ' and shopping list' : ''}</h2>
    <table><tr><th>Article</th><th>Description</th><th>Needed</th>${inv.enabled ? '<th>Owned</th><th>To buy</th>' : ''}</tr>${rows}</table>
    <p>Track length ${(ana.length / 1000).toFixed(2)} m · ${state.pieces.length} track pieces · table ${Math.round(b.w)} × ${Math.round(b.h)} mm</p>`;
  window.print();
}
$('#afdrukken').addEventListener('click', printSheet);
// Ontwerpen: bewaren onder een naam in deze browser, en als bestand opslaan of openen
const DESIGNS = 'modelspoor.ontwerpen.v1';
interface Design { name: string; saved: string; data: ReturnType<typeof designData> }
const designData = () => ({ app: 'modelspoor', version: 2, name: state.name, system: state.system, table: state.table, holes: state.holes, pieces: state.pieces, nextId: state.nextId, trains: state.trains, signals: state.signals, scenery: state.scenery, areas: state.areas, terrain: state.terrain, surface: state.surface, rules: state.rules, digital: state.digital, inventory: state.inventory, gear: state.gear });
/** Zet een ontwerp op het blad; gooit een fout als het geen geldig ontwerp is. */
function loadDesign(d: any, withStock: boolean) {
  if (d?.app !== 'modelspoor' || !Array.isArray(d.table) || d.table.length < 3 || !Array.isArray(d.pieces) || d.pieces.some((q: Placed) => !C_TRACK[q.article]))
    throw new Error('unknown file');
  history.length = 0; // undo stays within this design
  Object.assign(state, {
    table: d.table, pieces: d.pieces, nextId: d.nextId ?? Math.max(0, ...d.pieces.map((q: Placed) => q.id)) + 1, holes: Array.isArray(d.holes) ? d.holes : [],
    trains: Array.isArray(d.trains) && d.trains.length ? d.trains : state.trains,
    signals: Array.isArray(d.signals) ? d.signals : [], scenery: Array.isArray(d.scenery) ? d.scenery.filter((x: SceneryItem) => kindOf(x.kind)) : [], areas: Array.isArray(d.areas) ? d.areas : [], terrain: d.terrain ?? null, surface: d.surface ?? null,
    rules: { ...state.rules, ...(d.rules ?? {}) }, digital: { ...state.digital, ...(d.digital ?? {}) }, system: { ...state.system, ...(d.system ?? {}) },
  });
  if (withStock) Object.assign(state, { inventory: d.inventory ?? state.inventory, gear: d.gear ?? state.gear });
  sel.clear(); selConn = null; selSignal = null; selScenery = null; selArea = null; last = null; runningIds.clear(); net = null;
  note = ''; renderStock(); renderTableForm(); fit(); changed();
}
const readDesigns = (): Design[] => { try { const v = JSON.parse(localStorage.getItem(DESIGNS) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
function writeDesigns(list: Design[]): boolean {
  try { localStorage.setItem(DESIGNS, JSON.stringify(list)); return true; } catch { note = 'Saving failed: this browser\'s storage is full or switched off. Save the design as a file instead.'; return false; }
}
const nameBox = $<HTMLInputElement>('#ontwerp-naam');
const SYSTEMS: Record<string, string> = { 'marklin-c': 'Märklin C track' };
function setName(name: string) {
  state.name = name; nameBox.value = name;
  $('#sub').textContent = name || 'Untitled';
  $('#sheet-name').textContent = name || 'Untitled';
  $('#sheet-system').textContent = `${SYSTEMS[state.system.track] ?? state.system.track} · ${state.system.scale}`;
  $('#sheet-control').textContent = state.system.control;
  save();
}
nameBox.addEventListener('input', () => { state.name = nameBox.value; $('#sub').textContent = state.name.trim() || 'Untitled'; $('#sheet-name').textContent = state.name.trim() || 'Untitled'; save(); });
const esc = (t: string) => t.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));
function renderDesigns() {
  const list = readDesigns();
  $('#ontwerpen').innerHTML = list.map((d, i) => `<div class="ontwerp"><button data-open="${i}" title="Open">${esc(d.name)}<small>${new Date(d.saved).toLocaleDateString('en-GB')} · ${d.data.pieces.length} pieces</small></button><button data-wis="${i}" title="Delete this saved design" aria-label="Delete ${esc(d.name)}">×</button></div>`).join('')
    || '<div class="hint" style="margin:4px 0">No saved designs yet.</div>';
}
$('#ontwerp-bewaar').addEventListener('click', () => {
  const name = nameBox.value.trim();
  if (!name) { note = 'Give the project a name first.'; nameBox.focus(); return render(); }
  const list = readDesigns().filter((d) => d.name !== name);
  list.unshift({ name, saved: new Date().toISOString(), data: JSON.parse(JSON.stringify(designData())) });
  setName(name);
  if (writeDesigns(list)) note = `Design "${name}" saved.`;
  renderDesigns(); render();
});
$('#ontwerpen').addEventListener('click', (e) => {
  const el = (e.target as Element).closest('button');
  if (!el) return;
  const list = readDesigns();
  if (el.dataset.open) {
    const d = list[Number(el.dataset.open)];
    try { loadDesign(d.data, false); setName(d.name); note = `Design "${d.name}" opened.`; } catch { note = 'This saved design is damaged.'; }
    render();
  } else if (el.dataset.wis) {
    if (!el.classList.contains('wis-ok')) {
      // first click asks, second click deletes
      el.classList.add('wis-ok'); el.textContent = 'Delete?';
      setTimeout(() => { if (el.isConnected) { el.classList.remove('wis-ok'); el.textContent = '×'; } }, 3000);
      return;
    }
    const d = list[Number(el.dataset.wis)];
    list.splice(Number(el.dataset.wis), 1);
    writeDesigns(list); renderDesigns();
    note = `Saved design "${d.name}" deleted.`;
    render();
  }
});
$('#ontwerp-nieuw').addEventListener('click', () => showStart(true));
$('#start-open').addEventListener('click', () => showStart(false));

// Start page: a new project (name, scale, track system, control, table), or carry on with what is there
const startBox = $<HTMLElement>('#start');
function showStart(fresh: boolean) {
  const list = readDesigns();
  $('#start-continue').innerHTML = `Continue: ${esc(state.name || 'Untitled')}<small>${state.pieces.length} track pieces · table ${Math.round(bbox(state.table).w)} × ${Math.round(bbox(state.table).h)} mm</small>`;
  $('#start-designs').innerHTML = list.map((d, i) => `<div class="ontwerp"><button data-open="${i}" title="Open">${esc(d.name)}<small>${new Date(d.saved).toLocaleDateString('en-GB')} · ${d.data.pieces.length} pieces</small></button></div>`).join('') || '<div class="hint" style="margin:0">No saved designs yet.</div>';
  $<HTMLInputElement>('#start-show').checked = ui.startup;
  startBox.hidden = false;
  setTimeout(() => (fresh ? $<HTMLInputElement>('#np-name') : $<HTMLButtonElement>('#start-continue')).focus());
}
const hideStart = () => { startBox.hidden = true; };
$('#start-continue').addEventListener('click', hideStart);
$<HTMLInputElement>('#start-show').addEventListener('change', (e) => { ui.startup = (e.target as HTMLInputElement).checked; saveUi(); });
$('#start-file').addEventListener('click', () => { hideStart(); $<HTMLInputElement>('#bestand').click(); });
$('#start-designs').addEventListener('click', (e) => {
  const el = (e.target as Element).closest<HTMLButtonElement>('[data-open]');
  if (!el) return;
  const d = readDesigns()[Number(el.dataset.open)];
  try { loadDesign(d.data, false); setName(d.name); note = `Design "${d.name}" opened.`; } catch { note = 'This saved design is damaged.'; }
  hideStart(); render();
});
startBox.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideStart(); });
function createProject() {
  const val = (name: string) => (document.querySelector(`input[name="${name}"]:checked`) as HTMLInputElement).value;
  const shape = $<HTMLSelectElement>('#np-shape').value as 'rechthoek' | 'l' | 'u';
  const w = Math.max(300, Number($<HTMLInputElement>('#np-w').value) || 2400), h = Math.max(300, Number($<HTMLInputElement>('#np-d').value) || 1200);
  history.length = 0; // undo stays within this project
  Object.assign(state, {
    table: presets[shape](w, h), holes: [], pieces: [], signals: [], scenery: [], areas: [], terrain: null, surface: null, nextId: 1,
    system: { scale: $<HTMLSelectElement>('#np-scale').value, track: val('np-sys'), control: val('np-ctl') as 'digital' | 'analog' },
  });
  sel.clear(); selConn = null; last = null; runningIds.clear(); net = null;
  setName($<HTMLInputElement>('#np-name').value.trim());
  $<HTMLInputElement>('#breedte').value = String(w); $<HTMLInputElement>('#diepte').value = String(h);
  renderTableForm(); fit();
  hideStart();
  if (val('np-begin') === 'oval') { loadOval(); setMode('track'); } else { setMode('table'); }
  note = `Project "${state.name || 'Untitled'}" created.`;
  changed();
}
$('#np-create').addEventListener('click', createProject);
$('#np-name').addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') createProject(); });
renderDesigns();
$('#opslaan').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(designData(), null, 1)], { type: 'application/json' }));
  a.download = `${(state.name.trim() || 'model-railway').replace(/[^\w\- ]+/g, '').trim() || 'model-railway'}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});
$('#openen').addEventListener('click', () => $<HTMLInputElement>('#bestand').click());
$<HTMLInputElement>('#bestand').addEventListener('change', async (e) => {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  try { const d = JSON.parse(await file.text()); loadDesign(d, true); setName(typeof d.name === 'string' && d.name ? d.name : file.name.replace(/\.json$/i, '')); }
  catch { note = 'This file is not a model railway design.'; render(); }
  (e.target as HTMLInputElement).value = '';
});

// 3D-weergave: dezelfde baan op ware hoogte, met viaducten, pijlers en de treinen.
const canvas3d = $<HTMLCanvasElement>('#drie');
/** The train whose cab the 3D camera rides in, if any. */
let cabId: number | null = null, panelsBeforeCab: { left: boolean; right: boolean } | null = null;
/** Folds both side panels away (or brings them back) without saving that as the user's choice. */
function setPanels(left: boolean, right: boolean) {
  ui.left = left; ui.right = right;
  for (const side of ['left', 'right'] as const) { const b = $<HTMLButtonElement>(`#toggle-${side}`); b.textContent = (side === 'left') === ui[side] ? '‹' : '›'; b.title = ui[side] ? 'Hide panel' : 'Show panel'; }
  render();
  setTimeout(() => { if (is3d) v3?.resize(); }, 260);
}
function enterCab(id: number) {
  cabId = id; v3!.follow(id); document.body.classList.add('in-cab');
  if (!panelsBeforeCab) { panelsBeforeCab = { left: ui.left, right: ui.right }; setPanels(false, false); }
}
function leaveCab() {
  cabId = null; document.body.classList.remove('in-cab');
  if (panelsBeforeCab) { const p = panelsBeforeCab; panelsBeforeCab = null; setPanels(p.left, p.right); }
  v3?.follow(null);
  if (state.mode === 'drive') renderTrains();
}
$('#cab-leave').addEventListener('click', leaveCab);
function trainViews(): TrainView[] {
  if (state.mode !== 'drive') return [];
  return state.trains.flatMap((spec) => {
    const sim = sims.get(spec.id);
    if (!sim) return [];
    const view: TrainView = { id: spec.id, color: colorOf(spec), vehicles: vehiclePoses(sim.train) };
    if (spec.id === cabId && net) {
      // the driver looks along the track ahead, through the turnouts as they are set
      const at = (h: typeof sim.train.head) => { const r = net!.routes[h.route], p = poseAt(r, h.s); return { x: p.x, y: p.y, z: zAt(r, h.s) }; };
      const head = sim.train.head;
      view.path = [0, 60, 140, 260, 400].map((d) => at(d ? advanceHead(net!, head, d, switches).head : head));
    }
    return [view];
  });
}
function update3d() {
  if (!v3) return;
  v3.setLayout({ table: state.table, holes: state.holes, pieces: state.pieces, scenery: [...state.scenery, ...grownItems()], areas: state.areas, terrain: state.terrain, surface: state.surface, glass, signals: state.signals.flatMap((sg) => { const q = signalPose(sg); return q ? [{ x: q.x, y: q.y, z: q.z, red: sg.red }] : []; }) });
  v3.setTrains(trainViews());
}
function show3d(on: boolean) {
  if (!on && cabId != null) leaveCab();
  if (on) { cancelDrag(); setBrush(null); areaTool = null; sel.clear(); selConn = null; selScenery = null; selArea = null; selSignal = null; note = ''; }
  if (on && !v3) {
    document.body.dataset.view = '3d';
    v3 = createView(canvas3d);
    if (!v3) { document.body.dataset.view = '2d'; note = 'The 3D view does not work in this browser (no WebGL).'; return render(); }
  }
  is3d = on;
  document.body.dataset.view = on ? '3d' : '2d';
  if (on) { v3!.resize(); update3d(); }
  if (location.hash === '#debug') Object.assign(window, { modelspoor: { view: v3, tunnels: () => tun, state } });
  render();
}
$('#v2d').addEventListener('click', () => show3d(false));
for (const b of document.querySelectorAll('.to2d')) b.addEventListener('click', () => show3d(false));
$('#v3d').addEventListener('click', () => show3d(true));
document.body.dataset.view = '2d';

renderStock();
renderAssets();
setPane(ui.pane);
setName(state.name);
keepTerrainOnTable();
if (ui.startup) showStart(false);
window.addEventListener('resize', () => { render(); if (is3d) v3?.resize(); });
fit(); render();
if (state.mode === 'drive') renderTrains();
