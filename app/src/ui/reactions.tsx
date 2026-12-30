import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, View, type ViewStyle } from 'react-native';
import pack from '@site-pack';
import { api, type Person, type Reacted, type WhoReacted } from '../lib/api.ts';
import { useAction } from '../lib/data.ts';
import { t } from '../lib/text.ts';
import { Icon, Loading, Problem, Row, Sheet, space, Txt, useColors, useRadius, type IconName, type Tone } from './kit.tsx';

type Reaction = (typeof pack.reactions)[number];
const Mark = ({ of, tone, size }: { of: Reaction; tone: Tone; size: number }) =>
  of.icon ? <Icon name={of.icon as IconName} tone={tone} size={size} /> : <Txt style={{ fontSize: size - 2, lineHeight: size + 4 }}>{of.emoji}</Txt>;

const nameOf = (p: Person) => `${p.displayName || `@${p.handle}`}${p.bot ? ` (${t('bot_mark')})` : ''}`;
/** One line for each reaction, with the names of who picked it. */
const Names = ({ who }: { who: WhoReacted }) => who.items.map(({ reaction, people, others }) => {
  const r = pack.reactions.find((x) => x.id === reaction);
  const names = people.map(nameOf).join(', ');
  return r ? (
    <Row key={reaction} style={{ alignItems: 'flex-start' }}>
      <View role="img" aria-label={r.label} style={{ width: 24, alignItems: 'center' }}><Mark of={r} tone="mutedText" size={16} /></View>
      <Txt kind="small" style={{ flexShrink: 1 }}>{!names ? t('who_reacted_unnamed') : others ? t('who_reacted_more', { names }) : names}</Txt>
    </Row>
  ) : null;
});

/** Web only: a small box over the reactions. It sits in the browser's top layer, so no other post can cover it or cut it off. */
function Bubble({ who, over }: { who: WhoReacted; over: () => HTMLElement | null }) {
  const c = useColors();
  const box = useRef<ComponentRef<typeof View>>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = box.current as unknown as HTMLElement | null;
    const row = over()?.getBoundingClientRect();
    if (!el || !row) return;
    if (!el.hasAttribute('popover')) { el.setAttribute('popover', 'manual'); el.showPopover?.(); }
    const { width, height } = el.getBoundingClientRect();
    setAt({ left: Math.max(8, Math.min(row.left, window.innerWidth - width - 8)), top: row.top - height >= 8 ? row.top - height : row.bottom });
  }, [who, over]);
  return (
    <View ref={box} role={'tooltip' as never} aria-live="polite"
      style={{ position: 'fixed', margin: 0, left: at?.left ?? 0, top: at?.top ?? 0, opacity: at ? 1 : 0, width: 'max-content', maxWidth: 'min(320px, calc(100vw - 16px))', maxHeight: '50vh', overflow: 'auto',
        gap: space.xs, paddingVertical: space.s, paddingHorizontal: space.m, borderWidth: 1, borderColor: c.border, borderRadius: useRadius(), backgroundColor: c.background, boxShadow: `0 2px 10px ${c.text}33` } as unknown as ViewStyle}>
      <Names who={who} />
    </View>
  );
}

