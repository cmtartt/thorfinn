// The geometry of the bindrune maker: splitting runes into strokes, placing, turning and resizing them, snapping, and drawing.
// Lengths are in the drawing's own units, where a rune is 60 tall. Angles are in degrees, clockwise on screen.
import { LINE, runes } from './runes.ts';

export type Point = readonly [x: number, y: number];
export type Stroke = readonly [Point, Point];

/** A rune, or some of its strokes, placed on the canvas. */
export interface Piece {
  id: number;
  rune: string;
  parts: number[]; // which of the rune's strokes
  from: number; // the same for every piece pulled off one rune, so it can be put back together
  x: number; y: number; // where the middle of the whole rune is
  angle: number;
  rest: number; // the angle the person chose, which it returns to when pulled away from a slant it turned to match
  flip: boolean;
  scale: number; // 1 is the size it was drawn at. Its lines get thicker and thinner with it
}

const HALF = LINE / 2;
const add = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1]];
const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
const times = (a: Point, k: number): Point => [a[0] * k, a[1] * k];
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1];
const cross = (a: Point, b: Point) => a[0] * b[1] - a[1] * b[0];
const size = (a: Point) => Math.hypot(a[0], a[1]);
const unit = (a: Point) => times(a, 1 / size(a));
const normal = ([a, b]: Stroke): Point => { const [x, y] = unit(sub(b, a)); return [-y, x]; };
const same = (a: Point, b: Point, within = 0.05) => size(sub(a, b)) < within;
const spin = (p: Point, degrees: number): Point => {
  const r = degrees * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
};
export const tidy = (degrees: number) => { const a = ((degrees + 180) % 360 + 360) % 360 - 180; return Math.abs(a) < 1e-9 ? 0 : a; };
/** How far to turn one stroke so it lies along another, whichever way round they were drawn: -90 to 90. */
const between = (m: Stroke, f: Stroke) => {
  const [a, b] = [sub(m[1], m[0]), sub(f[1], f[0])];
  const d = Math.atan2(cross(a, b), dot(a, b)) * 180 / Math.PI;
  return d > 90 ? d - 180 : d <= -90 ? d + 180 : d;
};
/** The point on a stroke nearest to p, and how far along it that is, from 0 to 1. */
const nearest = (p: Point, [a, b]: Stroke): { at: Point; along: number } => {
  const d = sub(b, a);
  const along = Math.max(0, Math.min(1, dot(sub(p, a), d) / dot(d, d)));
  return { at: add(a, times(d, along)), along };
};
/** Where two strokes come closest: the point on the first, and the distance. */
const gap = (m: Stroke, f: Stroke): { at: Point; far: number } => {
  const [dm, df, start] = [sub(m[1], m[0]), sub(f[1], f[0]), sub(f[0], m[0])];
  const turn = cross(dm, df);
  if (Math.abs(turn) > 1e-9) {
    const [i, j] = [cross(start, df) / turn, cross(start, dm) / turn];
    if (i >= 0 && i <= 1 && j >= 0 && j <= 1) return { at: add(m[0], times(dm, i)), far: 0 };
  }
  return [...m.map((p) => ({ at: p, far: size(sub(p, nearest(p, f).at)) })), ...f.map((p) => { const { at } = nearest(p, m); return { at, far: size(sub(p, at)) }; })]
    .reduce((best, x) => (x.far < best.far ? x : best));
};

// Splitting the runes. ----------------------------------------------------------

interface Corner { at: Point; ends: Stroke; of: [number, number]; sharp: boolean }
interface Shape {
  strokes: Stroke[];
  /** The tiny flat bits that square off a corner. They aren't strokes: each shows while two of the strokes it joins are together. */
  caps: { line: Stroke; joins: number[] }[];
  corners: Corner[]; // `of` counts strokes from 0, and caps from -1 down
  middle: Point;
}
const CAP = LINE + 1; // anything shorter is a cap

