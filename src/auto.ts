// Automatic running: a dispatcher that sends trains from block to block, as a signalling
// system with route setting would. A train only moves on a path that is reserved for it from
// its head up to the end of a section where it can wait; the turnouts on that path are set and
// locked. Trains brake to stop at the end of their path, stop for a while at platforms and in
// sidings (where they reverse), and a train that has waited too long for a way on turns back.
import { type Blocks, findPath, type Path, remainingOn, underTrain } from './blocks.ts';
import { blockedBy, bodyPoints, type Network, reverse, stepTrain, type Switches, type Train } from './sim.ts';

/** mm/s², for model trains (a gentle start, a firm but not abrupt stop) */
export const ACCEL = 160;
export const BRAKE = 220;
/** distance kept from the end of the reserved path (mm) */
const MARGIN = 20;

export interface Driven {
  id: number;
  train: Train;
  /** top speed in mm/s */
  speed: number;
  /** under the dispatcher's control; otherwise driven by hand */
  auto: boolean;
  running: boolean;
}
export interface AutoState {
  path: Path | null;
  index: number;
  /** current speed (mm/s) */
  v: number;
  /** seconds left standing at a stop */
  dwell: number;
  /** the stop where it last stood, so it does not stop there again before moving on */
  stoppedAt: number | null;
  /** seconds standing still without wanting to */
  waited: number;
  status: string;
  /** seconds since it last turned back */
  sinceTurn: number;
}

export class Dispatcher {
  /** section -> train that holds it */
  reserved = new Map<number, number>();
  states = new Map<number, AutoState>();
  /** seconds a train stands at a stop */
  dwell = 5;
  private seed = 12345;
  net: Network;
  blocks: Blocks;
  constructor(net: Network, blocks: Blocks) { this.net = net; this.blocks = blocks; }

  private rand() { this.seed = (this.seed * 1103515245 + 12345) & 0x7fffffff; return this.seed / 0x7fffffff; }
  stateOf(id: number): AutoState {
    let s = this.states.get(id);
    if (!s) this.states.set(id, (s = { path: null, index: 0, v: 0, dwell: 0, stoppedAt: null, waited: 0, status: '', sinceTurn: 99 }));
    return s;
  }
  holder(section: number) { return this.reserved.get(section); }

  /** Is the section free for this train: not reserved by another, and no other train on it? */
  private freeFor(id: number, s: number, occ: Map<number, Set<number>>) {
    const h = this.reserved.get(s);
    if (h != null && h !== id) return false;
    for (const [tid, secs] of occ) if (tid !== id && secs.has(s)) return false;
    return true;
  }

  private plan(d: Driven, st: AutoState, occ: Map<number, Set<number>>, switches: Switches, changedSwitches: number[]): boolean {
    const mine = occ.get(d.id)!;
    const room = d.train.length + 20;
    // a train may wait over several plain blocks in a row, as long as no points are under it
    const goal = (s: number, before: number) => {
      const sec = this.blocks.sections[s];
      return !sec.points && !mine.has(s) && before + sec.length >= room && this.freeFor(d.id, s, occ);
    };
    const pen = new Map<string, number>();
    const penalty = (piece: number, choice: number) => {
      const k = `${piece}:${choice}`;
      if (!pen.has(k)) pen.set(k, this.rand() * 900);
      return pen.get(k)!;
    };
    const path = findPath(this.net, this.blocks, d.train.head, (s) => this.freeFor(d.id, s, occ), goal, penalty, this.plainBehind(d.train));
    if (!path) return false;
    // reserve the whole path at once, set and lock its turnouts
    for (const s of path.sections) this.reserved.set(s, d.id);
    for (const [piece, idx] of Object.entries(path.sets)) {
      const p = Number(piece);
      if ((switches[p] ?? 0) % this.net.byConn.get(this.facingKey(p))!.length !== idx) { switches[p] = idx; changedSwitches.push(p); }
    }
    st.path = path; st.index = 0;
    this.releaseUnneeded(d.id, mine);
    return true;
  }
  /** Plain track (no points) under the train behind its head, up to the train's length. */
  private plainBehind(train: Train): number {
    const t = train.trail, end = t[t.length - 1].cum;
    for (let i = t.length - 1; i >= 0; i--) {
      const s = this.blocks.of.get(this.net.routes[t[i].head.route].piece);
      if (s == null || this.blocks.sections[s].points) return end - t[i].cum;
      if (end - t[i].cum >= train.length) return train.length;
    }
    return end - t[0].cum;
  }
  /** "piece:conn" of the end where a turnout's routes divide (the end with most routes) */
  private facingKey(piece: number) {
    let best = '', n = 0;
    for (const [k, v] of this.net.byConn) if (k.startsWith(`${piece}:`) && v.length > n) { best = k; n = v.length; }
    return best;
  }
  private releaseUnneeded(id: number, mine: Set<number>) {
    const st = this.states.get(id);
    const ahead = new Set(st?.path ? st.path.sections : []);
    for (const [s, h] of [...this.reserved]) if (h === id && !mine.has(s) && !ahead.has(s)) this.reserved.delete(s);
  }
  /** Drops a train's reservations (when it is taken out of automatic running). */
  release(id: number) {
    for (const [s, h] of [...this.reserved]) if (h === id) this.reserved.delete(s);
    this.states.delete(id);
  }

