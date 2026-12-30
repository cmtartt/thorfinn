// The geometry behind the Norse site's bindrune maker. No database.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileName, read, write } from '../../packs/norse/bindrune/file.ts';
import { runes } from '../../packs/norse/bindrune/runes.ts';
import {
  addRune, boundsOf, cornersOf, fileOf, hit, isWhole, merged, middleOf, mirrored, moved, pathOf, pullOff, putBack, shapes, sized, sizeTo, snap, strokesOf, turned, turnTo, viewOf, whole, type Piece, type Point,
} from '../../packs/norse/bindrune/shapes.ts';

const REACH = 7;
const near = (a: Point, b: Point, within = 0.01) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < within, `${a} is not ${b}`);
const staveOf = (p: Piece) => strokesOf({ ...p, parts: [shapes[p.rune]!.strokes.findIndex(([a, b]) => a[0] === b[0])] })[0]!;

test('every rune splits into its strokes, without doubles or the little bits that square off corners', () => {
  assert.equal(runes.length, 24);
  const count = Object.fromEntries(runes.map((r) => [r.id, shapes[r.id]!.strokes.length]));
  assert.deepEqual(count, {
    fehu: 3, uruz: 2, thurisaz: 3, ansuz: 3, raidho: 4, kenaz: 2, gebo: 2, wunjo: 3, hagalaz: 3, naudiz: 2, isa: 1, jera: 4, ihwa: 3, perthro: 5, elhaz: 3, sowilo: 4,
    tiwaz: 3, berkano: 5, ehwaz: 4, mannaz: 4, laguz: 2, ingwaz: 4, dagaz: 4, othala: 4,
  });
});

test('staves snap onto each other and become one stroke', () => {
  const a = whole('ansuz', 1, 100, 100), t = whole('tiwaz', 2, 0, 0);
  const [top] = [...staveOf(a)].sort((p, q) => p[1] - q[1]) as [Point, Point], [own] = [...staveOf(t)].sort((p, q) => p[1] - q[1]) as [Point, Point];
  const close = moved(t, [top[0] - own[0] + 3, top[1] - own[1] - 4]);
  const { piece, marks } = snap(close, strokesOf(a), REACH);
  for (const reach of [4.2, REACH, 9]) for (const [x, y] of [[3, 2], [-3, 2], [2, -3], [-2, -3]] as const) {
    near(staveOf(snap(moved(t, [top[0] - own[0] + x, top[1] - own[1] + y]), strokesOf(a), reach).piece).reduce((p, q) => (p[1] < q[1] ? p : q)), top);
  }
  assert.equal(piece.angle, 0);
  near([...staveOf(piece)].sort((p, q) => p[1] - q[1])[0]!, top);
  assert.ok(marks.length);
  assert.equal(merged([...strokesOf(a), ...strokesOf(piece)]).length, 5, 'six strokes, two of them now one');
});

test('a stave can sit higher on another stave, sliding freely along it', () => {
  const a = whole('isa', 1, 100, 100);
  const { piece } = snap(whole('isa', 2, 103, 70), strokesOf(a), REACH);
  near([piece.x, piece.y], [100, 70]);
  assert.equal(merged([...strokesOf(a), ...strokesOf(piece)]).length, 1);
});

test('an end snaps to an end, and to the length of a stroke', () => {
  const stave = strokesOf(whole('isa', 1, 100, 100)); // from 70 to 130
  const slant = { ...whole('kenaz', 2, 0, 0), parts: [0] };
  const [a] = strokesOf(slant)[0]!;
  const end = snap(moved(slant, [100 - a[0] + 2, 70 - a[1] - 2]), stave, REACH).piece;
  assert.ok(strokesOf(end)[0]!.some((p) => Math.hypot(p[0] - 100, p[1] - 70) < 0.01));
  const mid = snap(moved(slant, [100 - a[0] + 3, 100 - a[1]]), stave, REACH).piece;
  assert.ok(strokesOf(mid)[0]!.some((p) => Math.abs(p[0] - 100) < 0.01 && p[1] > 75 && p[1] < 125));
});

test('a slant turns to match one that is close in angle, and only then', () => {
  const long = strokesOf({ ...whole('dagaz', 1, 100, 100), parts: [2] }); // about 60 degrees
  const slope = (s: readonly [Point, Point]) => ((Math.atan2(s[1][1] - s[0][1], s[1][0] - s[0][0]) * 180 / Math.PI) + 180) % 180;
  const other = { ...whole('gebo', 2, 0, 0), parts: [1] };
  const p = moved(other, [100 - middleOf(other)[0] + 2, 100 - middleOf(other)[1]]);
  const { piece } = snap(p, long, REACH);
  assert.notEqual(piece.angle, 0);
  assert.equal(piece.rest, 0, 'it goes back to its own angle when pulled away');
  assert.ok(Math.abs(slope(strokesOf(piece)[0]!) - slope(long[0]!)) < 0.01);
  assert.equal(merged([...long, ...strokesOf(piece)]).length, 1);
  const upright = snap(whole('isa', 3, 103, 100), long, REACH).piece;
  assert.equal(upright.angle, 0, '30 degrees apart is not a match');
});

