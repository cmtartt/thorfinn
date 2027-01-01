import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { createElement, useEffect, useId, useRef, useState, type ComponentRef, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View,
  type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { explain } from '../lib/api.ts';
import pack from '@site-pack';
import { useAppearance, useDark, useLook } from '../lib/look.tsx';
import { t } from '../lib/text.ts';

// Everything visual comes from the site pack. ----------------------------------
const u = pack.look.spacingUnit; // spacing stays the same whichever theme is chosen
export const space = { xs: u, s: u * 2, m: u * 3, l: u * 4, xl: u * 6, xxl: u * 10 };
export const useRadius = () => useLook().cornerRadius;
export const useColors = () => { const look = useLook(); return useDark() ? look.dark : look.light; };
export const useWide = () => useWindowDimensions().width >= 860;
const font = (name: string) => name === 'System' ? undefined : name;

const sizes = {
  title: { fontSize: 26, lineHeight: 32, fontWeight: '700' }, heading: { fontSize: 18, lineHeight: 24, fontWeight: '700' },
  body: { fontSize: 16, lineHeight: 24 }, strong: { fontSize: 16, lineHeight: 24, fontWeight: '600' }, small: { fontSize: 14, lineHeight: 20 },
} satisfies Record<string, TextStyle>;
export type Tone = 'text' | 'mutedText' | 'primary' | 'onPrimary' | 'danger' | 'onDanger' | 'link' | 'circle' | 'nav' | 'onNav' | 'navMuted' | 'surface';

/** All text goes through here, so the member's text size applies everywhere. `maxScale` is for spots that can't grow. */
export function Txt({ kind = 'body', tone = 'text', style, children, maxScale = 9, ...rest }:
  { kind?: keyof typeof sizes; tone?: Tone; maxScale?: number; style?: StyleProp<TextStyle>; children: ReactNode } & Pick<ComponentProps<typeof Text>, 'numberOfLines' | 'role' | 'selectable' | 'aria-live' | 'id'>) {
  const c = useColors();
  const { look, scale } = useAppearance();
  const heading = kind === 'title' || kind === 'heading';
  const own = StyleSheet.flatten([sizes[kind], style]) as TextStyle;
  const k = Math.min(scale, maxScale);
  return (
    <Text {...rest} {...(heading ? { role: 'heading', 'aria-level': kind === 'title' ? 1 : 2 } as object : {})}
      style={[{ color: c[tone], fontFamily: font(heading ? look.fonts.heading : look.fonts.body), overflowWrap: 'anywhere' } as TextStyle, own, { fontSize: own.fontSize! * k, lineHeight: own.lineHeight! * k }]}>
      {children}
    </Text>
  );
}

export type IconName = ComponentProps<typeof MaterialIcons>['name'];
export const Icon = ({ name, tone = 'text', size = 22 }: { name: IconName; tone?: Tone; size?: number }) =>
  <MaterialIcons name={name} size={size} color={useColors()[tone]} aria-hidden />;

export const Row = ({ children, gap = space.s, style }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) =>
  <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;

export function Button({ label, onPress, kind = 'plain', icon, disabled, busy, pressed: on }: {
  label: string; onPress: () => void; kind?: 'primary' | 'plain' | 'danger' | 'quiet'; icon?: IconName; disabled?: boolean; busy?: boolean; pressed?: boolean;
}) {
  const c = useColors();
  const radius = useRadius();
  const [bg, tone]: [string, Tone] = kind === 'primary' ? [c.primary, 'onPrimary'] : kind === 'danger' ? [c.danger, 'onDanger'] : ['transparent', kind === 'quiet' ? 'mutedText' : 'text'];
  const off = disabled || busy;
  return (
    <Pressable role="button" onPress={onPress} disabled={off} aria-busy={busy} {...(on === undefined ? {} : { 'aria-pressed': on } as object)}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
        minHeight: 44, paddingHorizontal: kind === 'quiet' ? space.s : space.l, borderRadius: radius, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs + 2,
        backgroundColor: kind === 'plain' ? c.surface : bg, borderWidth: kind === 'plain' ? 1 : 0, borderColor: on ? c.link : c.inputBorder,
        opacity: off ? 0.5 : pressed ? 0.75 : hovered ? 0.88 : 1,
      })}>
      {busy ? <ActivityIndicator size="small" color={c[tone]} /> : icon ? <Icon name={icon} tone={tone} size={20} /> : null}
      <Txt kind="strong" tone={tone} style={{ fontSize: 15 }}>{label}</Txt>
    </Pressable>
  );
}
export const IconButton = ({ icon, label, onPress, count = 0 }: { icon: IconName; label: string; onPress: () => void; count?: number }) => (
  <Pressable role="button" aria-label={count ? `${label} (${count})` : label} onPress={onPress} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 }}>
    <View><Icon name={icon} tone="mutedText" />{count ? <Badge n={count} tone="onPrimary" on="primary" /> : null}</View>
  </Pressable>
);

