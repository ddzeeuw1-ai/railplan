// Track systems as data. A track system (Märklin C, and later others) is described in a JSON file
// in `systems/`: its gauge and roadbed, named radii and angles, and its pieces in a few short
// forms (straight, curve, turnout, three-way, crossing, buffer, or explicit paths, or the mirror
// image of another piece). `loadSystem` turns that into the pieces the editor works with;
// `checkSystem` finds mistakes and runs the system's own geometry checks (circles that must
// close, parallel tracks at a known spacing), so a new system can be added without touching code.
import { buildPiece, mirror, traverse, type PathDef, type Piece, type PieceDef, type Pose, type Segment } from './geometry.ts';

type Num = number | string; // a number, or the name of an entry in `radii` / `angles`
type SegmentData = { line: number } | { arc: Num; angle: Num; turn?: 'left' | 'right' };
type Category = PieceDef['category'];
export type PieceData = { article: string; name?: string; note?: string } & (
  | { type: 'straight'; length: number; mirrorOf?: undefined }
  | { type: 'curve'; radius: Num; angle: Num; mirrorOf?: undefined }
  | { type: 'turnout'; hand: 'left' | 'right'; length: number; radius: Num; angle: Num; mirrorOf?: undefined }
  | { type: 'three-way'; length: number; radius: Num; angle: Num; mirrorOf?: undefined }
  | { type: 'crossing'; length: number; angle: Num; slips?: boolean; mirrorOf?: undefined }
  | { type: 'buffer'; length: number; mirrorOf?: undefined }
  | { type: 'paths'; category: Category; paths: { start?: Pose; segments: SegmentData[] }[]; deadEnd?: boolean; mirrorOf?: undefined }
  | { mirrorOf: string; type?: undefined }
);
type Step = [article: string, from?: string, to?: string];
export interface CheckData {
  name: string;
  route: Step[];
  /** Repeat the route this many times (default 1). */
  times?: number;
  /** The route must end where it started, facing the same way. */
  closes?: boolean;
  /** Expected end pose (only the given fields are checked). */
  end?: Partial<Pose>;
  /** The route must end at the same point as this other route. */
  same?: Step[];
  /** In mm (default 0.5) and, for the heading, a hundredth of that in degrees. */
  tolerance?: number;
}
export interface SystemData {
  id: string;
  name: string;
  maker?: string;
  scale: string;
  /** Distance between the rails in mm. */
  gauge: number;
  /** Width of the roadbed in mm, and whether that has been measured. */
  roadbed: { width: number; verified?: boolean };
  source?: string;
  radii: Record<string, number>;
  angles?: Record<string, number>;
  pieces: PieceData[];
  checks?: CheckData[];
  /** The pieces the generator and the ready-made motifs build with (see systems/README.md). */
  roles?: Roles;
}
/** Standard pieces of a system: the straight and curve a loop is made of, the turnouts, the curve
 * that brings a turnout's branch back parallel, and a buffer stop. */
export interface Roles { straight: string; curve: string; turnoutLeft?: string; turnoutRight?: string; counterCurve?: string; buffer?: string }
export interface TrackSystem {
  id: string; name: string; maker?: string; scale: string;
  gauge: number; roadbed: { width: number; verified: boolean };
  radii: Record<string, number>; angles: Record<string, number>;
  pieces: Record<string, Piece>;
  roles?: Roles;
  /** Left and right versions of the same piece, both ways round. */
  mirrors: Record<string, string>;
}

const sin = (deg: number) => Math.sin((deg * Math.PI) / 180);
const cos = (deg: number) => Math.cos((deg * Math.PI) / 180);
const tan = (deg: number) => Math.tan((deg * Math.PI) / 180);
const fmt = (n: number) => String(Math.round(n * 10) / 10);

