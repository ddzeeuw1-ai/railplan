// Draws track pieces to true size as SVG: roadbed, sleepers, rails and centre
// conductor. Units are millimetres; y is flipped for the screen.
import { advance, type Piece, type Pose, type Segment } from './geometry.ts';
import { lookOf, RENDER, SYSTEMS, systemOf } from './c-track.ts';

export const STYLE = {
  bedding: '#b8b1a2', beddingEdge: '#8f887a', sleeper: '#6a5b4c',
  rail: '#22282e', stud: '#22282e', connector: '#c2553a',
  sleeperPitch: 7.4, sleeperLength: 29, sleeperWidth: 2.6, railWidth: 1.1,
};

/** Poses along a path, every `step` millimetres. */
export function samplePath(start: Pose, segments: Segment[], step = 2): Pose[] {
  const out: Pose[] = [start];
  let p = start;
  for (const s of segments) {
    const len = s.kind === 'line' ? s.length : (s.angle * Math.PI * s.radius) / 180;
    const n = Math.max(1, Math.ceil(len / step));
    for (let i = 0; i < n; i++) {
      p = advance(p, s.kind === 'line' ? { ...s, length: s.length / n } : { ...s, angle: s.angle / n });
      out.push(p);
    }
  }
  return out;
}

const offset = (p: Pose, d: number) => {
  const h = (p.heading * Math.PI) / 180;
  return [p.x - d * Math.sin(h), -(p.y + d * Math.cos(h))];
};
const poly = (pts: Pose[], d: number) =>
  pts.map((p) => offset(p, d).map((v) => v.toFixed(2)).join(',')).join(' ');

/** LEGO track: dark grey plastic, wide sleepers every 32 mm, no ballast and no centre studs. */
function renderLego(piece: Piece, opts: { connectors?: boolean }): string {
  const sys = SYSTEMS.lego, gauge = sys.gauge, bed = sys.roadbed.width, rail = 3.6;
  const samples = piece.routes.map((r) => samplePath(r.start, r.segments, 2));
  const f = (v: number) => v.toFixed(2);
  const line = (pts: Pose[], d: number, color: string, width: number, extra = '') =>
    `<polyline points="${poly(pts, d)}" fill="none" stroke="${color}" stroke-width="${width}"${extra}/>`;
  let ties = '';
  samples.forEach((pts, k) => {
    for (let i = 8; i < pts.length; i += 16) {
      const p = pts[i];
      if (samples.slice(0, k).some((o) => o.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 20))) continue;
      const [x1, y1] = offset(p, bed / 2), [x2, y2] = offset(p, -bed / 2);
      ties += `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="#6c6e68" stroke-width="14"/><line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="#80827c" stroke-width="2" stroke-dasharray="1 7"/>`;
    }
  });
  const half = gauge / 2 + rail / 2;
  const ticks = piece.connectors.map((c) => {
    const p = { x: c.x, y: c.y, heading: c.heading };
    const [x1, y1] = offset(p, bed / 2), [x2, y2] = offset(p, -bed / 2);
    return `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${STYLE.connector}" stroke-width="1.2"/>`;
  }).join('');
  return [
    samples.map((p) => line(p, 0, '#000', bed, ' stroke-opacity="0.06"')).join(''),
    ties,
    samples.map((p) => line(p, half, '#585a55', rail + 1.4) + line(p, -half, '#585a55', rail + 1.4) + line(p, half, '#9a9c97', rail - 0.6) + line(p, -half, '#9a9c97', rail - 0.6)).join(''),
    opts.connectors === false ? '' : ticks,
  ].join('');
}