function split(sharp: string[], flat: string[]): Shape {
  const strokes: Stroke[] = [], caps: Shape['caps'] = [], corners: Corner[] = [];
  for (const [path, pointed] of [...sharp.map((p) => [p, true] as const), ...flat.map((p) => [p, false] as const)]) {
    const points = path.split(' ').map((p) => p.split(',').map(Number) as unknown as Point);
    const ids = points.slice(1).map((b, i) => {
      const a = points[i]!;
      if (size(sub(b, a)) < CAP) return -caps.push({ line: [a, b], joins: [] });
      // The drawing goes over some lines twice; one is enough.
      const known = strokes.findIndex(([p, q]) => (same(p, a) && same(q, b)) || (same(p, b) && same(q, a)));
      return known >= 0 ? known : strokes.push([a, b]) - 1;
    });
    ids.slice(1).forEach((id, i) => {
      const before = ids[i]!;
      corners.push({ at: points[i + 1]!, ends: [points[i]!, points[i + 2]!], of: [before, id], sharp: pointed });
      if (before < 0) caps[-before - 1]!.joins.push(id);
      if (id < 0) caps[-id - 1]!.joins.push(before);
    });
  }
  for (const cap of caps) {
    const mid = times(add(...cap.line), 0.5);
    strokes.forEach((s, i) => { if (!cap.joins.includes(i) && size(sub(mid, nearest(mid, s).at)) < 0.5) cap.joins.push(i); });
  }
  const box = around(strokes.flat());
  return { strokes, caps, corners, middle: [box.x + box.w / 2, box.y + box.h / 2] };
}

export interface Box { x: number; y: number; w: number; h: number }
const around = (points: Point[]): Box => {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};
export const shapes: Record<string, Shape> = Object.fromEntries(runes.map((r) => [r.id, split(r.sharp, r.flat)]));

// Placing and turning. ----------------------------------------------------------

/** The numbers of a rune's strokes, or null if there is no such rune. */
export const allParts = (rune: string) => (Object.hasOwn(shapes, rune) ? shapes[rune]!.strokes.map((_, i) => i) : null);
export const whole = (rune: string, id: number, x = 0, y = 0): Piece => ({ id, rune, parts: allParts(rune)!, from: id, x, y, angle: 0, rest: 0, flip: false, scale: 1 });
const placed = (piece: Piece, p: Point): Point => {
  const [x, y] = sub(p, shapes[piece.rune]!.middle);
  return add(spin(times([piece.flip ? -x : x, y], piece.scale), piece.angle), [piece.x, piece.y]);
};
const placedLine = (piece: Piece, [a, b]: Stroke): Stroke => [placed(piece, a), placed(piece, b)];
export const strokesOf = (piece: Piece): Stroke[] => piece.parts.map((i) => placedLine(piece, shapes[piece.rune]!.strokes[i]!));
const upright = (piece: Piece) => around(piece.parts.flatMap((i) => shapes[piece.rune]!.strokes[i]!));
/** The middle of a piece as drawn upright, so it stays put however often the piece is turned. */
export const middleOf = (piece: Piece): Point => { const b = upright(piece); return placed(piece, [b.x + b.w / 2, b.y + b.h / 2]); };
/** The corners of the frame around a piece's centre lines, which turns with it. Each is opposite the one two further on. `out` makes the frame larger. */
export const cornersOf = (piece: Piece, out = 0): Point[] => {
  const { w, h } = upright(piece), [x, y] = [w / 2 * piece.scale + out, h / 2 * piece.scale + out];
  return ([[-x, -y], [x, -y], [x, y], [-x, y]] as Point[]).map((p) => add(middleOf(piece), spin(p, piece.angle)));
};
export const moved = (piece: Piece, by: Point): Piece => ({ ...piece, x: piece.x + by[0], y: piece.y + by[1] });
/** Turns a piece around a point, which stays where it is. */
export function turned(piece: Piece, by: number, pivot: Point = middleOf(piece)): Piece {
  const [x, y] = add(pivot, spin(sub([piece.x, piece.y], pivot), by));
  return { ...piece, x, y, angle: tidy(piece.angle + by) };
}
export const SMALLEST = 0.25, LARGEST = 4;
const allowed = (scale: number) => Math.max(SMALLEST, Math.min(LARGEST, scale));
/** Makes a piece another size, around a point that stays where it is. */
export function sized(piece: Piece, scale: number, pivot: Point = middleOf(piece)): Piece {
  const to = allowed(scale);
  const [x, y] = add(pivot, times(sub([piece.x, piece.y], pivot), to / piece.scale));
  return { ...piece, x, y, scale: to };
}
export const mirrored = (piece: Piece): Piece =>
  ({ ...piece, flip: !piece.flip, x: 2 * middleOf(piece)[0] - piece.x, angle: tidy(-piece.angle), rest: tidy(-piece.rest) });

/** Takes one stroke off its rune, as a piece of its own that lies exactly where it was. */
export const pullOff = (pieces: Piece[], id: number, part: number, newId: number): Piece[] => pieces.flatMap((p) =>
  p.id === id && p.parts.length > 1 && p.parts.includes(part) ? [{ ...p, parts: p.parts.filter((x) => x !== part) }, { ...p, id: newId, parts: [part] }] : [p]);