test('nothing moves when nothing is near', () => {
  const p = whole('fehu', 2, 20, 20);
  assert.deepEqual(snap(p, strokesOf(whole('isa', 1, 150, 150)), REACH), { piece: p, marks: [] });
  assert.deepEqual(snap(p, [], REACH), { piece: p, marks: [] });
});

test('turning stops lightly every 15 degrees, and beside a matching slant', () => {
  const p = whole('isa', 1, 100, 100);
  assert.equal(turnTo(p, 43.5, [], REACH).angle, 45);
  assert.equal(turnTo(p, 38, [], REACH).angle, 38);
  assert.equal(turnTo(p, 181, [], REACH).angle, -180);
  const slant = strokesOf({ ...whole('hagalaz', 2, 100, 100), parts: [2] });
  const matched = turnTo(p, -56, slant, REACH);
  assert.ok(Math.abs(matched.angle + 54.16) < 0.01);
  assert.equal(merged([...slant, ...strokesOf(matched)]).length, 1);
});

test('mirroring twice, or turning all the way round, changes nothing', () => {
  const p = turned(whole('raidho', 1, 80, 90), 33);
  const back = mirrored(mirrored(p));
  strokesOf(back).flat().forEach((q, i) => near(q, strokesOf(p).flat()[i]!));
  near(middleOf(mirrored(p)), middleOf(p));
  const round = turned(turned(p, 200), 160);
  strokesOf(round).flat().forEach((q, i) => near(q, strokesOf(p).flat()[i]!));
});

test('a stroke comes off where it lies, and the rune can be put back together, wherever its strokes went', () => {
  const start = [turned(whole('ansuz', 1, 60, 60), 30), whole('isa', 2, 150, 60)];
  const apart = pullOff(start, 1, 0, 3);
  assert.equal(apart.length, 3);
  assert.deepEqual(new Set(apart.filter((p) => p.from === 1).flatMap(strokesOf).map(String)), new Set(strokesOf(start[0]!).map(String)));
  assert.equal(pullOff(start, 2, 0, 9).length, 2, 'a single stroke has nothing to come off');
  const scattered = apart.map((p) => (p.id === 3 ? moved(p, [50, 9]) : p));
  assert.deepEqual(putBack(scattered, 1).find((p) => p.id === 1), { ...start[0]!, parts: [0, 1, 2] });
  const lost = putBack(scattered.filter((p) => p.id !== 1), 3);
  assert.equal(lost.length, 2);
  assert.ok(isWhole(lost.find((p) => p.id === 3)!), 'even with the rest deleted');
});

test('touching picks the nearest stroke, and keeps hold of what is already chosen where strokes share a spot', () => {
  const pieces = [whole('isa', 1, 100, 100), whole('isa', 2, 100, 100)];
  assert.equal(hit(pieces, [103, 100], 8)?.id, 2, 'the newest');
  assert.equal(hit(pieces, [103, 100], 8, 1)?.id, 1);
  assert.equal(hit(pieces, [120, 100], 8), null);
});

test('the file is one clean path, trimmed to the drawing', () => {
  assert.equal(fileOf([]), null);
  const file = fileOf([whole('isa', 1, 100, 100), whole('isa', 2, 100, 80)])!;
  assert.deepEqual(file.box, { x: 94, y: 46, w: 12, h: 88 });
  assert.equal(file.d.match(/M/g)!.length, 1, 'two staves on one line are one bar');
  assert.match(file.d, /^[MLZ\d .-]+$/);
  // Overlaps stay filled only if every part goes round the same way, mirrored ones too.
  const d = pathOf([mirrored(whole('sowilo', 1, 50, 50)), whole('dagaz', 2, 60, 50)]);
  for (const shape of d.split('Z').filter(Boolean)) {
    const points = shape.slice(1).split('L').map((p) => p.split(' ').map(Number) as [number, number]);
    assert.ok(points.reduce((sum, [x, y], i) => { const [a, b] = points[(i + 1) % points.length]!; return sum + x * b - y * a; }, 0) >= 0);
  }
});

test('the view holds still until something is put outside it, and new runes land in free space', () => {
  let pieces: Piece[] = [];
  const empty = viewOf(pieces);
  for (let i = 1; i <= 5; i++) pieces = addRune(pieces, 'ehwaz', i);
  assert.deepEqual(viewOf(pieces), empty);
  assert.equal(new Set(pieces.map((p) => `${p.x} ${p.y}`)).size, 5);
  const out = viewOf([...pieces, whole('isa', 9, 100, -40)]);
  assert.ok(out.y <= -70 && out.w === out.h);
  assert.ok(boundsOf(pieces)!.w < 200);
});

