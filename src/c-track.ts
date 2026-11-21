// Catalogue of Märklin C track (H0). Lengths, radii and angles follow Märklin's
// article descriptions; anything derived from them is explained in `note`.
import { buildPiece, mirror, type Piece, type PieceDef, type Segment } from './geometry.ts';

export const RADIUS = { R1: 360, R2: 437.5, R3: 515, R4: 579.3, R5: 643.6 } as const;
export const SLIM_RADIUS = 1114.6;
export const TURNOUT_ANGLE = 24.3;
export const SLIM_ANGLE = 12.1;

/** For drawing. The gauge is the H0 standard; the roadbed width still needs measuring. */
export const RENDER = { gauge: 16.5, beddingWidth: 40, beddingWidthVerified: false };

const sin = (deg: number) => Math.sin((deg * Math.PI) / 180);
const cos = (deg: number) => Math.cos((deg * Math.PI) / 180);
const tan = (deg: number) => Math.tan((deg * Math.PI) / 180);
const line = (length: number): Segment => ({ kind: 'line', length });
const arc = (radius: number, angle: number, turn: 'left' | 'right' = 'left'): Segment => ({
  kind: 'arc', radius, angle, turn,
});

const straight = (article: string, length: number): PieceDef => ({
  article, name: `Straight ${length} mm`, category: 'straight', paths: [{ segments: [line(length)] }],
});
const curve = (article: string, r: keyof typeof RADIUS, angle: number, name?: string): PieceDef => ({
  article, name: name ?? `Curve ${r} ${angle}°`, category: 'curve',
  paths: [{ segments: [arc(RADIUS[r], angle)] }],
});

// Turnout: straight branch plus diverging branch. The short straight lead-in follows from
// length - R*sin(angle), so both branches end level with each other.
const turnout = (article: string, name: string, length: number, radius: number, angle: number): PieceDef => ({
  article, name, category: 'turnout',
  paths: [
    { segments: [line(length)] },
    { segments: [line(length - radius * sin(angle)), arc(radius, angle)] },
  ],
  note: 'Lead-in of the diverging branch derived from length, radius and angle.',
});

const crossing = (article: string, name: string, length: number, angle: number, slips = false): PieceDef => {
  const half = length / 2;
  const start2 = { x: half - half * cos(angle), y: -half * sin(angle), heading: angle };
  const paths = [{ segments: [line(length)] }, { start: start2, segments: [line(length)] }];
  if (slips) {
    // Radius chosen so the arc runs exactly from end to end (≈ R2).
    const r = half / tan(angle / 2);
    paths.push({ segments: [arc(r, angle)] }, { start: start2, segments: [arc(r, angle, 'right')] });
  }
  return {
    article, name, category: slips ? 'turnout' : 'crossing', paths,
    note: slips ? 'Curve radius derived (437.3 mm) so the arcs meet the ends.' : undefined,
  };
};

const left611 = turnout('24611', 'Left turnout R2 24.3°', 188.3, RADIUS.R2, TURNOUT_ANGLE);
const left711 = turnout('24711', 'Slim left turnout 12.1°', 236.1, SLIM_RADIUS, SLIM_ANGLE);
const left671: PieceDef = {
  article: '24671', name: 'Left curved turnout R1', category: 'turnout',
  paths: [
    { segments: [arc(RADIUS.R1, 30)] },
    { segments: [line(77.5), arc(RADIUS.R1, 30)] },
  ],
  note: 'Outer arc modelled as an R1 arc shifted by 77.5 mm.',
};
const threeWay: PieceDef = {
  article: '24630', name: 'Three-way turnout R2 24.3°', category: 'turnout',
  paths: [
    ...left611.paths,
    mirror(left611, '', '').paths[1],
  ],
  note: left611.note,
};

const defs: PieceDef[] = [
  straight('24064', 64.3), straight('24071', 70.8), straight('24077', 77.5),
  straight('24094', 94.2), straight('24172', 171.7), straight('24188', 188.3),
  straight('24229', 229.3), straight('24236', 236.1), straight('24360', 360),
  curve('24130', 'R1', 30), curve('24115', 'R1', 15), curve('24107', 'R1', 7.5),
  curve('24230', 'R2', 30), curve('24215', 'R2', 15), curve('24207', 'R2', 7.5),
  curve('24224', 'R2', TURNOUT_ANGLE, 'Turnout counter-curve R2 24.3°'),
  curve('24206', 'R2', 5.7, 'Filler curve R2 5.7°'),
  curve('24330', 'R3', 30), curve('24315', 'R3', 15),
  curve('24430', 'R4', 30), curve('24530', 'R5', 30),
  { article: '24912', name: 'Slim turnout counter-curve 12.1°', category: 'curve',
    paths: [{ segments: [arc(SLIM_RADIUS, SLIM_ANGLE)] }] },
  left611, mirror(left611, '24612', 'Right turnout R2 24.3°'),
  left671, mirror(left671, '24672', 'Right curved turnout R1'),
  left711, mirror(left711, '24712', 'Slim right turnout 12.1°'),
  threeWay,
  crossing('24624', 'Double slip switch 24.3°', 188.3, TURNOUT_ANGLE, true),
  crossing('24640', 'Crossing 24.3°', 188.3, TURNOUT_ANGLE),
  crossing('24649', 'Crossing 48.6°', 103.3, 48.6),
  { article: '24977', name: 'Buffer stop 77.5 mm', category: 'buffer',
    paths: [{ segments: [line(77.5)] }], deadEnd: true },
];

export const C_TRACK: Record<string, Piece> = Object.fromEntries(
  defs.map((d) => [d.article, buildPiece(d)]),
);

/** The track Daniel and his fellow builders own (as given on 16 November 2026). */
export const OWNED_STOCK: Record<string, number> = {
  '24188': 60, '24172': 20, '24077': 10,
  '24130': 18, '24330': 6, '24224': 20, '24206': 6,
  '24611': 4, '24612': 4, '24671': 1, '24672': 1, '24640': 1, '24977': 4,
};
/** Accessories that are not track pieces. */
export const OWNED_EXTRAS = ['2× 7072 control panel (for turnouts)'];