export const isWhole = (piece: Piece) => piece.parts.length === shapes[piece.rune]!.strokes.length;
/** Gathers a rune's strokes again around one of its pieces, bringing back any that were deleted. */
export const putBack = (pieces: Piece[], id: number): Piece[] => {
  const kept = pieces.find((p) => p.id === id);
  return kept ? pieces.filter((p) => p.id === id || p.from !== kept.from).map((p) => (p.id === id ? { ...p, parts: allParts(p.rune)! } : p)) : pieces;
};

/** What is under a finger: the nearest stroke within reach. When strokes share a spot, `prefer` wins, then the newest. */
export function hit(pieces: Piece[], at: Point, reach: number, prefer?: number): { id: number; part: number } | null {
  let best: { id: number; part: number } | null = null, least = Infinity;
  for (const piece of [...pieces].sort((a, b) => Number(b.id === prefer) - Number(a.id === prefer) || pieces.indexOf(b) - pieces.indexOf(a))) {
    strokesOf(piece).forEach((s, i) => {
      const far = size(sub(at, nearest(at, s).at));
      if (far < Math.max(reach, HALF * piece.scale) && far < least - 0.01) { least = far; best = { id: piece.id, part: piece.parts[i]! }; }
    });
  }
  return best;
}

// Snapping. ---------------------------------------------------------------------

export const TURN = 12; // slants this close in angle are brought into line
export const STOP = 3; // how close a turn must be to a stop to land on it

/** One way two strokes can meet: moving by `to` exactly, or by anything that ends up `by` along `n`. */
type Meeting = { worth: number; marks: Point[] } & ({ to: Point } | { n: Point; by: number; along: boolean });
const NEAR = 0.02;
const meets = (m: Meeting, t: Point) => ('to' in m ? same(m.to, t, NEAR) : Math.abs(dot(m.n, t) - m.by) < NEAR);

function meetings(moving: Stroke[], fixed: Stroke[], reach: number): Meeting[] {
  const found: Meeting[] = [];
  for (const m of moving) for (const f of fixed) {
    if (gap(m, f).far > reach) continue;
    for (const a of m) for (const b of f) if (size(sub(b, a)) <= reach) found.push({ worth: 2, to: sub(b, a), marks: [b] });
    const n = normal(f);
    if (Math.abs(between(m, f)) < 0.01) {
      // Stroke along stroke, if they'd share some length.
      const u = unit(sub(f[1], f[0]));
      const [m0, m1] = m.map((p) => dot(sub(p, f[0]), u)).sort((a, b) => a - b) as [number, number];
      const [from, to] = [Math.max(0, m0), Math.min(size(sub(f[1], f[0])), m1)];
      if (to - from > LINE) found.push({ worth: 4, n, by: dot(n, sub(f[0], m[0])), along: true, marks: [add(f[0], times(u, from)), add(f[0], times(u, to))] });
      continue;
    }
    // The end of one on the length of the other.
    for (const a of m) { const { at, along } = nearest(a, f); if (along > 0 && along < 1 && size(sub(at, a)) <= reach) found.push({ worth: 1, n, by: dot(n, sub(f[0], a)), along: false, marks: [at] }); }
    const own = normal(m);
    for (const b of f) { const { at, along } = nearest(b, m); if (along > 0 && along < 1 && size(sub(at, b)) <= reach) found.push({ worth: 1, n: own, by: dot(own, sub(b, m[0])), along: false, marks: [b] }); }
  }
  return found;
}

/** Moves a piece the last little way so it meets what is near: end to end, end to stroke, or stroke along stroke, turning it if a slant nearly matches. */
export function snap(piece: Piece, fixed: Stroke[], reach: number): { piece: Piece; marks: Point[] } {
  const ways: { by: number; pivot: Point }[] = [{ by: 0, pivot: [0, 0] }];
  for (const m of strokesOf(piece)) for (const f of fixed) {
    const near = gap(m, f), by = between(m, f);
    if (near.far <= reach && Math.abs(by) >= 0.01 && Math.abs(by) <= TURN) ways.push({ by, pivot: near.at });
  }
  let best = { cost: Infinity, piece, marks: [] as Point[] };
  for (const { by, pivot } of ways) {
    const tried = by ? turned(piece, by, pivot) : piece;
    const found = meetings(strokesOf(tried), fixed, reach);
    const lines = found.filter((m) => 'n' in m);
    const shifts: Point[] = found.map((m) => ('to' in m ? m.to : times(m.n, m.by)));
    // Two at once, such as sliding along a stave until a slant lands on another.
    lines.forEach((a, i) => lines.slice(i + 1).forEach((b) => {
      const turn = cross(a.n, b.n);
      if (Math.abs(turn) > 0.05) shifts.push([(a.by * b.n[1] - b.by * a.n[1]) / turn, (b.by * a.n[0] - a.by * b.n[0]) / turn]);
    }));
    for (const t of shifts) {
      if (size(t) > reach * 1.4) continue;
      const met = found.filter((m) => meets(m, t));
      if (by && !met.some((m) => 'n' in m && m.along)) continue; // never turn for nothing
      const cost = size(t) / reach * 0.7 + Math.abs(by) / TURN * 0.8 - Math.min(12, met.reduce((sum, m) => sum + m.worth, 0)) * 0.25;
      if (cost < best.cost - 1e-6) best = { cost, piece: moved(tried, t), marks: met.flatMap((m) => m.marks) };
    }
  }
  return { piece: best.piece, marks: best.marks.filter((p, i, all) => all.findIndex((q) => same(p, q, 0.5)) === i) };
}