export function renderPiece(piece: Piece, opts: { connectors?: boolean } = {}): string {
  if (systemOf(piece.article) === 'lego') return renderLego(piece, opts);
  // colours, studs and bed of the piece's own system (Märklin C: the STYLE colours)
  const look = lookOf(piece.article), col = look.plan;
  const half = RENDER.gauge / 2 + STYLE.railWidth / 2;
  const samples = piece.routes.map((r) => samplePath(r.start, r.segments));
  const layer = (fn: (pts: Pose[]) => string) => samples.map(fn).join('');
  const line = (pts: Pose[], d: number, color: string, width: number) =>
    `<polyline points="${poly(pts, d)}" fill="none" stroke="${color}" stroke-width="${width}"/>`;
  // Sleepers: on turnouts and crossings the first path's sleepers run on under the
  // other paths, which then draw no sleepers of their own there.
  const REACH = 22;
  const HALF = (look.bed ? STYLE.sleeperLength : look.sleeper.length) / 2;
  const every = Math.round(STYLE.sleeperPitch / 2);
  const f = (v: number) => v.toFixed(2);
  let sleeperSvg = '';
  samples.forEach((pts, k) => {
    for (let i = Math.floor(every / 2); i < pts.length; i += every) {
      const p = pts[i];
      const h = (p.heading * Math.PI) / 180;
      const [cx, cy] = offset(p, 0);
      if (look.studs) sleeperSvg += `<circle cx="${f(cx)}" cy="${f(cy)}" r="0.7" fill="${STYLE.stud}"/>`;
      const covered = samples.slice(0, k).some((o) => o.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < REACH));
      if (covered) continue;
      let lo = -HALF, hi = HALF;
      for (const o of samples.slice(k + 1)) for (const q of o) {
        const dx = q.x - p.x, dy = q.y - p.y;
        if (Math.abs(dx * Math.cos(h) + dy * Math.sin(h)) > 1.2) continue;
        const lat = -dx * Math.sin(h) + dy * Math.cos(h);
        if (Math.abs(lat) <= REACH + 1) { lo = Math.min(lo, lat - HALF); hi = Math.max(hi, lat + HALF); }
      }
      const [x1, y1] = offset(p, hi), [x2, y2] = offset(p, lo);
      sleeperSvg += `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${col.sleeper}" stroke-width="${look.bed ? STYLE.sleeperWidth : look.sleeper.width}"/>`;
    }
  });
  const ticks = piece.connectors.map((c) => {
    const p = { x: c.x, y: c.y, heading: c.heading };
    const [x1, y1] = offset(p, RENDER.beddingWidth / 2);
    const [x2, y2] = offset(p, -RENDER.beddingWidth / 2);
    return `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="${STYLE.connector}" stroke-width="1.2"/>`;
  }).join('');
  return [
    // track without a bed: only a faint footprint under the sleepers
    look.bed ? layer((p) => line(p, 0, col.bedEdge, RENDER.beddingWidth)) : layer((p) => line(p, 0, col.bed, RENDER.beddingWidth + 4).replace('/>', ' stroke-opacity="0.35"/>')),
    look.bed ? layer((p) => line(p, 0, col.bed, RENDER.beddingWidth - 2)) : '',
    sleeperSvg,
    layer((p) => line(p, half, col.rail, STYLE.railWidth) + line(p, -half, col.rail, STYLE.railWidth)),
    opts.connectors === false ? '' : ticks,
  ].join('');
}

/** Bounding box in screen coordinates (y flipped), including the roadbed. */
export function bounds(piece: Piece) {
  const m = SYSTEMS[systemOf(piece.article)].roadbed.width / 2;
  const pts = piece.routes.flatMap((r) => samplePath(r.start, r.segments));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => -p.y);
  const x = Math.min(...xs) - m, y = Math.min(...ys) - m;
  return { x, y, w: Math.max(...xs) + m - x, h: Math.max(...ys) + m - y };
}

/** Only a track piece's centre lines; colour and width come from the enclosing element. */
export function centrelines(piece: Piece): string {
  return piece.routes
    .map((r) => `<polyline points="${poly(samplePath(r.start, r.segments, 4), 0)}" fill="none"/>`)
    .join('');
}
