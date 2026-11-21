// Geometry core. Units: millimetres and degrees. Mathematical axes: x to the right,
// y up, angles anticlockwise. (Drawing may flip y later.)

export type Pose = { x: number; y: number; heading: number };

export type Segment =
  | { kind: 'line'; length: number }
  | { kind: 'arc'; radius: number; angle: number; turn: 'left' | 'right' };

export interface PathDef {
  /** Start pose in local coordinates; by default the origin, heading 0°. */
  start?: Pose;
  segments: Segment[];
}

export interface PieceDef {
  article: string;
  name: string;
  category: 'straight' | 'curve' | 'turnout' | 'crossing' | 'buffer';
  paths: PathDef[];
  /** The first path dead-ends (buffer stop): no connector at its end. */
  deadEnd?: boolean;
  /** Where the dimensions come from, or how certain they are. */
  note?: string;
}

/** Connector: position plus the heading pointing away from the piece. */
export interface Connector { id: string; x: number; y: number; heading: number }

export interface Route { from: string; to: string; start: Pose; segments: Segment[]; length: number }

export interface Piece extends PieceDef { connectors: Connector[]; routes: Route[] }

const rad = (deg: number) => (deg * Math.PI) / 180;
export const norm = (deg: number) => ((deg % 360) + 360) % 360;

export function advance(p: Pose, s: Segment): Pose {
  const h = rad(p.heading);
  if (s.kind === 'line') {
    return { x: p.x + s.length * Math.cos(h), y: p.y + s.length * Math.sin(h), heading: p.heading };
  }
  const sign = s.turn === 'left' ? 1 : -1;
  const cx = p.x - sign * s.radius * Math.sin(h);
  const cy = p.y + sign * s.radius * Math.cos(h);
  const h2 = rad(p.heading + sign * s.angle);
  return {
    x: cx + sign * s.radius * Math.sin(h2),
    y: cy - sign * s.radius * Math.cos(h2),
    heading: norm(p.heading + sign * s.angle),
  };
}

export const segmentLength = (s: Segment) =>
  s.kind === 'line' ? s.length : rad(s.angle) * s.radius;

const ORIGIN: Pose = { x: 0, y: 0, heading: 0 };

/** Derives connectors and routes from a track piece's paths. */
export function buildPiece(def: PieceDef): Piece {
  const connectors: Connector[] = [];
  const idFor = (x: number, y: number, heading: number): string => {
    const hit = connectors.find(
      (c) => Math.hypot(c.x - x, c.y - y) < 0.05 && Math.abs(norm(c.heading - heading + 180) - 180) < 0.05,
    );
    if (hit) return hit.id;
    const id = String.fromCharCode(97 + connectors.length);
    connectors.push({ id, x, y, heading: norm(heading) });
    return id;
  };
  const routes: Route[] = def.paths.map((path, i) => {
    const start = path.start ?? ORIGIN;
    const end = path.segments.reduce(advance, start);
    const from = idFor(start.x, start.y, start.heading + 180);
    const to = def.deadEnd && i === 0 ? '' : idFor(end.x, end.y, end.heading);
    const length = path.segments.reduce((sum, s) => sum + segmentLength(s), 0);
    return { from, to, start, segments: path.segments, length };
  });
  return { ...def, connectors, routes };
}

/**
 * Enters a track piece at connector `from` with running pose `world`
 * and returns the running pose on leaving through `to`.
 */
export function traverse(world: Pose, piece: Piece, from: string, to: string): Pose {
  const cf = piece.connectors.find((c) => c.id === from);
  const ct = piece.connectors.find((c) => c.id === to);
  if (!cf || !ct) throw new Error(`${piece.article}: unknown connector ${from}/${to}`);
  const linked = piece.routes.some(
    (r) => (r.from === from && r.to === to) || (r.from === to && r.to === from),
  );
  if (!linked) throw new Error(`${piece.article}: no route ${from} -> ${to}`);
  const rot = world.heading - (cf.heading + 180);
  const c = Math.cos(rad(rot));
  const s = Math.sin(rad(rot));
  const dx = ct.x - cf.x;
  const dy = ct.y - cf.y;
  return { x: world.x + c * dx - s * dy, y: world.y + s * dx + c * dy, heading: norm(ct.heading + rot) };
}

/** Mirrors a track piece (left becomes right). */
export function mirror(def: PieceDef, article: string, name: string): PieceDef {
  return {
    ...def,
    article,
    name,
    paths: def.paths.map((p) => ({
      start: p.start && { x: p.start.x, y: -p.start.y, heading: norm(-p.start.heading) },
      segments: p.segments.map((s) =>
        s.kind === 'arc' ? { ...s, turn: s.turn === 'left' ? 'right' : 'left' } : s,
      ),
    })),
  };
}

/** Placement of a track piece in the world: position of the local origin plus rotation. */
export interface Placement { article: string; x: number; y: number; rot: number }

/** Placement of a track piece whose connector `from` lies at running pose `world`. */
export function place(world: Pose, piece: Piece, from: string): Placement {
  const cf = piece.connectors.find((c) => c.id === from);
  if (!cf) throw new Error(`${piece.article}: unknown connector ${from}`);
  const rot = world.heading - (cf.heading + 180);
  const c = Math.cos(rad(rot));
  const s = Math.sin(rad(rot));
  return { article: piece.article, x: world.x - (c * cf.x - s * cf.y), y: world.y - (s * cf.x + c * cf.y), rot: norm(rot) };
}