/** One button per reaction in the site's pack. Tapping yours again takes it back. Pointing at them, or holding one on a phone, shows who reacted. */
export function Reactions({ path, item }: { path: string; item: Reacted }) {
  const c = useColors();
  const [now, setNow] = useState<Reacted>(item);
  const { busy, error, run } = useAction();
  useEffect(() => { setNow({ reactions: item.reactions, yourReaction: item.yourReaction }); }, [item]);

  const [open, setOpen] = useState<'bubble' | 'sheet' | null>(null);
  const [who, setWho] = useState<WhoReacted | null>(null);
  const [whoError, setWhoError] = useState<unknown>(null);
  const [mouse, setMouse] = useState(false); // a mouse points, so a slow click must stay a click
  const row = useRef<ComponentRef<typeof View>>(null);
  const over = useCallback(() => row.current as unknown as HTMLElement | null, []);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(0);
  const load = async () => {
    const mine = ++latest.current;
    try {
      const found = await api<WhoReacted>('GET', `${path}/reactions`);
      if (mine === latest.current) { setWho(found); setWhoError(null); }
    } catch (e) { if (mine === latest.current) { setWho(null); setWhoError(e); } }
  };
  const show = (how: 'bubble' | 'sheet') => { clearTimeout(timer.current); setWho(null); setWhoError(null); setOpen(how); void load(); };
  const hide = () => { clearTimeout(timer.current); latest.current++; setOpen(null); };
  // Waits a moment both ways: passing over on the way elsewhere asks nothing, and there is time to reach the box.
  const soon = (work: () => void, ms: number) => { clearTimeout(timer.current); timer.current = setTimeout(work, ms); };
  useEffect(() => () => { clearTimeout(timer.current); latest.current++; }, []);
  useEffect(() => {
    if (open !== 'bubble') return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') hide(); };
    const onScroll = (e: Event) => { if (!over()?.contains(e.target as Node)) hide(); }; // but the box itself may scroll
    document.addEventListener('keydown', onKey);
    document.addEventListener('scroll', onScroll, true);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('scroll', onScroll, true); };
  }, [open]);

  if (!pack.reactions.length) return null;
  const any = pack.reactions.some((r) => now.reactions[r.id]);
  const choose = async (id: string) => {
    const before = now;
    const next = before.yourReaction === id ? null : id;
    const count = (which: string | null, by: number) => (which ? { [which]: Math.max(0, (before.reactions[which] ?? 0) + by) } : {});
    // Shows at once, and goes back if the server says no.
    if (!busy) setNow({ yourReaction: next, reactions: { ...before.reactions, ...count(before.yourReaction, -1), ...count(next, 1) } });
    if (!busy && !(await run(() => (next ? api('PUT', `${path}/reaction`, { reaction: next }) : api('DELETE', `${path}/reaction`))))) setNow(before);
    if (open === 'bubble') void load();
  };
  const pointing = Platform.OS === 'web' ? {
    onPointerEnter: (e: PointerEvent) => { const by = e.pointerType === 'mouse' || e.pointerType === 'pen'; setMouse(by); if (by && open) clearTimeout(timer.current); else if (by) soon(() => show('bubble'), 300); },
    onPointerLeave: (e: PointerEvent) => { if (e.pointerType !== 'touch' && open !== 'sheet') soon(hide, 200); },
    // Only when it came from the keyboard: a click focuses too, and would leave the box open.
    onFocus: (e: FocusEvent) => { if ((e.target as HTMLElement).matches(':focus-visible')) { if (open) clearTimeout(timer.current); else soon(() => show('bubble'), 300); } },
    onBlur: () => { if (open !== 'sheet') soon(hide, 200); },
  } as object : {};
  return (
    <View style={{ gap: space.xs }}>
      <View ref={row} role="group" aria-label={t('reactions')} style={{ alignSelf: 'flex-start' }} {...pointing}>
        <Row gap={space.xs} style={{ flexWrap: 'wrap' }}>
          {pack.reactions.map((r) => {
            const on = now.yourReaction === r.id;
            const n = now.reactions[r.id] ?? 0;
            return (
              <Pressable key={r.id} role="button" aria-label={n ? t('reaction_count', { label: r.label, n }) : r.label} {...({ 'aria-pressed': on, title: n ? undefined : r.label } as object)} onPress={() => choose(r.id)}
                {...(any && !mouse ? { onLongPress: () => show('sheet'), ...(Platform.OS === 'web' ? {} : { accessibilityHint: t('who_reacted_hint') }) } : {})}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs, minHeight: 44, minWidth: 44, paddingHorizontal: space.s, borderRadius: 22, borderWidth: 1.5, borderColor: on ? c.link : 'transparent', backgroundColor: on ? c.surface : 'transparent' }}>
                <Mark of={r} tone={on ? 'link' : 'mutedText'} size={20} />
                {n ? <Txt kind={on ? 'strong' : 'small'} tone={on ? 'link' : 'mutedText'} style={{ fontSize: 14, lineHeight: 20 }}>{String(n)}</Txt> : null}
              </Pressable>
            );
          })}
        </Row>
        {open === 'bubble' && any && who?.items.length ? <Bubble who={who} over={over} /> : null}
      </View>
      {open === 'sheet' ? <Sheet title={t('reactions')} onClose={hide}>{who ? <View style={{ gap: space.m }}><Names who={who} /></View> : whoError ? <Problem error={whoError} retry={() => void load()} /> : <Loading />}</Sheet> : null}
      <Problem error={error} />
    </View>
  );
}