/** How many are waiting, on the corner of an icon. */
export const Badge = ({ n, tone, on }: { n: number; tone: Tone; on: Tone }) => (
  <View style={{ position: 'absolute', top: -6, left: 14, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: useColors()[on] }}>
    <Txt kind="strong" tone={tone} maxScale={1} style={{ fontSize: 12, lineHeight: 16 }}>{n > 9 ? '9+' : String(n)}</Txt>
  </View>
);

/** How many, next to something in a list. */
export const Count = ({ n, label }: { n: number; label: string }) => (
  <View aria-label={label} role="img" style={{ minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: useColors().primary }}>
    <Txt kind="strong" tone="onPrimary" maxScale={1} style={{ fontSize: 12, lineHeight: 16 }}>{n > 99 ? '99+' : String(n)}</Txt>
  </View>
);

export function Field({ label, hint, style, ...input }: { label: string; hint?: string } & TextInputProps) {
  const id = useId();
  return (
    <View style={{ gap: space.xs }}>
      <Txt kind="small" id={`${id}l`} style={{ fontWeight: '600' }}>{label}</Txt>
      <Box {...input} id={id} aria-labelledby={`${id}l`} {...(hint ? { 'aria-describedby': `${id}h` } as object : {})} style={style} />
      {hint ? <Txt kind="small" tone="mutedText" id={`${id}h`}>{hint}</Txt> : null}
    </View>
  );
}
/** The frame around anything you type in or choose from: a grey edge, slightly raised, with a strong outline when active. */
const boxFrame = (c: ReturnType<typeof useColors>, active: boolean, radius: number): ViewStyle => ({
  minHeight: 46, borderWidth: 1.5, borderStyle: 'solid', borderColor: active ? c.focus : c.inputBorder, borderRadius: radius, backgroundColor: c.input,
  boxShadow: active ? `0 0 0 2px ${c.focus}` : `0 1px 2px ${c.text}26, 0 3px 8px ${c.text}1f`,
});
export function Box({ style, onFocus, onBlur, ...input }: TextInputProps) {
  const c = useColors();
  const radius = useRadius();
  const { scale } = useAppearance();
  const [active, setActive] = useState(false);
  return (
    <TextInput {...input} placeholderTextColor={c.mutedText} onFocus={(e) => { setActive(true); onFocus?.(e); }} onBlur={(e) => { setActive(false); onBlur?.(e); }}
      style={[boxFrame(c, active, radius), { paddingHorizontal: space.m, paddingVertical: space.s + 2, color: c.text, fontSize: 16 * scale, lineHeight: 24 * scale, outlineStyle: 'none' } as unknown as TextStyle,
        input.multiline ? { minHeight: 96, textAlignVertical: 'top' } : {}, style]} />
  );
}

export function Choice({ label, on, onPress, kind }: { label: string; on: boolean; onPress: () => void; kind: 'radio' | 'checkbox' }) {
  const icon: IconName = kind === 'radio' ? (on ? 'radio-button-checked' : 'radio-button-unchecked') : on ? 'check-box' : 'check-box-outline-blank';
  return (
    <Pressable role={kind} aria-checked={on} onPress={onPress} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: space.m }}>
      <Icon name={icon} tone={on ? 'link' : 'mutedText'} /><Txt style={{ flexShrink: 1 }}>{label}</Txt>
    </Pressable>
  );
}

