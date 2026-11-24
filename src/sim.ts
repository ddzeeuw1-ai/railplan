// Simulation: the track network and a train running over it.
import { C_TRACK } from './c-track.ts';
import { advance, type Pose, type Route } from './geometry.ts';
import { mates, worldConnectors, type Placed } from './layout.ts';

export interface NetRoute { piece: number; from: string; to: string; length: number; placed: Placed; route: Route }
export interface Network {
  routes: NetRoute[];
  /** "piece:connector" -> routes that start or end there */
  byConn: Map<string, number[]>;
  /** "piece:connector" -> the neighbouring piece's connector */
  mate: Map<string, string>;
}
/** Turnout setting per piece: index into the routes possible from the entry end. */
export type Switches = Record<number, number>;

export function buildNetwork(pieces: Placed[]): Network {
  const routes: NetRoute[] = [];
  const byConn = new Map<string, number[]>();
  for (const placed of pieces)
    for (const route of C_TRACK[placed.article].routes) {
      const i = routes.push({ piece: placed.id, from: route.from, to: route.to, length: route.length, placed, route }) - 1;
      for (const c of [route.from, route.to]) if (c) {
        const key = `${placed.id}:${c}`;
        byConn.set(key, [...(byConn.get(key) ?? []), i]);
      }
    }
  const mate = new Map<string, string>();
  const conns = pieces.flatMap(worldConnectors);
  for (let i = 0; i < conns.length; i++) for (let j = i + 1; j < conns.length; j++)
    if (mates(conns[i], conns[j])) {
      mate.set(`${conns[i].piece}:${conns[i].conn}`, `${conns[j].piece}:${conns[j].conn}`);
      mate.set(`${conns[j].piece}:${conns[j].conn}`, `${conns[i].piece}:${conns[i].conn}`);
    }
  return { routes, byConn, mate };
}

/** World pose at distance s from the start of a route (travelling from start to end). */
export function poseAt(nr: NetRoute, s: number): Pose {
  let p = nr.route.start, left = Math.max(0, Math.min(nr.length, s));
  for (const seg of nr.route.segments) {
    const len = seg.kind === 'line' ? seg.length : (seg.angle * Math.PI * seg.radius) / 180;
    if (left <= len) {
      p = advance(p, seg.kind === 'line' ? { ...seg, length: left } : { ...seg, angle: (seg.angle * left) / len });
      left = 0; break;
    }
    p = advance(p, seg); left -= len;
  }
  const r = (nr.placed.rot * Math.PI) / 180, c = Math.cos(r), sn = Math.sin(r);
  return { x: nr.placed.x + c * p.x - sn * p.y, y: nr.placed.y + sn * p.x + c * p.y, heading: (p.heading + nr.placed.rot) % 360 };
}

/** Height above the table at distance s along a route (linear between the connectors). */
export function zAt(nr: NetRoute, s: number): number {
  const z = nr.placed.z;
  if (!z) return 0;
  const a = z[nr.from] ?? 0, b = nr.to ? z[nr.to] ?? a : a;
  return a + ((b - a) * Math.max(0, Math.min(nr.length, s))) / (nr.length || 1);
}

export interface Head { route: number; s: number; forward: boolean }

/** Moves a point over the network; `blocked` if the track runs out. */
export function advanceHead(net: Network, head: Head, ds: number, switches: Switches): { head: Head; blocked: boolean } {
  let h = { ...head }, remaining = ds;
  for (let guard = 0; guard < 1000; guard++) {
    const r = net.routes[h.route];
    const room = h.forward ? r.length - h.s : h.s;
    if (remaining <= room) { h.s += h.forward ? remaining : -remaining; return { head: h, blocked: false }; }
    remaining -= room; h.s = h.forward ? r.length : 0;
    const exit = h.forward ? r.to : r.from;
    const mateKey = exit ? net.mate.get(`${r.piece}:${exit}`) : undefined;
    if (!mateKey) return { head: h, blocked: true };
    const cands = net.byConn.get(mateKey)!;
    const [mp, mc] = mateKey.split(':');
    const pick = cands[(switches[Number(mp)] ?? 0) % cands.length];
    const fwd = net.routes[pick].from === mc;
    h = { route: pick, forward: fwd, s: fwd ? 0 : net.routes[pick].length };
  }
  return { head: h, blocked: true };
}