/** Turns a piece to an angle, stopping lightly every 15 degrees and wherever it lines up with a stroke nearby. */
export function turnTo(piece: Piece, angle: number, fixed: Stroke[], reach: number): Piece {
  const free = turned(piece, angle - piece.angle);
  const stops = [Math.round(angle / 15) * 15 - angle];
  for (const m of strokesOf(free)) for (const f of fixed) if (gap(m, f).far <= reach) stops.push(between(m, f));
  const by = stops.reduce((a, b) => (Math.abs(b) < Math.abs(a) - 1e-6 ? b : a));
  const landed = Math.abs(by) <= STOP ? turned(free, by) : free;
  return { ...landed, rest: landed.angle };
}

/** Makes a piece another size, stopping lightly at its original size and where a stroke gets as long as one that runs the same way nearby. */
export function sizeTo(piece: Piece, scale: number, pivot: Point, fixed: Stroke[], reach: number): { piece: Piece; marks: Point[] } {
  const free = sized(piece, scale, pivot);
  const own = strokesOf(free);
  const stops: { scale: number; marks: Point[] }[] = [{ scale: 1, marks: [] }];
  for (const m of own) for (const f of fixed) {
    if (Math.abs(between(m, f)) < 0.5 && gap(m, f).far <= reach * 4) stops.push({ scale: free.scale * size(sub(f[1], f[0])) / size(sub(m[1], m[0])), marks: [...f] });
  }
  const far = Math.max(...own.flat().map((p) => size(sub(p, pivot))));
  const off = (s: { scale: number }) => Math.abs(s.scale / free.scale - 1) * far; // how far the farthest end would jump
  const best = stops.filter((s) => allowed(s.scale) === s.scale).reduce((a, b) => (off(b) < off(a) - 1e-6 ? b : a));
  return off(best) <= reach / 2 ? { piece: sized(free, best.scale, pivot), marks: best.marks } : { piece: free, marks: [] };
}

// Drawing. ----------------------------------------------------------------------

/** Joins strokes that lie on top of each other into one. */
export function merged(strokes: Stroke[]): Stroke[] {
  const out: Stroke[] = [];
  for (let s of strokes) {
    for (let i = 0; i < out.length; i++) {
      const o = out[i]!, u = unit(sub(o[1], o[0])), n = normal(o);
      if (Math.abs(between(s, o)) > 0.05 || s.some((p) => Math.abs(dot(n, sub(p, o[0]))) > 0.05)) continue;
      const [from, to] = s.map((p) => dot(sub(p, o[0]), u)).sort((a, b) => a - b) as [number, number];
      const length = size(sub(o[1], o[0]));
      if (from > length + 0.05 || to < -0.05) continue;
      s = [add(o[0], times(u, Math.min(0, from))), add(o[0], times(u, Math.max(length, to)))];
      out.splice(i, 1);
      i = -1; // the longer stroke may now reach others
    }
    out.push(s);
  }
  return out;
}

const MITER = 4; // how far a sharp point may reach, in line widths, before it is cut off
/** Fills the notch where two strokes meet at `at`, coming from `a` and `b`. `halves` are half of each one's thickness, the same for both if it's sharp. */
function corner(at: Point, [a, b]: Stroke, sharp: boolean, halves: Point): Point[] | null {
  const [u, v] = [unit(sub(at, a)), unit(sub(b, at))];
  const turn = cross(u, v);
  if (Math.abs(turn) < 1e-3) return null;
  const side = turn > 0 ? -1 : 1; // the outside of the bend
  const [p, q]: Stroke = [add(at, times([-u[1], u[0]], side * halves[0])), add(at, times([-v[1], v[0]], side * halves[1]))];
  const reach = Math.sqrt((1 + dot(u, v)) / 2); // half the bend's cosine
  if (!sharp || 1 / reach > MITER) return [at, p, q];
  const out = add(sub(p, at), sub(q, at));
  return [at, p, add(at, times(unit(out), halves[0] / reach)), q];
}