/** One choice from a list: the browser's own dropdown on the web, a sheet of choices on phones. */
export function Dropdown<K extends string>({ label, options, value, onChange, hideLabel }: { label: string; options: [K, string][]; value: K; onChange: (k: K) => void; hideLabel?: boolean }) {
  const c = useColors();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(false);
  const chosen = options.find(([k]) => k === value)?.[1] ?? '';
  const { look, scale } = useAppearance();
  const frame = boxFrame(c, active, look.cornerRadius);
  const caption = hideLabel ? null : <Txt kind="small" tone="mutedText">{label}</Txt>;
  if (Platform.OS === 'web') return (
    <Row gap={space.m} style={{ flexWrap: 'wrap' }}>
      {caption}
      <View>
        {createElement('select', {
          id, value, 'aria-label': label, onFocus: () => setActive(true), onBlur: () => setActive(false), onChange: (e: { target: { value: string } }) => onChange(e.target.value as K),
          style: { ...frame, outline: 'none', color: c.text, font: 'inherit', maxWidth: '100%', fontSize: 16 * scale, fontFamily: font(look.fonts.body) ?? 'system-ui, sans-serif', paddingLeft: space.m, paddingRight: space.xxl, appearance: 'none', WebkitAppearance: 'none', cursor: 'pointer' },
        }, options.map(([k, text]) => createElement('option', { key: k, value: k }, text)))}
        <View style={{ position: 'absolute', right: space.s, top: 0, bottom: 0, justifyContent: 'center', pointerEvents: 'none' }}><Icon name="arrow-drop-down" tone="mutedText" /></View>
      </View>
    </Row>
  );
  return (
    <Row gap={space.m} style={{ flexWrap: 'wrap' }}>
      {caption}
      <Pressable role="button" aria-label={`${label}: ${chosen}`} onPress={() => setOpen(true)} style={{ ...frame, flexDirection: 'row', alignItems: 'center', paddingLeft: space.m, paddingRight: space.s }}>
        <Txt>{chosen}</Txt><Icon name="arrow-drop-down" tone="mutedText" />
      </Pressable>
      {open ? (
        <Sheet title={label} onClose={() => setOpen(false)}>
          <View role="radiogroup">{options.map(([k, text]) => <Choice key={k} kind="radio" label={text} on={k === value} onPress={() => { onChange(k); setOpen(false); }} />)}</View>
        </Sheet>
      ) : null}
    </Row>
  );
}

export const Problem = ({ error, retry }: { error: unknown; retry?: () => void }) => error ? (
  <View role="alert" style={{ gap: space.s, alignItems: 'flex-start' }}>
    <Txt tone="danger">{explain(error)}</Txt>{retry ? <Button label={t('try_again')} onPress={retry} /> : null}
  </View>
) : null;
export const Loading = () => <View style={{ padding: space.xl }}><ActivityIndicator color={useColors().link} /></View>;
export const Empty = ({ title, body, children }: { title?: string; body: string; children?: ReactNode }) => (
  <View style={{ paddingVertical: space.xxl, gap: space.s, alignItems: 'flex-start' }}>
    {title ? <Txt kind="heading">{title}</Txt> : null}<Txt tone="mutedText">{body}</Txt>{children}
  </View>
);
export const Rule = () => <View style={{ height: 1, backgroundColor: useColors().border }} />;

/** The site's own logo, once its owner has sourced one. Until then the name stands alone. */
export function Logo({ size }: { size: number }) {
  const [missing, setMissing] = useState(false); // licensed art isn't in every copy of the code
  const logo = pack.art.logo;
  return logo && !missing
    ? <Image source={{ uri: `/${logo.file}` }} alt={logo.alt} onError={() => setMissing(true)} resizeMode="contain" style={{ width: size, height: size }} /> : null;
}