export interface Vehicle { len: number; loc: boolean; /** id of the locomotive or wagon model, for its look */ model?: string }
export const VEHICLES: Vehicle[] = [{ len: 190, loc: true }, { len: 140, loc: false }, { len: 140, loc: false }];
const GAP = 8;
export const lengthOf = (vehicles: Vehicle[]) => vehicles.reduce((s, v) => s + v.len + GAP, -GAP);
export const TRAIN_LENGTH = lengthOf(VEHICLES);

interface TrailPt { x: number; y: number; z: number; cum: number; head: Head }
export interface Train { head: Head; trail: TrailPt[]; reversals: number; vehicles: Vehicle[]; length: number }

const trailPt = (net: Network, head: Head, cum: number): TrailPt => {
  const r = net.routes[head.route], p = poseAt(r, head.s);
  return { x: p.x, y: p.y, z: zAt(r, head.s), cum, head: { ...head } };
};

export function createTrain(net: Network, route = 0, vehicles: Vehicle[] = VEHICLES): Train {
  const head = { route, s: 0, forward: true };
  return { head, trail: [trailPt(net, head, 0)], reversals: 0, vehicles, length: lengthOf(vehicles) };
}

/** Room kept between trains put on the track (mm), more than a train looks ahead for another one. */
const CLEAR_START = 160;
/**
 * Puts a train on the track where it fits whole: its full length on track behind the head, without
 * having to turn at a buffer, and clear of the trains already there (`others`: their body points).
 * Tries every route in both directions, starting from `prefer`, and takes the first place that
 * works; if none does (the track is shorter than the train), the place where most of it fits.
 * `accept` (optional) can turn down a place, e.g. one in a block that another train stands in.
 */
export function placeTrain(net: Network, vehicles: Vehicle[], others: { x: number; y: number }[] = [], prefer = 0, switches: Switches = {}, trains: Train[] = [], accept?: (t: Train) => boolean): Train {
  // on the line ahead, does the first train met run the other way (head on)?
  const onBody = trains.map((o) => {
    const end = o.trail[o.trail.length - 1].cum, m = new Map<number, boolean>();
    for (const p of o.trail) if (p.cum >= end - o.length) m.set(p.head.route, p.head.forward);
    return m;
  });
  const headOn = (t: Train) => {
    let h = t.head;
    for (let d = 0; d < 6000; d += 20) {
      const res = advanceHead(net, h, 20, switches);
      if (res.blocked) return false;
      h = res.head;
      for (const m of onBody) { const f = m.get(h.route); if (f !== undefined) return f !== h.forward; }
    }
    return false;
  };
  const n = net.routes.length, len = lengthOf(vehicles);
  let best: Train | null = null, bestScore = -Infinity;
  for (let k = 0; k < n; k++) {
    const route = (prefer + k) % n;
    for (const forward of [true, false]) {
      const r = net.routes[route];
      const t: Train = { head: { route, s: forward ? 0 : r.length, forward }, trail: [], reversals: 0, vehicles, length: len };
      t.trail.push(trailPt(net, t.head, 0));
      stepTrain(net, t, len + 30, switches);
      const span = t.trail[t.trail.length - 1].cum - t.trail[0].cum;
      // well clear: a train standing just behind another one would wait for it to pull away first
      const clear = !others.length || bodyPoints(t, 10).every((p) => others.every((q) => Math.hypot(p.x - q.x, p.y - q.y) > CLEAR_START));
      const whole = t.reversals === 0 && span >= len, sameWay = !trains.length || !headOn(t), fits = !accept || accept(t);
      if (whole && clear && sameWay && fits) return t;
      const score = (t.reversals === 0 ? 1e6 : 0) + (clear ? 1e5 : 0) + (sameWay ? 1e4 : 0) + (fits ? 1e3 : 0) + Math.min(span, len);
      if (score > bestScore) { bestScore = score; best = t; }
    }
  }
  return best ?? createTrain(net, 0, vehicles);
}

/** Moves the train ds millimetres on; at the end of the track it reverses. */
export function stepTrain(net: Network, train: Train, ds: number, switches: Switches): void {
  let left = ds;
  while (left > 1e-9) {
    const step = Math.min(4, left);
    left -= step;
    const res = advanceHead(net, train.head, step, switches);
    train.head = res.head;
    const cum = train.trail[train.trail.length - 1].cum + step;
    train.trail.push(trailPt(net, train.head, cum));
    if (res.blocked) { reverse(train); if (train.trail.length < 2) return; }
  }
  const keepFrom = train.trail[train.trail.length - 1].cum - train.length - 20;
  let i = 0;
  while (i < train.trail.length - 2 && train.trail[i + 1].cum < keepFrom) i++;
  if (i) train.trail.splice(0, i);
}

