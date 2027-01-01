import { Link } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Image, Pressable, View } from 'react-native';
import pack from '@site-pack';
import { api, loadPicture, type Person } from '../lib/api.ts';
import { useAction } from '../lib/data.ts';
import { t } from '../lib/text.ts';
import { Button, Choice, Field, Problem, Row, Sheet, space, Txt, useColors, useRadius } from './kit.tsx';

/** Someone's picture, or the first letter of their name if they have none. */
export function Avatar({ person, size = 40 }: { person: Person; size?: number }) {
  const c = useColors();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    setUrl(null);
    if (person.avatarId) void loadPicture(person.avatarId).then((u) => { if (current) setUrl(u); });
    return () => { current = false; };
  }, [person.avatarId]);
  return (
    <View aria-hidden style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.navActive, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {url ? <Image source={{ uri: url }} style={{ width: size, height: size }} alt="" />
        : <Txt kind="strong" tone="onNav" maxScale={1} style={{ fontSize: size * 0.42, lineHeight: size * 0.6 }}>{[...person.displayName][0]?.toUpperCase()}</Txt>}
    </View>
  );
}
/** A wide picture across the top of a page. With none set, or one that can't be loaded, there is nothing there. */
export function Banner({ id }: { id: string | null }) {
  const c = useColors();
  const radius = useRadius();
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let current = true;
    setUrl(undefined);
    if (id) void loadPicture(id).then((u) => { if (current) setUrl(u); });
    return () => { current = false; };
  }, [id]);
  if (!id || url === null) return null;
  return (
    <View aria-hidden style={{ width: '100%', aspectRatio: 3, borderRadius: radius * 2, overflow: 'hidden', backgroundColor: c.surface }}>
      {url ? <Image source={{ uri: url }} style={{ width: '100%', height: '100%' }} resizeMode="cover" alt="" /> : null}
    </View>
  );
}
/** Stands next to a bot's name wherever it appears. */
export function BotMark() {
  const c = useColors();
  return <View style={{ paddingHorizontal: space.xs + 2, borderWidth: 1, borderColor: c.inputBorder, borderRadius: 6 }}><Txt kind="small" tone="mutedText" style={{ fontSize: 12, lineHeight: 16, fontWeight: '700' }}>{t('bot_mark')}</Txt></View>;
}
/** Links to the person's profile. Staff pages pass `linked`: true makes the name look like a link, false makes it plain text. */
export function PersonRow({ person, note, linked, children }: { person: Person; note?: string; linked?: boolean; children?: ReactNode }) {
  const layout = { flexDirection: 'row', alignItems: 'center', gap: space.m, flexGrow: 1, flexShrink: 1, flexBasis: 200 } as const;
  const who = (
    <>
      <Avatar person={person} />
      <View style={{ flex: 1 }}>
        <Row style={{ flexWrap: 'wrap' }}><Txt kind="strong" {...(linked ? { tone: 'link', style: { textDecorationLine: 'underline' } } : {})}>{person.displayName || person.id.slice(0, 8)}</Txt>{person.bot ? <BotMark /> : null}</Row>
        <Txt kind="small" tone="mutedText">{note ?? `@${person.handle}`}</Txt>
      </View>
    </>
  );
  return (
    <Row gap={space.m} style={{ paddingVertical: space.m, flexWrap: 'wrap' }}>
      {linked !== false ? <Link href={{ pathname: '/u/[id]', params: { id: person.id } }} asChild><Pressable role="link" style={layout}>{who}</Pressable></Link> : <View style={layout}>{who}</View>}
      {children ? <Row>{children}</Row> : null}
    </Row>
  );
}

export function ReportSheet({ type, id, note: about, onClose }: { type: 'user' | 'post' | 'comment' | 'group' | 'message'; id: string; note?: string; onClose: () => void }) {
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [done, setDone] = useState(false);
  const { busy, error, run } = useAction();
  const send = async () => {
    if (await run(() => api('POST', '/reports', { targetType: type, targetId: id, reason, note }))) setDone(true);
  };
  if (done) return <Sheet title={t('report_title')} onClose={onClose}><Txt aria-live="polite">{t('report_done')}</Txt><Row style={{ justifyContent: 'flex-end' }}><Button label={t('close')} onPress={onClose} /></Row></Sheet>;
  return (
    <Sheet title={t('report_title')} onClose={onClose}>
      {about ? <Txt>{about}</Txt> : null}
      <View role="radiogroup" aria-label={t('report_reason')}>
        <Txt kind="strong">{t('report_reason')}</Txt>
        {pack.content.reportReasons.map((r) => <Choice key={r.id} kind="radio" label={r.label} on={reason === r.id} onPress={() => setReason(r.id)} />)}
      </View>
      <Field label={t('report_note')} value={note} onChangeText={setNote} multiline maxLength={2000} />
      <Problem error={error} />
      <Row style={{ justifyContent: 'flex-end' }}><Button label={t('cancel')} onPress={onClose} /><Button kind="primary" label={t('report_action')} disabled={!reason} busy={busy} onPress={send} /></Row>
    </Sheet>
  );
}