/** Turns the data of one system into piece definitions; throws on a reference it cannot resolve. */
function definitions(sys: SystemData): PieceDef[] {
  const angles = sys.angles ?? {};
  const look = (table: Record<string, number>, what: string) => (v: Num, at: string): number => {
    const n = typeof v === 'number' ? v : table[v];
    if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`${at}: unknown ${what} "${v}"`);
    return n;
  };
  const R = look(sys.radii, 'radius'), A = look(angles, 'angle');
  const radiusName = (v: Num) => (typeof v === 'string' && /^R\d/.test(v) ? `${v} ` : '');
  const line = (length: number): Segment => ({ kind: 'line', length });
  const arc = (radius: number, angle: number, turn: 'left' | 'right' = 'left'): Segment => ({ kind: 'arc', radius, angle, turn });
  const turnoutPaths = (length: number, r: number, a: number): PathDef[] => [
    { segments: [line(length)] },
    { segments: [line(length - r * sin(a)), arc(r, a)] },
  ];
  const TURNOUT_NOTE = 'Lead-in of the diverging branch derived from length, radius and angle.';

  const out = new Map<string, PieceDef>();
  for (const p of sys.pieces) {
    const at = `piece ${p.article}`;
    let def: PieceDef;
    if (p.mirrorOf !== undefined) {
      const base = out.get(p.mirrorOf);
      if (!base) throw new Error(`${at}: mirrorOf "${p.mirrorOf}" is not defined before it`);
      def = mirror(base, p.article, p.name ?? `${base.name} (mirrored)`);
      if (p.note) def.note = p.note;
    } else switch (p.type) {
      case 'straight':
        def = { article: p.article, name: `Straight ${fmt(p.length)} mm`, category: 'straight', paths: [{ segments: [line(p.length)] }] };
        break;
      case 'curve': {
        const a = A(p.angle, at);
        def = { article: p.article, name: `Curve ${radiusName(p.radius)}${fmt(a)}°`, category: 'curve', paths: [{ segments: [arc(R(p.radius, at), a)] }] };
        break;
      }
      case 'turnout': {
        def = { article: p.article, name: `${p.hand === 'left' ? 'Left' : 'Right'} turnout`, category: 'turnout', paths: turnoutPaths(p.length, R(p.radius, at), A(p.angle, at)), note: TURNOUT_NOTE };
        if (p.hand === 'right') def = mirror(def, p.article, def.name);
        break;
      }
      case 'three-way': {
        const left: PieceDef = { article: '', name: '', category: 'turnout', paths: turnoutPaths(p.length, R(p.radius, at), A(p.angle, at)) };
        def = { article: p.article, name: 'Three-way turnout', category: 'turnout', paths: [...left.paths, mirror(left, '', '').paths[1]], note: TURNOUT_NOTE };
        break;
      }
      case 'crossing': {
        const a = A(p.angle, at), half = p.length / 2;
        const start2 = { x: half - half * cos(a), y: -half * sin(a), heading: a };
        const paths: PathDef[] = [{ segments: [line(p.length)] }, { start: start2, segments: [line(p.length)] }];
        if (p.slips) {
          // radius chosen so the arc runs exactly from end to end
          const r = half / tan(a / 2);
          paths.push({ segments: [arc(r, a)] }, { start: start2, segments: [arc(r, a, 'right')] });
        }
        def = { article: p.article, name: p.slips ? 'Double slip switch' : 'Crossing', category: p.slips ? 'turnout' : 'crossing', paths,
          note: p.slips ? `Curve radius derived (${fmt(r(half, a))} mm) so the arcs meet the ends.` : undefined };
        break;
      }
      case 'buffer':
        def = { article: p.article, name: 'Buffer stop', category: 'buffer', paths: [{ segments: [line(p.length)] }], deadEnd: true };
        break;
      case 'paths':
        def = {
          article: p.article, name: p.article, category: p.category, deadEnd: p.deadEnd,
          paths: p.paths.map((q) => ({
            start: q.start,
            segments: q.segments.map((s) => ('line' in s ? line(s.line) : arc(R(s.arc, at), A(s.angle, at), s.turn ?? 'left'))),
          })),
        };
        break;
      default:
        throw new Error(`${at}: unknown type "${(p as { type?: string }).type}"`);
    }
    if (p.name) def.name = p.name;
    if (p.note) def.note = p.note;
    if (out.has(p.article)) throw new Error(`${at}: article listed twice`);
    out.set(p.article, def);
  }
  return [...out.values()];
}
const r = (half: number, a: number) => half / tan(a / 2);

/** Builds a track system from its data. Throws with a readable message if the data is invalid. */
export function loadSystem(data: SystemData): TrackSystem {
  const problems = shapeProblems(data);
  if (problems.length) throw new Error(`track system ${data?.id ?? '?'}: ${problems[0]}`);
  return {
    id: data.id, name: data.name, maker: data.maker, scale: data.scale,
    gauge: data.gauge, roadbed: { width: data.roadbed.width, verified: !!data.roadbed.verified },
    radii: { ...data.radii }, angles: { ...(data.angles ?? {}) },
    pieces: Object.fromEntries(definitions(data).map((d) => [d.article, buildPiece(d)])),
    roles: data.roles ? { ...data.roles } : undefined,
    mirrors: Object.fromEntries(data.pieces.flatMap((p) => (p.mirrorOf !== undefined ? [[p.article, p.mirrorOf], [p.mirrorOf, p.article]] : []))),
  };
}

