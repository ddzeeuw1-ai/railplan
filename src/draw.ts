// Tekenen en slepen: spoor trekken vanaf een open uiteinde, en een los stuk laten vastklikken.
import { C_TRACK } from './c-track.ts';
import { CLOSING_ARTICLES, buildClosure, findClosures, movesFor, step, type Move } from './close.ts';
import { analyse, attach, replacements, worldConnectors, type Placed, type WorldConn } from './layout.ts';
import type { Hole, Pt } from './table.ts';

type Pose = { x: number; y: number; heading: number };

/** Bochten van dezelfde straal, van groot naar klein (30°, 15°, 7,5°). */
export const CURVE_FAMILY: Record<string, string[]> = {
  '24130': ['24130', '24115', '24107'], '24230': ['24230', '24215', '24207'], '24330': ['24330', '24315'],
  '24430': ['24430'], '24530': ['24530'],
};
/** De 30°-bocht van de straal waar dit artikel bij hoort; R1 als het geen bocht is. */
export function familyOf(article: string | undefined): string {
  for (const [base, list] of Object.entries(CURVE_FAMILY)) if (article && list.includes(article)) return base;
  return '24130';
}

const STRAIGHT_MOVES = movesFor(Object.values(C_TRACK).filter((p) => p.category === 'recht').map((p) => p.article))
  .sort((a, b) => b.len - a.len);
const CLOSE_MOVES = movesFor(CLOSING_ARTICLES);
const offTo = (p: Pose, t: Pt) => {
  const bearing = (Math.atan2(t.y - p.y, t.x - p.x) * 180) / Math.PI;
  return ((((bearing - p.heading) % 360) + 540) % 360) - 180;
};

/**
 * Stuurt vanaf `start` naar het punt `target`: rechtdoor als de neus goed staat, anders
 * bijdraaien met bochten van de gekozen straal. Stopt vlak bij het doel.
 */
/** Hoeveel er van elk artikel nog over is; null betekent: alles mag. */
export type Left = Record<string, number> | null;

export function greedyPath(start: Pose, target: Pt, curve = '24130', coarse = false, left: Left = null): Move[] {
  const used = new Map<string, number>();
  const free = (m: Move) => !left || (left[m.article] ?? 0) - (used.get(m.article) ?? 0) > 0;
  // coarse: alleen bochten van 30°, zodat het vervolg makkelijk precies te sluiten is
  const family = CURVE_FAMILY[familyOf(curve)].slice(0, coarse ? 1 : 3).map((a) => movesFor([a])); // per hoek: [links, rechts]
  const radius = C_TRACK[familyOf(curve)].routes[0].length / (Math.PI / 6);
  const out: Move[] = [];
  let pose = start, sameWay = 0, lastTurn = 0, turned = 0;
  // afstand tot het doel na elk stuk; het pad eindigt waar het er het dichtst bij was
  const reach: number[] = [];
  const d0 = Math.hypot(target.x - start.x, target.y - start.y);
  for (let i = 0; i < 60; i++) {
    const d = Math.hypot(target.x - pose.x, target.y - pose.y);
    if (d < 45) break;
    const off = offTo(pose, target), abs = Math.abs(off);
    let move: Move | undefined, forced = false;
    if (abs <= (coarse ? 15 : 4)) move = STRAIGHT_MOVES.find((m) => m.len <= d + 20 && free(m));
    else {
      // ligt het doel binnen de draaicirkel, dan eerst een stukje rechtdoor om ruimte te maken
      const h = ((pose.heading + (off > 0 ? 90 : -90)) * Math.PI) / 180;
      const centre = { x: pose.x + radius * Math.cos(h), y: pose.y + radius * Math.sin(h) };
      if (Math.hypot(target.x - centre.x, target.y - centre.y) < radius - 25 && abs < 100) { move = STRAIGHT_MOVES.find((m) => m.len <= 190 && free(m)); forced = true; }
      else {
        // de bocht waarvan de hoek het best past, uit wat er (nog) is
        const usable = family.filter((f) => free(f[0]));
        const ang = (f: Move[]) => Math.min(f[0].dh, 360 - f[0].dh);
        const best = usable.sort((p, q) => Math.abs(ang(p) - Math.min(abs, 30)) - Math.abs(ang(q) - Math.min(abs, 30)))[0];
        move = best?.[off > 0 ? 0 : 1];
      }
    }
    if (!move) break;
    const next = step(pose, move);
    if (move.dh === 0 && !forced && Math.hypot(target.x - next.x, target.y - next.y) > d) break;
    // niet eindeloos rondjes draaien om een doel dat binnen de bocht ligt
    const way = move.dh === 0 ? 0 : move.via === 'a' ? 1 : -1;
    sameWay = way !== 0 && way === lastTurn ? sameWay + 1 : way !== 0 ? 1 : sameWay;
    if (way !== 0) lastTurn = way;
    if (sameWay > 12) break;
    // meer dan een halve draai is geen route meer maar een lus om een doel dat niet te halen is
    turned += way * Math.min(move.dh, 360 - move.dh);
    if (Math.abs(turned) > 270) break;
    out.push(move);
    // ver doordraaien telt als omweg: 1,2 mm per graad boven de 120°
    reach.push(Math.hypot(target.x - next.x, target.y - next.y) + Math.max(0, Math.abs(turned) - 120) * 1.2);
    used.set(move.article, (used.get(move.article) ?? 0) + 1);
    pose = next;
  }
  // ligt het doel binnen de draaicirkel, dan cirkelt de bocht eromheen: knip af op het dichtste punt
  let best = -1, bd = d0;
  reach.forEach((r, i) => { if (r < bd - 1) { bd = r; best = i; } });
  const path = out.slice(0, best + 1);
  const off0 = offTo(start, target);
  if (d0 >= 45 && Math.abs(off0) > 15 && path.every((m) => m.dh === 0)) {
    // niet te halen met deze straal: één bocht die kant op, zodat het spoor de cursor toch volgt
    const first = family.find((f) => !left || (left[f[0].article] ?? 0) > 0);
    return first ? [first[off0 > 0 ? 0 : 1]] : [];
  }
  return path;
}