/** Reverses the train: the tail becomes the head. */
export function reverse(train: Train): void {
  const end = train.trail[train.trail.length - 1].cum;
  const body = train.trail.filter((p) => p.cum >= end - train.length).reverse();
  train.trail = body.map((p) => ({ ...p, cum: end - p.cum, head: { ...p.head, forward: !p.head.forward } }));
  train.head = { ...train.trail[train.trail.length - 1].head };
  train.reversals++;
}

function pointBehind(train: Train, d: number) {
  const t = train.trail, want = t[t.length - 1].cum - d;
  for (let i = t.length - 1; i > 0; i--)
    if (t[i - 1].cum <= want) {
      const k = (want - t[i - 1].cum) / (t[i].cum - t[i - 1].cum || 1);
      return { x: t[i - 1].x + k * (t[i].x - t[i - 1].x), y: t[i - 1].y + k * (t[i].y - t[i - 1].y), z: t[i - 1].z + k * (t[i].z - t[i - 1].z) };
    }
  return { x: t[0].x, y: t[0].y, z: t[0].z };
}

/** Centre, angle and length of every vehicle, for drawing. */
export function vehiclePoses(train: Train) {
  let front = 0;
  return train.vehicles.map((v) => {
    // A vehicle rests on two pivots (axles or bogies), each 15% from its end.
    // On a curve the ends therefore stick out and the middle cuts in, as in reality.
    const a = pointBehind(train, front + 0.15 * v.len), b = pointBehind(train, front + 0.85 * v.len);
    // the track's heading at each pivot, for bogies that turn on curves
    const heading = (d: number) => { const p = pointBehind(train, Math.max(0, d - 4)), q = pointBehind(train, d + 4); return Math.atan2(p.y - q.y, p.x - q.x); };
    let turn = ((heading(front + 0.15 * v.len) - heading(front + 0.85 * v.len)) * 180) / Math.PI;
    turn = ((turn + 540) % 360) - 180;
    front += v.len + GAP;
    const run = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    return {
      x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2,
      angle: (Math.atan2(a.y - b.y, a.x - b.x) * 180) / Math.PI,
      /** Pitch of the vehicle (degrees, positive = front higher). */
      pitch: (Math.atan2(a.z - b.z, run) * 180) / Math.PI,
      /** How far the track bends between the two pivots (degrees, positive = to the left); the pivots are `span` mm apart. */
      turn, span: 0.7 * v.len,
      len: v.len, loc: v.loc, model: v.model,
    };
  });
}

/** Points along the whole train, every `spacing` millimetres. */
export function bodyPoints(train: Train, spacing = 30): { x: number; y: number; z: number }[] {
  const out = [];
  for (let d = 0; d <= train.length; d += spacing) out.push(pointBehind(train, d));
  out.push(pointBehind(train, train.length));
  return out;
}

/** True if another train stands within `lookahead` mm ahead of this train's head. */
export function blockedBy(net: Network, train: Train, others: { x: number; y: number; z?: number }[], switches: Switches, lookahead = 140): boolean {
  if (!others.length) return false;
  for (let d = 35; d <= lookahead; d += 35) {
    const h = advanceHead(net, train.head, d, switches).head;
    const r = net.routes[h.route], p = poseAt(r, h.s), z = zAt(r, h.s);
    // a train on a bridge above or below is not in the way
    if (others.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < 36 && Math.abs((o.z ?? z) - z) < 40)) return true;
  }
  return false;
}

/**
 * Gives a train a new formation without moving it: the head stays where it is, and the track
 * behind the train is followed further back if extra wagons need room.
 */
export function recompose(net: Network, train: Train, vehicles: Vehicle[], switches: Switches): void {
  train.vehicles = vehicles;
  train.length = lengthOf(vehicles);
  const first = train.trail[0], last = train.trail[train.trail.length - 1];
  let missing = train.length + 20 - (last.cum - first.cum);
  let back: Head = { ...first.head, forward: !first.head.forward }, cum = first.cum;
  const extra: TrailPt[] = [];
  while (missing > 0) {
    const res = advanceHead(net, back, 4, switches);
    back = res.head; cum -= 4; missing -= 4;
    extra.unshift(trailPt(net, { ...back, forward: !back.forward }, cum));
    if (res.blocked) break;
  }
  train.trail.unshift(...extra);
}
