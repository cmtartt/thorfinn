// Binds runes together: drag them onto each other, turn, mirror and resize them, or pull them apart into strokes.
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Circle, Confirm, Field, Icon, Line, OpenText, PanResponder, Path, Platform, Pressable, Row, SaveDrawing, SaveText, space, Svg, Txt, useColors, useRadius, useWide, useWindowDimensions, View, type IconName } from '@toy-kit';
import { LINE, runes } from '../bindrune/runes.ts';
import { ENDING, fileName, read, write } from '../bindrune/file.ts';
import {
  addRune, cornersOf, fileOf, hit, isWhole, middleOf, mirrored, moved, pathOf, pullOff, putBack, shapes, sized, sizeTo, snap, strokesOf, turned, turnTo, viewOf, whole, type Box, type Piece, type Point,
} from '../bindrune/shapes.ts';

// All in pixels on screen, so it feels the same at every size.
const REACH = 11; // how close before it snaps
const TOUCH = 18; // how far from a stroke still counts as touching it
const START = 4; // how far a finger moves before it's a drag
const KNOB = 12, KNOB_GAP = 38, KNOB_TOUCH = 24;
const GRIP = 5, GRIP_GAP = 12, GRIP_TOUCH = 20; // the squares at the corners, for resizing
const UNDOS = 200;

// Kept while the page is open, so closing the toy by accident loses nothing.
// `name` is there where undoing also brings back the name, because the step was opening a file or starting over.
interface Before { pieces: Piece[]; name?: string }
let kept: { pieces: Piece[]; past: Before[]; name: string } = { pieces: [], past: [], name: '' };
let lastId = 0;

const label = (id: string) => runes.find((r) => r.id === id)!.label;
const boxOf = (b: Box) => `${b.x} ${b.y} ${b.w} ${b.h}`;
interface Chosen { id: number; part: number | null } // part: one stroke of it, or null for all of it
type Drag = { from: Point; start: Piece[]; id: number } & ({ kind: 'move'; part: number | null; going: boolean } | { kind: 'turn'; pivot: Point } | { kind: 'size'; corner: Point; pivot: Point });

const Tile = memo(function Tile({ id, name, onAdd }: { id: string; name: string; onAdd: (id: string) => void }) {
  const c = useColors();
  const radius = useRadius();
  const d = useMemo(() => pathOf([whole(id, 0, 0, shapes[id]!.middle[1] - 30)]), [id]);
  return (
    <Pressable role="button" aria-label={`Add ${name}`} {...({ title: name } as object)} onPress={() => onAdd(id)}
      style={{ width: 46, height: 54, alignItems: 'center', justifyContent: 'center', borderRadius: radius, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface }}>
      <Svg width={32} height={42} viewBox="-24 -31.5 48 63" aria-hidden><Path d={d} fill={c.text} /></Svg>
    </Pressable>
  );
});

function Tool({ icon, name, about, onPress, off }: { icon: IconName; name: string; about: string; onPress: () => void; off: boolean }) {
  return (
    <Pressable role="button" aria-label={about} {...({ title: about } as object)} onPress={onPress} disabled={off}
      style={{ minWidth: 54, minHeight: 48, flexGrow: 1, alignItems: 'center', justifyContent: 'center', opacity: off ? 0.4 : 1 }}>
      <Icon name={icon} /><Txt kind="small">{name}</Txt>
    </Pressable>
  );
}