const positive = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;

/** Structural problems: missing fields, impossible numbers. */
function shapeProblems(d: SystemData): string[] {
  const out: string[] = [];
  if (!d || typeof d !== 'object') return ['not an object'];
  if (typeof d.id !== 'string' || !/^[a-z0-9-]+$/.test(d.id)) out.push('id must be lower-case letters, digits and dashes');
  if (typeof d.name !== 'string' || !d.name) out.push('name is missing');
  if (!positive(d.gauge)) out.push('gauge must be a positive number (mm)');
  if (!positive(d.roadbed?.width)) out.push('roadbed.width must be a positive number (mm)');
  if (!d.radii || Object.values(d.radii).some((v) => !positive(v))) out.push('radii must all be positive numbers (mm)');
  if (!Array.isArray(d.pieces) || !d.pieces.length) out.push('pieces is missing or empty');
  else for (const p of d.pieces) {
    if (typeof p?.article !== 'string' || !p.article) { out.push('a piece without an article number'); continue; }
    for (const k of ['length'] as const) if (k in p && !positive((p as Record<string, unknown>)[k])) out.push(`piece ${p.article}: ${k} must be positive`);
  }
  return out;
}

/** Runs everything: shape, references, piece geometry and the system's own checks. Empty when all is well. */
export function checkSystem(data: SystemData): string[] {
  const out = shapeProblems(data);
  if (out.length) return out;
  let sys: TrackSystem;
  try { sys = loadSystem(data); } catch (e) { return [(e as Error).message.replace(/^track system [^:]*: /, '')]; }
  const expectEnds: Record<Category, (n: number) => boolean> = {
    straight: (n) => n === 2, curve: (n) => n === 2, buffer: (n) => n === 1, crossing: (n) => n === 4, turnout: (n) => n >= 3,
  };
  for (const p of Object.values(sys.pieces)) {
    if (!expectEnds[p.category](p.connectors.length)) out.push(`piece ${p.article}: a ${p.category} with ${p.connectors.length} connectors`);
    if (!p.routes.length) out.push(`piece ${p.article}: no routes`);
  }
  if (data.roles) {
    const want: Record<keyof Roles, Category> = { straight: 'straight', curve: 'curve', turnoutLeft: 'turnout', turnoutRight: 'turnout', counterCurve: 'curve', buffer: 'buffer' };
    for (const [role, article] of Object.entries(data.roles) as [keyof Roles, string][]) {
      const p = sys.pieces[article];
      if (!want[role]) out.push(`roles.${role}: unknown role`);
      else if (!p) out.push(`roles.${role}: unknown piece ${article}`);
      else if (p.category !== want[role]) out.push(`roles.${role}: ${article} is a ${p.category}, not a ${want[role]}`);
    }
  }
  for (const c of data.checks ?? []) {
    try {
      const go = (steps: Step[], times = 1) => {
        let pose: Pose = { x: 0, y: 0, heading: 0 };
        for (let i = 0; i < times; i++) for (const [a, from = 'a', to = 'b'] of steps) {
          const piece = sys.pieces[a];
          if (!piece) throw new Error(`unknown piece ${a}`);
          if (!piece.connectors.some((k) => k.id === from) || !piece.connectors.some((k) => k.id === to)) throw new Error(`piece ${a} has no ${from}→${to}`);
          pose = traverse(pose, piece, from, to);
        }
        return pose;
      };
      const tol = c.tolerance ?? 0.5, end = go(c.route, c.times);
      const off = (got: number, want: number, what: string) => { if (Math.abs(got - want) > tol) out.push(`check "${c.name}": ${what} is ${got.toFixed(2)}, expected ${want}`); };
      const heading = (h: number) => ((h + 540) % 360) - 180;
      if (c.closes) { off(end.x, 0, 'x'); off(end.y, 0, 'y'); if (Math.abs(heading(end.heading)) > tol / 50) out.push(`check "${c.name}": heading is ${heading(end.heading).toFixed(2)}°, expected 0°`); }
      if (c.end?.x !== undefined) off(end.x, c.end.x, 'x');
      if (c.end?.y !== undefined) off(end.y, c.end.y, 'y');
      if (c.end?.heading !== undefined && Math.abs(heading(end.heading - c.end.heading)) > tol) out.push(`check "${c.name}": heading is ${end.heading.toFixed(2)}°, expected ${c.end.heading}°`);
      if (c.same) { const other = go(c.same); off(end.x, other.x, 'x'); off(end.y, other.y, 'y'); }
    } catch (e) { out.push(`check "${c.name}": ${(e as Error).message}`); }
  }
  return out;
}
