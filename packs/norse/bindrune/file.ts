// The .rune file: a bindrune as it is in the editor, to go on with later. Plain JSON, read and written in the browser.
import { allParts, LARGEST, SMALLEST, tidy, type Piece } from './shapes.ts';

// Raise this when a file would no longer mean the same, such as after changing the order of strokes in runes.ts,
// and keep reading the older ones.
const VERSION = 1;
export const ENDING = 'rune';
const MOST = 1000; // pieces
const FARTHEST = 10_000; // from the start of the canvas

export function write(pieces: Piece[]): string {
  const groups = [...new Set(pieces.map((p) => p.from))];
  return `${JSON.stringify({
    format: 'bindrune', version: VERSION,
    // Pieces with the same group came off one rune.
    pieces: pieces.map((p) => ({ rune: p.rune, group: groups.indexOf(p.from) + 1, strokes: p.parts, x: p.x, y: p.y, angle: p.angle, rest: p.rest, size: p.scale, mirrored: p.flip })),
  }, null, 2)}\n`;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const within = (v: unknown, from: number, to: number): v is number => typeof v === 'number' && v >= from && v <= to;

/** The pieces in a file, with ids of their own. 'newer' is a file from a later version of the editor, 'bad' is anything else that can't be opened. */
export function read(text: string, newId: () => number): Piece[] | 'bad' | 'newer' {
  let file: unknown;
  try { file = JSON.parse(text); } catch { return 'bad'; }
  if (!isObject(file) || file.format !== 'bindrune' || !Number.isInteger(file.version) || (file.version as number) < 1) return 'bad';
  if ((file.version as number) > VERSION) return 'newer';
  if (!Array.isArray(file.pieces) || !file.pieces.length || file.pieces.length > MOST) return 'bad';
  const groups = new Map<number, number>();
  const pieces: Piece[] = [];
  for (const p of file.pieces as unknown[]) {
    if (!isObject(p) || typeof p.rune !== 'string') return 'bad';
    const { rune, group, strokes, x, y, angle, rest, size, mirrored } = p;
    const known = allParts(rune as string);
    if (!known || !Array.isArray(strokes) || !strokes.length || new Set(strokes).size !== strokes.length || !strokes.every((s) => known.includes(s))) return 'bad';
    if (!Number.isInteger(group) || !within(x, -FARTHEST, FARTHEST) || !within(y, -FARTHEST, FARTHEST) || !within(angle, -360, 360) || !within(rest, -360, 360)
      || !within(size, SMALLEST, LARGEST) || typeof mirrored !== 'boolean') return 'bad';
    const id = newId();
    if (!groups.has(group as number)) groups.set(group as number, id);
    pieces.push({ id, rune: rune as string, parts: strokes, from: groups.get(group as number)!, x, y, angle: tidy(angle), rest: tidy(rest), flip: mirrored, scale: size });
  }
  return pieces;
}

/** What was typed, as a file name without its ending that every system accepts. */
export const fileName = (typed: string) =>
  typed.replace(/\.(rune|svg|png)\s*$/i, '').replace(/[\\/:*?"<>|\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').replace(/^[ .]+/, '').replace(/^(.{80}).*$/u, '$1').replace(/[ .]+$/, '') || 'bindrune';