const build = (start: Pose, moves: Move[], id0: number): Placed[] => {
  const out: Placed[] = [];
  let p = start;
  for (const m of moves) { out.push(attach(p, m.article, m.via, id0 + out.length)); p = step(p, m); }
  return out;
};

export interface Drawn { pieces: Placed[]; connected: boolean; clean: boolean }

/**
 * Spoor vanaf het open uiteinde `from` naar de cursor. Hangt de cursor boven een ander open
 * uiteinde (`to`), dan wordt een reeks gezocht die daar precies op aansluit.
 */
export function drawPath(
  pieces: Placed[], from: WorldConn, cursor: Pt, to: WorldConn | null,
  table: Pt[], holes: Hole[], curve: string, id0: number, left: Left = null,
): Drawn {
  const owned = (m: Move) => !left || (left[m.article] ?? 0) > 0;
  const check = (extra: Placed[]) => {
    if (left) {
      const n = new Map<string, number>();
      for (const p of extra) n.set(p.article, (n.get(p.article) ?? 0) + 1);
      if ([...n].some(([a, k]) => k > (left[a] ?? 0))) return false;
    }
    const a = analyse([...pieces, ...extra], table, holes);
    return !extra.some((p) => a.collisions.has(p.id) || a.outside.has(p.id));
  };
  if (!to) {
    const extra = build(from, greedyPath(from, cursor, curve, false, left), id0);
    return { pieces: extra, connected: false, clean: check(extra) };
  }
  // Eerst naar een punt recht voor het doel sturen, dan het laatste stuk precies sluiten.
  // Er worden meerdere aanlopen geprobeerd: direct, en met eerst een recht stuk.
  const h = (to.heading * Math.PI) / 180;
  const aim = { x: to.x + 260 * Math.cos(h), y: to.y + 260 * Math.sin(h) };
  const base = familyOf(curve);
  const fast = movesFor([...STRAIGHT_MOVES.map((m) => m.article), base]).filter(owned);
  const all = CLOSE_MOVES.filter(owned);
  const leads: Move[][] = [greedyPath(from, aim, curve, true, left)];
  for (const s of STRAIGHT_MOVES.filter(owned)) leads.push([s, ...greedyPath(step(from, s), aim, curve, true, left)]);
  let fallback: Placed[] | null = null;
  const attempt = (prefix: Move[], moves: Move[]): Drawn | null => {
    const end = prefix.reduce(step, from as Pose);
    if (Math.hypot(to.x - end.x, to.y - end.y) > 1900) return null;
    for (const raw of findClosures(end, to, moves, 3, 6)) {
      const head = build(from, prefix, id0);
      const extra = [...head, ...buildClosure(end, to, raw, id0 + head.length)];
      if (check(extra)) return { pieces: extra, connected: true, clean: true };
      fallback ??= extra;
    }
    return null;
  };
  // korte gaten en scheve hoeken: alle rechte stukken en bochten proberen
  const direct = attempt([], all);
  if (direct) return direct;
  for (const lead of leads)
    for (let cut = 0; cut <= lead.length; cut++) {
      const hit = attempt(lead.slice(0, lead.length - cut), fast);
      if (hit) return hit;
    }
  for (let cut = 0; cut <= Math.min(3, leads[0].length); cut++) {
    const hit = attempt(leads[0].slice(0, leads[0].length - cut), all);
    if (hit) return hit;
  }
  if (fallback) return { pieces: fallback, connected: true, clean: false };
  const extra = build(from, greedyPath(from, to, curve, false, left), id0);
  return { pieces: extra, connected: false, clean: check(extra) };
}