/** The filled shapes that make up a drawing, all going round the same way so that overlaps stay filled. */
function outlines(pieces: Piece[]): Point[][] {
  const lines = new Map<number, Stroke[]>(), fills: Point[][] = [];
  const ends: { at: Point; far: Point; piece: number; half: number }[] = [];
  for (const piece of pieces) {
    const shape = shapes[piece.rune]!;
    const own = strokesOf(piece), half = HALF * piece.scale;
    const shown = (i: number) => (i >= 0 ? piece.parts.includes(i) : shape.caps[-i - 1]!.joins.filter((j) => piece.parts.includes(j)).length >= 2);
    const key = Math.round(half * 1000) / 1000; // only lines of one thickness can become one
    lines.set(key, [...lines.get(key) ?? [], ...own, ...shape.caps.filter((_, i) => shown(-i - 1)).map((cap) => placedLine(piece, cap.line))]);
    for (const c of shape.corners) if (c.of.every(shown)) { const fill = corner(placed(piece, c.at), placedLine(piece, c.ends), c.sharp, [half, half]); if (fill) fills.push(fill); }
    for (const [a, b] of own) ends.push({ at: a, far: b, piece: piece.id, half }, { at: b, far: a, piece: piece.id, half });
  }
  // Where the ends of different pieces meet.
  ends.forEach((a, i) => ends.slice(i + 1).forEach((b) => {
    const fill = a.piece !== b.piece && same(a.at, b.at) ? corner(a.at, [a.far, b.far], false, [a.half, b.half]) : null;
    if (fill) fills.push(fill);
  }));
  const bars = [...lines].flatMap(([half, own]) => merged(own).map((s): Point[] => { const n = times(normal(s), half); return [add(s[0], n), add(s[1], n), sub(s[1], n), sub(s[0], n)]; }));
  return [...bars, ...fills].map((shape) => (shape.reduce((sum, p, i) => sum + cross(p, shape[(i + 1) % shape.length]!), 0) < 0 ? [...shape].reverse() : shape));
}
const short = (n: number) => String(Math.round(n * 100) / 100 || 0);
/** The drawing as one SVG path, to be filled. */
export const pathOf = (pieces: Piece[]) =>
  [...new Set(outlines(pieces).map((shape) => `M${shape.map((p) => p.map(short).join(' ')).join('L')}Z`))].join('');
export const boundsOf = (pieces: Piece[]): Box | null => (pieces.length ? around(outlines(pieces).flat()) : null);

export const CANVAS = 200;
const EDGE = 3;
/** The square of the drawing to show: always the same one, until something is put outside it. */
export function viewOf(pieces: Piece[]): Box {
  const b = boundsOf(pieces);
  if (!b) return { x: 0, y: 0, w: CANVAS, h: CANVAS };
  const [left, top] = [Math.min(0, b.x - EDGE), Math.min(0, b.y - EDGE)];
  const [right, bottom] = [Math.max(CANVAS, b.x + b.w + EDGE), Math.max(CANVAS, b.y + b.h + EDGE)];
  const side = Math.max(right - left, bottom - top);
  return { x: (left + right - side) / 2, y: (top + bottom - side) / 2, w: side, h: side };
}

/** Adds a rune in the middle, or in the nearest free space beside what's there. */
export function addRune(pieces: Piece[], rune: string, id: number): Piece[] {
  const taken = pieces.map((p) => around(strokesOf(p).flat()));
  const mid = CANVAS / 2;
  const free = (p: Piece) => { const a = around(strokesOf(p).flat()); return taken.every((b) => a.x > b.x + b.w + 8 || b.x > a.x + a.w + 8 || a.y > b.y + b.h + 3 || b.y > a.y + a.h + 3); };
  const spots = [mid, mid + 64, mid - 64].flatMap((y) => [0, 1, -1, 2, -2, 3, -3].map((i) => whole(rune, id, mid + i * 25, y)));
  return [...pieces, spots.find(free) ?? spots[0]!];
}

/** The finished file: black on nothing, trimmed to the drawing with a thin margin. */
export function fileOf(pieces: Piece[]): { d: string; box: Box } | null {
  const b = boundsOf(pieces);
  return b && { d: pathOf(pieces), box: { x: b.x - LINE, y: b.y - LINE, w: b.w + LINE * 2, h: b.h + LINE * 2 } };
}