  /**
   * One step of dt seconds for every train under automatic control. Trains driven by hand are
   * only taken into account (the sections they are on are not free). Returns the turnouts set.
   */
  step(trains: Driven[], dt: number, switches: Switches): number[] {
    const changedSwitches: number[] = [];
    const occ = new Map(trains.map((d) => [d.id, underTrain(this.net, this.blocks, d.train)]));
    const bodies = new Map(trains.map((d) => [d.id, bodyPoints(d.train)]));
    for (const d of trains) {
      if (!d.auto) { if (this.states.has(d.id)) this.release(d.id); continue; }
      const st = this.stateOf(d.id), mine = occ.get(d.id)!;
      st.sinceTurn += dt;
      // what it stands on is its own
      for (const s of mine) if (!this.reserved.has(s)) this.reserved.set(s, d.id);
      if (!d.running) { st.v = 0; st.status = 'stopped'; continue; }
      if (st.dwell > 0) {
        st.dwell -= dt; st.v = 0;
        st.status = `at ${this.blocks.sections[st.stoppedAt!]?.name ?? 'a stop'}, leaves in ${Math.ceil(st.dwell)} s`;
        if (st.dwell > 0) continue;
        if (st.path?.deadEnd) { reverse(d.train); st.sinceTurn = 0; }
        st.path = null;
        occ.set(d.id, underTrain(this.net, this.blocks, d.train));
      }
      // where are we on the path?
      let left = 0;
      if (st.path) {
        const at = remainingOn(this.net, st.path, d.train.head, st.index);
        if (!at) st.path = null; else { st.index = at.index; left = at.left; }
      }
      const target = st.path ? this.blocks.sections[st.path.target] : null;
      const inTarget = !!target && mine.has(target.id);
      const stopHere = !!target && target.stop != null && st.stoppedAt !== target.id;
      // arrived at a stop: stand there for a while
      if (st.path && stopHere && left - MARGIN < 3 && st.v < 5) {
        st.dwell = this.dwell; st.stoppedAt = target!.id; st.v = 0;
        st.status = `at ${target!.name}`;
        continue;
      }
      // look further ahead: no path, or running into the target with no stop to make there
      const brakeDist = (st.v * st.v) / (2 * BRAKE);
      if (!st.path || (!stopHere && (inTarget || left - MARGIN < brakeDist + 60))) {
        const had = st.path;
        if (!this.plan(d, st, occ, switches, changedSwitches)) st.path = had;
        else if (had && st.path) {
          const at = remainingOn(this.net, st.path, d.train.head, 0);
          if (at) { st.index = at.index; left = at.left; }
        } else if (st.path) left = st.path.length;
        if (st.path && st.path !== had) { st.stoppedAt = st.stoppedAt != null && mine.has(st.stoppedAt) ? st.stoppedAt : null; }
      }
      if (!st.path) {
        st.v = 0; st.waited += dt;
        st.status = `waiting: no free block ahead that is long enough (${Math.round(d.train.length)} mm)`;
      } else {
        // speed: up to the top speed, never more than lets it stop before the end of its path
        const room = Math.max(0, left - MARGIN);
        const allowed = Math.sqrt(2 * BRAKE * room);
        const want = Math.min(d.speed, allowed);
        st.v = st.v < want ? Math.min(want, st.v + ACCEL * dt) : Math.max(want, st.v - BRAKE * 1.5 * dt);
        const others = [...bodies].filter(([id]) => id !== d.id).flatMap(([, p]) => p);
        if (blockedBy(this.net, d.train, others, switches, 60 + brakeDist)) { st.v = 0; st.status = 'waiting for the train ahead'; }
        const ds = Math.min(st.v * dt, room);
        if (ds > 0.01) {
          stepTrain(this.net, d.train, ds, switches);
          bodies.set(d.id, bodyPoints(d.train));
          occ.set(d.id, underTrain(this.net, this.blocks, d.train));
          st.waited = 0;
          const tgt = this.blocks.sections[st.path.target];
          st.status = tgt.stop && st.stoppedAt !== tgt.id ? `to ${tgt.name}` : `running, way clear to ${tgt.name}`;
        } else {
          st.v = 0; st.waited += dt;
          if (!st.status.startsWith('waiting')) st.status = 'waiting for a free block';
        }
        this.releaseUnneeded(d.id, occ.get(d.id)!);
      }
      // stuck: turn back and look for another way (staggered per train, so two do not both turn)
      if (st.waited > 6 + (d.id % 5) * 2.5 && st.sinceTurn > 15) {
        reverse(d.train);
        st.path = null; st.waited = 0; st.sinceTurn = 0; st.stoppedAt = null;
        occ.set(d.id, underTrain(this.net, this.blocks, d.train));
        this.releaseUnneeded(d.id, occ.get(d.id)!);
        st.status = 'turning back, the way ahead stays blocked';
      }
    }
    return changedSwitches;
  }

  /**
   * Aspect of a signal at a joint, for a train standing before it: green if the section beyond is
   * free, or reserved for that train.
   */
  clear(piece: number, conn: string, trainId?: number, occ?: Map<number, Set<number>>): boolean {
    const m = this.net.mate.get(`${piece}:${conn}`);
    if (!m) return false;
    const s = this.blocks.of.get(Number(m.split(':')[0]));
    if (s == null) return true;
    const h = this.reserved.get(s);
    if (h != null) return h === trainId;
    if (occ) for (const [tid, secs] of occ) if (tid !== trainId && secs.has(s)) return false;
    return true;
  }
}