export interface Snapped { placed: Placed; target: WorldConn | null; via: string }

/**
 * Plaats voor een stuk dat boven de tafel zweeft. Dicht bij een open uiteinde klikt het daarop
 * vast, in de stand waarbij het stuk het dichtst onder de cursor ligt (zo kies je de kant van
 * een bocht door de cursor naar die kant te bewegen). Anders ligt het los onder de cursor.
 */
export function snapPlacement(article: string, cursor: Pt, rot: number, open: WorldConn[], reach: number, id: number): Snapped {
  const centreOf = (p: Placed) => {
    const cs = worldConnectors(p);
    return { x: cs.reduce((s, c) => s + c.x, 0) / cs.length, y: cs.reduce((s, c) => s + c.y, 0) / cs.length };
  };
  const near = open.filter((o) => Math.hypot(o.x - cursor.x, o.y - cursor.y) <= reach)
    .sort((p, q) => Math.hypot(p.x - cursor.x, p.y - cursor.y) - Math.hypot(q.x - cursor.x, q.y - cursor.y))[0];
  if (near) {
    let best: Snapped | null = null, bestD = Infinity;
    for (const c of C_TRACK[article].connectors) {
      const placed = attach(near, article, c.id, id), m = centreOf(placed);
      // het midden van een stuk met één aansluitpunt ligt op dat punt: neem dan de afstand tot het eind
      const d = Math.hypot(m.x - cursor.x, m.y - cursor.y);
      if (d < bestD) { bestD = d; best = { placed, target: near, via: c.id }; }
    }
    if (best) return best;
  }
  const free = attach({ x: 0, y: 0, heading: rot }, article, 'a', id), m = centreOf(free);
  return { placed: { ...free, x: free.x + cursor.x - m.x, y: free.y + cursor.y - m.y }, target: null, via: 'a' };
}

export const TURNOUTS = ['24611', '24612', '24671', '24672', '24711', '24712'];

const turning = (pieces: Placed[]) =>
  pieces.reduce((sum, p) => sum + (C_TRACK[p.article].category === 'bocht' ? C_TRACK[p.article].routes[0].length / (C_TRACK[familyOf(p.article)].routes[0].length / 30) : 0), 0);

/**
 * Tekenen naar een bestaand spoor: zet een wissel in het spoor bij de cursor (het aangewezen
 * stuk of een buurstuk, waar de aftakking het best uitkomt) en tekent het spoor tot die
 * aftakking. Geeft null als er in de buurt geen wissel past waarop het spoor aansluit.
 */