/** A scrolling screen with a readable column. */
export function Screen({ children, narrow }: { children: ReactNode; narrow?: boolean }) {
  return (
    <ScrollView style={{ flex: 1, backgroundColor: useColors().background }} keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ width: '100%', maxWidth: narrow ? 480 : 680, alignSelf: 'center', paddingHorizontal: space.l, paddingTop: space.l, paddingBottom: space.xxl * 2, gap: space.l }}>
      {children}
    </ScrollView>
  );
}

const sheets: object[] = []; // the open ones, newest last. Only that one listens to the keyboard
export function Sheet({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  const c = useColors();
  const radius = useRadius();
  const box = useRef<ComponentRef<typeof View>>(null);
  const close = useRef(onClose);
  close.current = onClose;
  // On the web, one sheet replacing another loses the built-in Escape and focus handling. The built-in Escape
  // also comes when the key is let go, by which time it would close the sheet underneath too, so it's off.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const timer = setTimeout(() => {
      const el = box.current as unknown as HTMLElement | null;
      if (el && !el.contains(document.activeElement)) el.focus();
    }, 50);
    const me = {};
    sheets.push(me);
    const onKey = (e: KeyboardEvent) => {
      if (sheets.at(-1) !== me) return;
      if (e.key === 'Escape') { e.stopPropagation(); close.current(); return; }
      const el = box.current as unknown as HTMLElement | null;
      if (e.key !== 'Tab' || !el) return;
      const stops = [...el.querySelectorAll<HTMLElement>('button, input, textarea, a[href], [tabindex="0"]')].filter((n) => !n.hasAttribute('disabled') && n.getAttribute('aria-disabled') !== 'true');
      const at = stops.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : (at + 1) % stops.length;
      e.preventDefault();
      stops[next]?.focus();
    };
    document.addEventListener('keydown', onKey, true);
    return () => { sheets.splice(sheets.indexOf(me), 1); clearTimeout(timer); document.removeEventListener('keydown', onKey, true); };
  }, []);
  return (
    <Modal transparent visible animationType="fade" onRequestClose={Platform.OS === 'web' ? undefined : onClose}>
      <View style={{ flex: 1, justifyContent: 'center', padding: space.l }}>
        <Pressable aria-hidden tabIndex={-1} onPress={onClose} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'black', opacity: 0.5 }} />
        <View ref={box} {...(Platform.OS === 'web' ? { tabIndex: -1, role: 'dialog', 'aria-modal': true, 'aria-label': title } as object : {})}
          style={{ width: '100%', maxWidth: wide ? 920 : 460, maxHeight: '90%', alignSelf: 'center', backgroundColor: c.background, borderRadius: radius * 2, borderWidth: 1, borderColor: c.border, outlineWidth: 0 } as ViewStyle}>
          <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.l }}><Txt kind="heading">{title}</Txt>{children}</ScrollView>
        </View>
      </View>
    </Modal>
  );
}
export function Confirm({ title, body, action, onYes, onClose, busy, error }: {
  title: string; body: string; action: string; onYes: () => void; onClose: () => void; busy: boolean; error: unknown;
}) {
  return (
    <Sheet title={title} onClose={onClose}>
      <Txt>{body}</Txt><Problem error={error} />
      <Row style={{ justifyContent: 'flex-end' }}><Button label={t('cancel')} onPress={onClose} /><Button kind="danger" icon="warning" label={action} onPress={onYes} busy={busy} /></Row>
    </Sheet>
  );
}

export function Segments<K extends string>({ options, value, onChange, label }: { options: [K, string][]; value: K; onChange: (k: K) => void; label: string }) {
  const c = useColors();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} role="tablist" aria-label={label} style={{ flexGrow: 0, borderBottomWidth: 1, borderColor: c.border }}>
      {options.map(([key, text]) => (
        <Pressable key={key} role="tab" aria-selected={key === value} onPress={() => onChange(key)}
          style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: space.m, borderBottomWidth: 3, borderColor: key === value ? c.link : 'transparent' }}>
          <Txt kind="strong" tone={key === value ? 'text' : 'mutedText'} style={{ fontSize: 15 }}>{text}</Txt>
        </Pressable>
      ))}
    </ScrollView>
  );
}