export function BindruneToy() {
  const c = useColors();
  const radius = useRadius();
  const wide = useWide();
  const screen = useWindowDimensions();
  const [pieces, setPieces] = useState(kept.pieces);
  const [past, setPast] = useState(kept.past);
  const [live, setLive] = useState<{ pieces: Piece[]; marks: Point[] } | null>(null); // while dragging
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [single, setSingle] = useState(false);
  const [name, setName] = useState(kept.name);
  const [problem, setProblem] = useState('');
  const [asking, setAsking] = useState(false); // whether to start over
  const [width, setWidth] = useState(0);
  const side = Math.min(width, Math.max(240, screen.height * (wide ? 0.66 : 0.5)));
  useEffect(() => { kept = { pieces, past, name }; }, [pieces, past, name]);

  const view = useMemo(() => viewOf(pieces), [pieces]); // holds still during a drag
  const px = side ? view.w / side : 1; // one pixel, in drawing units
  const shown = live?.pieces ?? pieces;
  const piece = chosen ? shown.find((p) => p.id === chosen.id) : undefined;
  const mark = piece && (chosen!.part === null ? piece : { ...piece, parts: [chosen!.part] }); // what is highlighted and turned

  const commit = (next: Piece[], newName?: string) => {
    setPast((p) => [...p.slice(1 - UNDOS), newName === undefined ? { pieces } : { pieces, name }]);
    setPieces(next); setProblem('');
    if (newName !== undefined) setName(newName);
  };
  const add = useRef((_: string) => {});
  add.current = (rune) => { const id = ++lastId; commit(addRune(pieces, rune, id)); setChosen({ id, part: null }); };
  const [onAdd] = useState(() => (rune: string) => add.current(rune));

  /** The chosen thing as a piece of its own: a single stroke comes off its rune before it's changed. */
  const separate = (from: Piece[], { id, part }: Chosen): { all: Piece[]; id: number } => {
    const p = from.find((x) => x.id === id)!;
    if (part === null || p.parts.length === 1) return { all: from, id };
    const newId = ++lastId;
    return { all: pullOff(from, id, part, newId), id: newId };
  };
  const others = (all: Piece[], id: number) => all.filter((p) => p.id !== id).flatMap(strokesOf);
  const change = (how: (p: Piece, rest: Piece[]) => Piece | null) => {
    if (!chosen || !piece || live) return;
    const { all, id } = separate(pieces, chosen);
    const next = how(all.find((p) => p.id === id)!, all);
    commit(all.flatMap((p) => (p.id !== id ? [p] : next ? [next] : [])));
    setChosen(next ? { id, part: chosen.part } : null);
  };
  const turnBy = (by: number) => change((p) => { const next = turned(p, by); return { ...next, rest: next.angle }; });
  // Steps of 10%, so the original size is always one of them.
  const resizeBy = (by: number) => change((p) => sized(p, (Math.round(p.scale * 10) + by) / 10));
  const open = (file: { name: string; text: string | null }) => {
    const found = file.text === null ? 'bad' : read(file.text, () => ++lastId);
    if (found === 'newer') return setProblem(`${file.name} was saved by a newer version of the bindrune maker. Reload the page and try again.`);
    if (found === 'bad') return setProblem(`${file.name} can\u2019t be opened. It\u2019s damaged, or it isn\u2019t a .${ENDING} file.`);
    commit(found, fileName(file.name)); setChosen(null);
  };
  const remove = () => change(() => null);
  const undo = () => {
    const before = past.at(-1);
    if (!before || live) return;
    setPieces(before.pieces); setPast(past.slice(0, -1)); setChosen(null); setProblem('');
    if (before.name !== undefined) setName(before.name);
  };

  // The knob for turning sits outside the piece, on the first side with room for it.
  const pivot = mark && middleOf(mark);
  const inside = (p: Point, edge: number): Point => [Math.max(view.x + edge, Math.min(view.x + view.w - edge, p[0])), Math.max(view.y + edge, Math.min(view.y + view.h - edge, p[1]))];
  const knob = useMemo((): Point | null => {
    if (!mark || !pivot) return null;
    const ends = strokesOf(mark).flat();
    const spots = [-90, 90, 0, 180].map((a): Point => {
      const r = (a + mark.angle) * Math.PI / 180, dir = [Math.cos(r), Math.sin(r)] as const;
      const far = Math.max(...ends.map((p) => (p[0] - pivot[0]) * dir[0] + (p[1] - pivot[1]) * dir[1])) + KNOB_GAP * px;
      return [pivot[0] + dir[0] * far, pivot[1] + dir[1] * far];
    });
    const edge = (KNOB + 2) * px;
    return spots.find((p) => { const q = inside(p, edge); return q[0] === p[0] && q[1] === p[1]; }) ?? inside(spots[0]!, edge);
  }, [mark, pivot, px, view]);
  const frame = mark ? cornersOf(mark, LINE / 2 * mark.scale + GRIP_GAP * px).map((p) => inside(p, (GRIP + 2) * px)) : [];

  // The gesture handlers are made once, so they reach the current values through this.
  const drag = useRef<Drag | null>(null);
  const now = useRef({ down: (_: Point) => {}, move: (_: Point) => {}, up: (_: boolean) => {} });
  now.current = {
    down: (at) => {
      const p: Point = [view.x + at[0] * px, view.y + at[1] * px];
      if (knob && chosen && pivot && mark) {
        // The knob and the squares can be close together, so the nearest one wins.
        const far = (q: Point) => Math.hypot(p[0] - q[0], p[1] - q[1]) / px;
        const grip = frame.reduce((best, q, i) => (far(q) < far(frame[best]!) ? i : best), 0);
        const turning = far(knob) < KNOB_TOUCH && far(knob) <= far(frame[grip]!);
        if (turning || far(frame[grip]!) < GRIP_TOUCH) {
          const { all, id } = separate(pieces, chosen);
          const corners = cornersOf(mark);
          drag.current = { from: p, start: all, id, ...(turning ? { kind: 'turn', pivot } : { kind: 'size', corner: corners[grip]!, pivot: corners[(grip + 2) % 4]! }) };
          return;
        }
      }
      const under = hit(pieces, p, TOUCH * px, chosen?.id);
      const part = under && single ? under.part : null;
      setChosen(under && { id: under.id, part });
      drag.current = under && { kind: 'move', from: p, start: pieces, id: under.id, part, going: false };
    },
    move: (by) => {
      const d = drag.current;
      if (!d) return;
      const [dx, dy] = [by[0] * px, by[1] * px];
      if (d.kind === 'move' && !d.going) {
        if (Math.hypot(...by) < START) return;
        const { all, id } = separate(d.start, d);
        Object.assign(d, { start: all, id, going: true });
      }
      const p = d.start.find((x) => x.id === d.id)!;
      const fixed = others(d.start, d.id);
      let next: Piece, marks: Point[] = [];
      if (d.kind === 'turn') {
        const angle = (q: Point) => Math.atan2(q[1] - d.pivot[1], q[0] - d.pivot[0]) * 180 / Math.PI;
        next = turnTo(p, p.angle + angle([d.from[0] + dx, d.from[1] + dy]) - angle(d.from), fixed, REACH * px);
      } else if (d.kind === 'size') {
        // The opposite corner stays put, so a stave there keeps its place on another.
        const [w, h] = [d.corner[0] - d.pivot[0], d.corner[1] - d.pivot[1]];
        ({ piece: next, marks } = sizeTo(p, p.scale * (1 + (dx * w + dy * h) / (w * w + h * h)), d.pivot, fixed, REACH * px));
      } else ({ piece: next, marks } = snap(moved(turned(p, p.rest - p.angle), [dx, dy]), fixed, REACH * px));
      setChosen({ id: d.id, part: single && d.kind === 'move' ? d.part : chosen?.part ?? null });
      setLive({ pieces: d.start.map((x) => (x.id === d.id ? next : x)), marks });
    },
    up: (keep) => {
      drag.current = null;
      if (live && keep) commit(live.pieces);
      else if (live) setChosen(null);
      setLive(null);
    },
  };
  const [pan] = useState(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => now.current.down([e.nativeEvent.locationX, e.nativeEvent.locationY]),
    onPanResponderMove: (_, g) => now.current.move([g.dx, g.dy]),
    onPanResponderRelease: () => now.current.up(true), onPanResponderTerminate: () => now.current.up(false),
  }));

  const onKeyDown = (e: { key: string; preventDefault: () => void }) => {
    const step = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, Point>)[e.key];
    if (step) change((p) => moved(p, step));
    else if (e.key === 'Delete' || e.key === 'Backspace') remove();
    else if (e.key === 'Enter' || e.key === ' ') {
      const stops = pieces.flatMap((p): Chosen[] => (single ? p.parts.map((part) => ({ id: p.id, part })) : [{ id: p.id, part: null }]));
      const at = stops.findIndex((s) => s.id === chosen?.id && s.part === chosen.part);
      setChosen(stops[(at + 1) % stops.length] ?? null);
    } else return;
    e.preventDefault();
  };
  const about = `Your bindrune, ${pieces.length === 1 ? '1 piece' : `${pieces.length} pieces`}. ${piece ? `${chosen!.part === null && isWhole(piece) ? '' : 'Part of '}${label(piece.rune)} is selected${Math.round(piece.scale * 100) === 100 ? '' : `, at ${Math.round(piece.scale * 100)}% of its size`}. ` : ''}Enter selects the next piece, the arrow keys move it, and Delete removes it.`;

  const canvas = (
    <View style={{ gap: space.s, ...(wide ? { flex: 1 } : {}) }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {side ? (
        <View {...pan.panHandlers} role="group" aria-label={about} {...(Platform.OS === 'web' ? { tabIndex: 0, onKeyDown } as object : {})}
          style={{ width: side, height: side, alignSelf: 'center', borderRadius: radius, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.input, overflow: 'hidden', ...({ touchAction: 'none', userSelect: 'none', cursor: 'grab' } as object) }}>
          <View style={{ pointerEvents: 'none' }}>
            <Svg width={side - 2} height={side - 2} viewBox={boxOf(view)} aria-hidden>
              <Path d={pathOf(shown)} fill={c.text} />
              {mark ? <Path d={pathOf([mark])} fill={c.link} /> : null}
              {live?.marks.map((p) => <Circle key={p.join()} cx={p[0]} cy={p[1]} r={6 * px} fill="none" stroke={c.focus} strokeWidth={2 * px} />)}
              {knob && pivot && !(live && drag.current?.kind === 'move') ? (
                <>
                  <Path d={`M${frame.map((p) => p.join(' ')).join('L')}Z`} fill="none" stroke={c.link} strokeOpacity={0.5} strokeWidth={px} />
                  <Line x1={pivot[0]} y1={pivot[1]} x2={knob[0]} y2={knob[1]} stroke={c.link} strokeWidth={px} strokeDasharray={[4 * px, 4 * px]} />
                  <Circle cx={knob[0]} cy={knob[1]} r={KNOB * px} fill={c.input} stroke={c.link} strokeWidth={2 * px} />
                  <Circle cx={knob[0]} cy={knob[1]} r={4 * px} fill={c.link} />
                  {frame.map(([x, y], i) => <Path key={i} d={`M${x - GRIP * px} ${y - GRIP * px}h${GRIP * 2 * px}v${GRIP * 2 * px}h${-GRIP * 2 * px}Z`} fill={c.input} stroke={c.link} strokeWidth={2 * px} />)}
                </>
              ) : null}
            </Svg>
          </View>
          {pieces.length ? null : <View style={{ position: 'absolute', top: 0, bottom: 0, left: space.xl, right: space.xl, justifyContent: 'center', pointerEvents: 'none' }}><Txt tone="mutedText" style={{ textAlign: 'center' }}>Tap a rune to add it here. Drag one close to another and they snap together.</Txt></View>}
        </View>
      ) : null}
      <Row gap={0} style={{ flexWrap: 'wrap' }}>
        <Tool icon="undo" name="Undo" about="Undo" onPress={undo} off={!past.length} />
        <Tool icon="rotate-left" name="Left" about="Turn left" onPress={() => turnBy(-15)} off={!piece} />
        <Tool icon="rotate-right" name="Right" about="Turn right" onPress={() => turnBy(15)} off={!piece} />
        <Tool icon="close-fullscreen" name="Smaller" about="Make smaller" onPress={() => resizeBy(-1)} off={!piece} />
        <Tool icon="open-in-full" name="Larger" about="Make larger" onPress={() => resizeBy(1)} off={!piece} />
        <Tool icon="flip" name="Mirror" about="Mirror" onPress={() => change(mirrored)} off={!piece} />
        <Tool icon="delete" name="Delete" about="Delete" onPress={remove} off={!piece} />
      </Row>
    </View>
  );
  return (
    <View style={{ gap: space.l, ...(wide ? { flexDirection: 'row' } : {}) }}>
      {canvas}
      <View style={{ gap: space.l, ...(wide ? { width: 336 } : {}) }}>
        <View style={{ gap: space.s }}>
          <Txt kind="small" tone="mutedText">{single ? 'Drag a stroke to pull it off its rune.' : 'Dragging moves a whole rune.'}</Txt>
          <Row style={{ flexWrap: 'wrap' }}>
            <Button label="Whole runes" pressed={!single} onPress={() => { setSingle(false); setChosen(chosen && { ...chosen, part: null }); }} />
            <Button label="Single strokes" pressed={single} onPress={() => { setSingle(true); setChosen(null); }} />
          </Row>
          {piece && !isWhole(piece) ? <Row><Button icon="join-full" label={`Put ${label(piece.rune)} back together`} onPress={() => { commit(putBack(pieces, piece.id)); setChosen({ id: piece.id, part: null }); }} /></Row> : null}
        </View>
        <Row gap={space.xs + 2} style={{ flexWrap: 'wrap' }}>{runes.map((r) => <Tile key={r.id} id={r.id} name={r.label} onAdd={onAdd} />)}</Row>
        <View style={{ gap: space.s }}>
          {Platform.OS === 'web' ? <Field label="Name" hint={`The .${ENDING} file is for opening here again. The SVG and PNG are the finished drawing.`} placeholder="bindrune" value={name} onChangeText={setName} maxLength={80} autoCorrect={false} /> : null}
          <Row style={{ flexWrap: 'wrap' }}>
            <SaveText label={`Save .${ENDING}`} file={`${fileName(name)}.${ENDING}`} text={pieces.length ? () => write(pieces) : null} />
            <OpenText label={`Open .${ENDING}`} onOpen={open} />
          </Row>
          {problem ? <View role="alert"><Txt tone="danger">{problem}</Txt></View> : null}
          <SaveDrawing name={fileName(name)} drawing={useMemo(() => fileOf(pieces), [pieces])} />
        </View>
        <Row><Button kind="quiet" icon="layers-clear" label="Start over" onPress={() => setAsking(true)} disabled={!pieces.length} /></Row>
      </View>
      {asking ? (
        <Confirm title="Clear your bindrune?" body="Undo brings it back, until you reload the page." action="Start over" busy={false} error={null} onClose={() => setAsking(false)}
          onYes={() => { commit([], ''); setChosen(null); setAsking(false); }} />
      ) : null}
    </View>
  );
}