export function turnoutConnect(
  pieces: Placed[], over: Placed, from: WorldConn, cursor: Pt,
  table: Pt[], holes: Hole[], curve: string, left: Left = null, clearance = 75,
): (Drawn & { swap: Placed }) | null {
  const centre = (p: Placed) => { const c = worldConnectors(p); return { x: c.reduce((s, k) => s + k.x, 0) / c.length, y: c.reduce((s, k) => s + k.y, 0) / c.length }; };
  // het aangewezen stuk en de stukken eromheen, dichtstbijzijnde eerst
  const near = pieces.filter((p) => p.id !== from.piece && Math.hypot(centre(p).x - cursor.x, centre(p).y - cursor.y) < 650)
    .sort((a, b) => (a.id === over.id ? -1 : b.id === over.id ? 1 : Math.hypot(centre(a).x - cursor.x, centre(a).y - cursor.y) - Math.hypot(centre(b).x - cursor.x, centre(b).y - cursor.y)));
  const options: { target: Placed; swap: Placed; to: WorldConn; score: number }[] = [];
  for (const target of near) {
    const others = pieces.filter((p) => p.id !== target.id).flatMap(worldConnectors);
    for (const article of TURNOUTS) {
      if (left && !(left[article] > 0)) continue;
      for (const swap of replacements(target, pieces, article))
        for (const c of worldConnectors(swap)) {
          if (others.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < 3)) continue; // dit uiteinde zit al vast
          // de aftakking moet naar het begin van de nieuwe lijn wijzen, en die naar de aftakking
          const dx = from.x - c.x, dy = from.y - c.y, d = Math.hypot(dx, dy) || 1;
          const hc = (c.heading * Math.PI) / 180, hf = (from.heading * Math.PI) / 180;
          const a1 = (dx * Math.cos(hc) + dy * Math.sin(hc)) / d, a2 = -(dx * Math.cos(hf) + dy * Math.sin(hf)) / d;
          if (a1 < -0.2 || a2 < -0.2) continue;
          options.push({ target, swap, to: c, score: d * (3 - a1 - a2) + (target.id === over.id ? 0 : 150) });
        }
    }
  }
  options.sort((a, b) => a.score - b.score);
  let best: (Drawn & { swap: Placed; cost: number }) | null = null;
  const owned = CLOSE_MOVES.filter((m) => !left || (left[m.article] ?? 0) > 0);
  // bij voorkeur alleen recht spoor, bochten van de straal waarmee je bouwt en de tegenboog van de wissel
  const family = new Set([...CURVE_FAMILY[familyOf(curve)], '24224', '24206']);
  const tidy = owned.filter((m) => C_TRACK[m.article].category === 'recht' || family.has(m.article));
  for (const [moves, n] of [[tidy, 10], [owned, 6]] as const) {
  if (best?.clean) break;
  for (const o of options.slice(0, n)) {
    const with_ = pieces.map((p) => (p.id === o.target.id ? o.swap : p));
    // snel: direct sluiten met hooguit 6 stukken, of eerst grof richting de aftakking en dan sluiten
    const ways: Move[][] = [[]];
    const dist = Math.hypot(o.to.x - from.x, o.to.y - from.y);
    if (dist > 700) {
      const h = (o.to.heading * Math.PI) / 180;
      const lead = greedyPath(from, { x: o.to.x + 300 * Math.cos(h), y: o.to.y + 300 * Math.sin(h) }, curve, true, left);
      for (let cut = 0; cut <= Math.min(4, lead.length); cut++) ways.push(lead.slice(0, lead.length - cut));
    }
    for (const prefix of ways) {
      const end = prefix.reduce(step, from as Pose);
      if (Math.hypot(o.to.x - end.x, o.to.y - end.y) > 1500) continue;
      const raw = findClosures(end, o.to, moves, 3, 4)[0];
      if (!raw) continue;
      const head = build(from, prefix, 900000);
      const extra = [...head, ...buildClosure(end, o.to, raw, 900000 + head.length)];
      if (turning(extra) > 200) continue; // geen lussen
      if (left) {
        const n = new Map<string, number>();
        for (const p of [...extra, o.swap]) n.set(p.article, (n.get(p.article) ?? 0) + 1);
        if ([...n].some(([art, k]) => k > (left[art] ?? 0))) continue;
      }
      const a = analyse([...with_, ...extra], table, holes, clearance);
      const clean = !extra.some((p) => a.collisions.has(p.id) || a.outside.has(p.id)) && !a.collisions.has(o.swap.id);
      const cost = extra.length + turning(extra) / 30 + (clean ? 0 : 100);
      if (!best || cost < best.cost) best = { pieces: extra, connected: true, clean, swap: o.swap, cost };
      break;
    }
    if (best?.clean && best.pieces.length <= 5) break;
  }
  }
  if (!best) return null;
  const { cost: _c, ...out } = best;
  return out;
}