test('resizing keeps the proportions, scales the lines, and leaves the opposite corner where it is', () => {
  const p = turned(mirrored(whole('ansuz', 1, 80, 90)), 20);
  const [a, , c] = cornersOf(p) as [Point, Point, Point];
  const big = sized(p, 2, a);
  near(cornersOf(big)[0]!, a);
  near(cornersOf(big)[2]!, [a[0] + (c[0] - a[0]) * 2, a[1] + (c[1] - a[1]) * 2]);
  strokesOf(sized(big, 1, a)).flat().forEach((q, i) => near(q, strokesOf(p).flat()[i]!));
  near(middleOf(sized(p, 3)), middleOf(p));
  const stave = whole('isa', 1, 100, 100);
  const box = boundsOf([sized(stave, 2)])!;
  assert.deepEqual([box.w, box.h], [8, 120], 'twice as long and twice as thick');
  assert.equal(sized(stave, 100).scale, 4);
  assert.equal(sized(stave, -1).scale, 0.25);
});

test('resizing stops lightly at the original size, and at the length of a stroke that runs the same way', () => {
  const p = sized(whole('isa', 1, 100, 100), 1.4), top: Point = [100, 58];
  assert.equal(sizeTo(p, 1.03, top, [], REACH).piece.scale, 1);
  assert.equal(sizeTo(p, 1.2, top, [], REACH).piece.scale, 1.2);
  const long = strokesOf(sized(whole('isa', 2, 110, 100), 1.7));
  const { piece, marks } = sizeTo(p, 1.68, top, long, REACH);
  assert.ok(Math.abs(piece.scale - 1.7) < 1e-9);
  assert.equal(marks.length, 2);
  near(cornersOf(piece)[0]!, top);
  assert.equal(sizeTo(p, 1.68, top, long.map(([a, b]) => [[a[0] + 90, a[1]], [b[0] + 90, b[1]]] as const), REACH).piece.scale, 1.68, 'too far away');
  assert.equal(sizeTo(p, 1.68, top, strokesOf(turned(whole('isa', 2, 110, 100), 45)), REACH).piece.scale, 1.68, 'another direction');
});

test('a thick stave and a thin one on the same line both keep their thickness', () => {
  const thin = whole('isa', 1, 100, 100), thick = sized(whole('isa', 2, 100, 40), 2);
  const file = fileOf([thin, thick])!;
  assert.equal(file.d.match(/M/g)!.length, 2);
  assert.equal(fileOf([thick, moved(thick, [0, 10])])!.d.match(/M/g)!.length, 1, 'the same thickness still becomes one');
});

test('a thick stroke can be touched anywhere on it', () => {
  const thick = sized(whole('isa', 1, 100, 100), 4);
  assert.equal(hit([thick], [107, 100], 3)?.id, 1);
  assert.equal(hit([thick], [109, 100], 3), null);
});

test('a saved bindrune opens exactly as it was, with ids of its own, and can still be put back together', () => {
  let pieces = [sized(turned(whole('ansuz', 4, 60.123, 60), 33.3), 1.7), mirrored(whole('tiwaz', 9, 150, 60))];
  pieces = pullOff(pieces, 4, 1, 12).map((p) => (p.id === 12 ? moved(p, [30, 2.5]) : p));
  let id = 100;
  const back = read(write(pieces), () => ++id) as Piece[];
  assert.equal(pathOf(back), pathOf(pieces));
  assert.deepEqual(back.map(({ id: _, from: __, ...rest }) => rest), pieces.map(({ id: _, from: __, ...rest }) => rest));
  assert.deepEqual(back.map((p) => p.id), [101, 102, 103]);
  assert.deepEqual(back.map((p) => p.from), [101, 101, 103], 'strokes of one rune still belong together');
  assert.ok(isWhole(putBack(back, 102).find((p) => p.id === 102)!));
});

test('a file that is damaged, or something else, is turned away', () => {
  const good = JSON.parse(write([whole('ansuz', 1, 60, 60)]));
  const open = (file: unknown) => read(typeof file === 'string' ? file : JSON.stringify(file), () => 1);
  const withPiece = (change: object) => ({ ...good, pieces: [{ ...good.pieces[0], ...change }] });
  assert.ok(Array.isArray(open(good)));
  assert.equal(open({ ...good, version: 2 }), 'newer');
  for (const bad of ['', '{', 'null', '[]', '<svg/>', write([whole('ansuz', 1)]).slice(0, 90), {}, { ...good, format: 'other' }, { ...good, version: 'x' }, { ...good, pieces: [] }, { ...good, pieces: [null] }, { ...good, pieces: 'x' },
    ...[{ rune: 'nope' }, { rune: 'constructor' }, { rune: '__proto__' }, { strokes: [] }, { strokes: [7] }, { strokes: [0, 0] }, { strokes: ['0'] }, { x: null }, { y: 1e9 }, { angle: '3' }, { size: 0 }, { size: 99 }, { mirrored: 1 }, { group: 'a' }].map(withPiece)]) {
    assert.equal(open(bad), 'bad', JSON.stringify(bad));
  }
});

test('names become file names that work everywhere', () => {
  assert.equal(fileName('  Vegvísir ᚠ '), 'Vegvísir ᚠ');
  assert.equal(fileName('wolf.rune'), 'wolf');
  assert.equal(fileName('../a/b:c?'), 'a b c');
  assert.equal(fileName(' .. '), 'bindrune');
  assert.equal(fileName('ᚠ'.repeat(200)).length, 80);
});
