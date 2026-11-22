// Signalling: the kinds of signal a railway uses, where they go, and what they show.
//
// Main signals (block, entry, exit) and shunting signals stop a train; a distant signal never
// does: it repeats, some way ahead of time, what the next main signal will show. As on the real
// railway (German H/V and Dutch NS'54 alike):
//   - block signal   — on the open line, where one block ends and the next begins: stop / clear
//   - entry signal   — before the points leading into a station: stop / clear / slow (diverging)
//   - exit signal    — at the end of a station track, before the points out: stop / clear / slow
//   - shunting signal (dwarf) — at the end of a siding: stop / shunting allowed
//   - distant signal — before an entry signal: expect stop / expect clear / expect slow
import { type Blocks, buildBlocks } from './blocks.ts';
import { type Placed } from './layout.ts';
import { type SceneryItem } from './scenery.ts';
import { advanceHead, type Network, type Switches } from './sim.ts';

export type SignalKind = 'block' | 'entry' | 'exit' | 'shunt' | 'distant';
export type Aspect = 'stop' | 'clear' | 'slow' | 'shunt' | 'expect-stop' | 'expect-clear' | 'expect-slow' | 'dark';
export interface SignalAt { piece: number; conn: string; kind?: SignalKind }
export interface SignalState extends SignalAt { id: number; red: boolean }

export const KIND_NAMES: Record<SignalKind, string> = {
  block: 'Block signal', entry: 'Entry signal', exit: 'Exit signal', shunt: 'Shunting signal', distant: 'Distant signal',
};
export const ASPECT_NAMES: Record<Aspect, string> = {
  stop: 'stop', clear: 'clear', slow: 'proceed slowly (diverging route)', shunt: 'shunting allowed',
  'expect-stop': 'expect stop', 'expect-clear': 'expect clear', 'expect-slow': 'expect slow', dark: 'dark',
};
/** Does this kind of signal stop trains (and cut the track into blocks)? */
export const stops = (k: SignalKind | undefined) => k !== 'distant';

/** Total turning of a route (degrees): straight routes 0. */
const turning = (net: Network, r: number) => net.routes[r].route.segments.reduce((s, g) => s + (g.kind === 'arc' ? g.angle : 0), 0);
/** Is this route through a turnout the diverging one (more curved than another from the same end)? */
export function diverging(net: Network, r: number): boolean {
  const nr = net.routes[r];
  const sibs = [nr.from, nr.to].flatMap((c) => (c ? net.byConn.get(`${nr.piece}:${c}`) ?? [] : []));
  if (sibs.length < 2) return false;
  return turning(net, r) > Math.min(...sibs.map((s) => turning(net, s))) + 1;
}

/**
 * Signals at logical places: before every set of points (entry, exit, shunting or block signal,
 * depending on where the train comes from and goes to), on the open line between blocks (both
 * directions), and a distant signal some way ahead of each entry signal.
 * `split`: block length on the open line (about a train length; 0 = only at points).
 */
export function placeSignals(pieces: Placed[], net: Network, scenery: SceneryItem[] = [], split = 900): Required<SignalAt>[] {
  const b = buildBlocks(pieces, net, { scenery, split });
  const out: Required<SignalAt>[] = [];
  const has = new Set<string>();
  const add = (piece: number, conn: string, kind: SignalKind) => {
    const k = `${piece}:${conn}`;
    if (has.has(k)) return;
    has.add(k); out.push({ piece, conn, kind });
  };
  const secOf = (piece: number) => b.sections[b.of.get(piece)!];
  // a cluster of points (a station throat, a crossover): does it lead to a station track?
  const throatHasStation = (start: number, from: number) => {
    const seen = new Set<number>([start]), todo = [start];
    while (todo.length) {
      const s = todo.pop()!;
      for (const piece of b.sections[s].pieces) for (const [k, m] of net.mate) {
        if (!k.startsWith(`${piece}:`)) continue;
        const t = b.of.get(Number(m.split(':')[0]));
        if (t == null || seen.has(t)) continue;
        seen.add(t);
        if (b.sections[t].points) todo.push(t);
        else if (t !== from && b.sections[t].stop === 'station') return true;
      }
    }
    return false;
  };
  // clusters of points that touch each other (a station throat); a plain track running between the
  // same two clusters as a platform track is a station track too (the loop beside the platform)
  const cl = b.sections.map((x) => x.id);
  const find = (i: number): number => (cl[i] === i ? i : (cl[i] = find(cl[i])));
  for (const [k, m] of net.mate) {
    const a = b.of.get(Number(k.split(':')[0])), c = b.of.get(Number(m.split(':')[0]));
    if (a != null && c != null && b.sections[a].points && b.sections[c].points) cl[find(a)] = find(c);
  }
  const ends = (sec: number) => {
    const out = new Set<number>();
    for (const piece of b.sections[sec].pieces) for (const [k, m] of net.mate) {
      if (!k.startsWith(`${piece}:`)) continue;
      const t = b.of.get(Number(m.split(':')[0]));
      if (t != null && t !== sec && b.sections[t].points) out.add(find(t));
    }
    return [...out].sort().join(',');
  };
  const stationEnds = new Set(b.sections.filter((x) => x.stop === 'station').map((x) => ends(x.id)));
  const isStationTrack = (sec: number) => b.sections[sec].stop === 'station' || (!b.sections[sec].stop && ends(sec).includes(',') && stationEnds.has(ends(sec)));
  const entries: Required<SignalAt>[] = [];
  for (const [key, mate] of net.mate) {
    const [ps, conn] = key.split(':'), piece = Number(ps);
    const s = secOf(piece), t = secOf(Number(mate.split(':')[0]));
    if (!s || !t || s.points || s === t) continue;
    if (t.points) {
      const kind: SignalKind = isStationTrack(s.id) ? 'exit' : s.stop === 'siding' ? 'shunt' : throatHasStation(t.id, s.id) ? 'entry' : 'block';
      add(piece, conn, kind);
      if (kind === 'entry') entries.push({ piece, conn, kind });
    } else add(piece, conn, 'block'); // between two blocks of open line: one for each direction
  }
  // a distant signal about a braking distance before each entry signal, on the same stretch of open line
  for (const e of entries) {
    const sec = b.of.get(e.piece)!;
    let piece = e.piece, toward = e.conn, dist = 0;
    for (let guard = 0; guard < 40; guard++) {
      const r = net.routes.find((x) => x.piece === piece && (x.from === toward || x.to === toward));
      if (!r) break;
      dist += r.length;
      const back = r.from === toward ? r.to : r.from;
      const m = back ? net.mate.get(`${piece}:${back}`) : undefined;
      if (!m) break;
      const [qs, qc] = m.split(':'), q = Number(qs);
      if (b.of.get(q) !== sec) break;
      if (dist >= 380) { if (!has.has(`${q}:${qc}`)) add(q, qc, 'distant'); break; }
      piece = q; toward = qc;
    }
  }
  return out;
}

/**
 * What every signal shows. Main and shunting signals: stop when `red`, otherwise clear, or slow
 * when the route beyond runs over a turnout set to its diverging track (up to the next signal).
 * Distant signals repeat the next main signal ahead along the turnouts as set.
 */
export function aspects(signals: SignalState[], net: Network, switches: Switches): Map<number, Aspect> {
  const out = new Map<number, Aspect>();
  const at = new Map(signals.map((s) => [`${s.piece}:${s.conn}`, s]));
  /** From a signal's joint, the route that leads on, and the signal next met (and whether a diverging turnout came first). */
  const ahead = (sg: SignalAt) => {
    const m = net.mate.get(`${sg.piece}:${sg.conn}`);
    if (!m) return { next: null as SignalState | null, div: false };
    const [mp, mc] = m.split(':');
    const cands = net.byConn.get(m)!;
    const r0 = cands[(switches[Number(mp)] ?? 0) % cands.length];
    let head = { route: r0, s: net.routes[r0].from === mc ? 0 : net.routes[r0].length, forward: net.routes[r0].from === mc };
    let div = diverging(net, r0) && cands.length > 1;
    for (let d = 0; d < 4000; d += 50) {
      const r = net.routes[head.route], exit = head.forward ? r.to : r.from;
      const room = head.forward ? r.length - head.s : head.s;
      if (room <= 50 && exit) {
        const sg2 = at.get(`${r.piece}:${exit}`);
        if (sg2 && sg2.kind !== 'distant') return { next: sg2, div };
      }
      const res = advanceHead(net, head, 50, switches);
      if (res.blocked) break;
      if (res.head.route !== head.route) {
        const nr = net.routes[res.head.route];
        const enteredFrom = res.head.forward ? nr.from : nr.to;
        if ((net.byConn.get(`${nr.piece}:${enteredFrom}`)?.length ?? 0) > 1 && diverging(net, res.head.route)) div = true;
      }
      head = res.head;
    }
    return { next: null, div };
  };
  const main = (sg: SignalState): Aspect => sg.red ? 'stop' : sg.kind === 'shunt' ? 'shunt' : ahead(sg).div ? 'slow' : 'clear';
  for (const sg of signals) if (sg.kind !== 'distant') out.set(sg.id, main(sg));
  for (const sg of signals) if (sg.kind === 'distant') {
    const n = ahead(sg).next;
    const a = n ? out.get(n.id) : undefined;
    out.set(sg.id, a === 'stop' || a === 'shunt' ? 'expect-stop' : a === 'slow' ? 'expect-slow' : a === 'clear' ? 'expect-clear' : 'dark');
  }
  return out;
}

/** The colours of the lamps a signal shows, top to bottom (for drawing). */
export function lamps(kind: SignalKind | undefined, a: Aspect): string[] {
  const R = '#e0342c', G = '#2fb35a', Y = '#f2b300', W = '#f4f1e8', OFF = '#3d4449';
  switch (kind ?? 'block') {
    case 'distant': return a === 'expect-stop' ? [Y, Y] : a === 'expect-slow' ? [G, Y] : a === 'expect-clear' ? [G, G] : [OFF, OFF];
    case 'shunt': return a === 'stop' ? [R, R] : [W, W];
    case 'block': return a === 'stop' ? [R, OFF] : [OFF, G];
    default: return a === 'stop' ? [R, OFF, OFF] : a === 'slow' ? [OFF, G, Y] : [OFF, G, OFF];
  }
}
export type { Blocks };
