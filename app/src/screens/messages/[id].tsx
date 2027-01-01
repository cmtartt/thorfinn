import { Link, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, ScrollView, View, type TextStyle, type ViewStyle } from 'react-native';
import pack from '@site-pack';
import { api, ApiFailure, type ChatPage, type Message } from '../../lib/api.ts';
import { useAction, useBack } from '../../lib/data.ts';
import { onChat } from '../../lib/live.ts';
import { useMe, useSession } from '../../lib/session.tsx';
import { t, when, words } from '../../lib/text.ts';
import { Box, Button, Confirm, Empty, IconButton, Loading, Problem, Row, Rule, Screen, Sheet, space, Txt, useColors, useRadius } from '../../ui/kit.tsx';
import { Avatar, ReportSheet } from '../../ui/people.tsx';
import { Linked } from '../../ui/post.tsx';

const PAUSE = 5 * 60_000; // messages closer together than this share one line with the name and time
const DEEPEST = 100;      // how far back a change is looked for; anything older catches up the next time it's opened
// With a mouse there is a keyboard, so Enter sends. On a touch screen it starts a new line.
const enterSends = Platform.OS === 'web' && globalThis.matchMedia?.('(pointer: fine)').matches === true;

/** The messages with one person, newest first, kept up to date while the page is open. */
function useChat(id: string) {
  const [chat, setChat] = useState<ChatPage | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const { quietRefresh } = useSession();
  const now = useRef<ChatPage | null>(null);
  const round = useRef(0);
  const read = useRef('');
  const path = `/conversations/${id}`;
  const show = (page: ChatPage) => { now.current = page; setChat(page); setError(null); };
  const ask = (cursor: string | null) => api<ChatPage>('GET', cursor ? `${path}?cursor=${encodeURIComponent(cursor)}` : path);

  /** Asks for everything on screen again, because a message may have been deleted anywhere in it. */
  const reload = useCallback(async () => {
    const mine = ++round.current;
    try {
      const depth = Math.min(DEEPEST, now.current?.items.length ?? 0);
      const fresh = await ask(null);
      while (fresh.next && fresh.items.length < depth) {
        const page = await ask(fresh.next);
        fresh.items.push(...page.items);
        fresh.next = page.next;
      }
      if (mine !== round.current) return;
      const last = fresh.items.at(-1);
      const at = last && fresh.next ? now.current?.items.findIndex((m) => m.id === last.id) ?? -1 : -1;
      show(at < 0 ? fresh : { ...fresh, items: [...fresh.items, ...now.current!.items.slice(at + 1)], next: now.current!.next });
      // Seeing them counts as reading them.
      const newest = fresh.items.find((m) => !m.mine);
      if (newest && newest.id !== read.current) {
        read.current = newest.id;
        api('POST', `${path}/read`, { upTo: newest.id }).then(quietRefresh, () => { read.current = ''; });
      }
    } catch (e) {
      if (mine !== round.current) return;
      setError(e);
      if (e instanceof ApiFailure && e.code === 'not_found') { now.current = null; setChat(null); }
    }
  }, [path, quietRefresh]);
  useFocusEffect(useCallback(() => {
    void reload();
    const stop = onChat(() => { void reload(); });
    return () => { stop(); round.current++; };
  }, [reload]));

  /** Says whether any came. */
  const older = async () => {
    const from = now.current?.next;
    if (!from || busy) return false;
    setBusy(true);
    try {
      const page = await ask(from);
      const current = now.current; // something may have arrived meanwhile
      if (current?.next !== from) return false;
      show({ ...current, items: [...current.items, ...page.items], next: page.next });
      return true;
    } catch (e) { setError(e); return false; } finally { setBusy(false); }
  };
  return { chat, error, busy, reload, older };
}

export default function ConversationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Chat key={id} id={id} />;
}

function Chat({ id }: { id: string }) {
  const { chat, error, busy, reload, older } = useChat(id);
  const back = useBack('/messages');
  const [open, setOpen] = useState<Message | null>(null);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const place = useRef({ top: 0, height: 0, view: 0, atEnd: true, older: false });
  const missing = error instanceof ApiFailure && ['not_found', 'cannot_target_self'].includes(error.code);
  if (missing) return <Screen><Row><Button kind="quiet" icon="arrow-back" label={t('back')} onPress={back} /></Row><Empty title={t('not_found_title')} body={t('not_found')} /></Screen>;
  if (!chat) return <Screen>{error ? <Problem error={error} retry={reload} /> : <Loading />}</Screen>;
  const { person, canSend } = chat;
  const lines = [...chat.items].reverse();
  const column: ViewStyle = { width: '100%', maxWidth: 680, alignSelf: 'center', paddingHorizontal: space.l };
  // Stays at the end when something arrives, unless the person scrolled up. Loading older ones keeps their place.
  const settle = () => {
    const p = place.current;
    if (p.older) scroller.current?.scrollTo({ y: p.top, animated: false });
    else if (p.atEnd) scroller.current?.scrollToEnd({ animated: false });
  };
  return (
    <View style={{ flex: 1 }}>
      <View style={[column, { paddingTop: space.s }]}>
        <Row>
          <IconButton icon="arrow-back" label={t('back')} onPress={back} />
          <Link href={{ pathname: '/u/[id]', params: { id: person.id } }} asChild>
            <Pressable role="link" style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.s }}>
              <Avatar person={person} size={32} /><View style={{ flex: 1 }}><Txt kind="heading" numberOfLines={1}>{person.displayName}</Txt></View>
            </Pressable>
          </Link>
        </Row>
      </View>
      <Rule />
      <ScrollView ref={scroller} style={{ flex: 1, overflowAnchor: 'none' } as ViewStyle} keyboardShouldPersistTaps="handled" scrollEventThrottle={50}
        contentContainerStyle={[column, { flexGrow: 1, justifyContent: 'flex-end', paddingVertical: space.l }]}
        onScroll={({ nativeEvent: e }) => { const p = place.current; p.top = e.contentOffset.y; p.atEnd = e.contentSize.height - e.contentOffset.y - e.layoutMeasurement.height < 60; }}
        onLayout={settle}
        onContentSizeChange={(_w, height) => {
          const p = place.current;
          if (p.older) p.top += height - p.height;
          p.height = height;
          settle();
          p.older = false;
        }}>
        {chat.next ? <Row style={{ justifyContent: 'center', paddingBottom: space.l }}><Button label={t('chat_older')} busy={busy} onPress={() => { place.current.older = true; void older().then((came) => { if (!came) place.current.older = false; }); }} /></Row>
          : <Txt kind="small" tone="mutedText" style={{ textAlign: 'center', paddingBottom: space.l }}>{t('chat_not_encrypted')}</Txt>}
        <View role="log" aria-label={t('nav_messages')}>
          {lines.map((m, i) => <Bubble key={m.id} m={m} name={person.displayName} first={!follows(m, lines[i - 1])} onMore={() => setOpen(m)} />)}
        </View>
      </ScrollView>
      <Rule />
      <View style={[column, { paddingVertical: space.m, gap: space.s }]}>
        {error ? <Problem error={error} retry={reload} /> : null}
        {canSend ? <Writer id={id} name={person.displayName} onSent={async () => { place.current.atEnd = true; await reload(); }} /> : <Txt tone="mutedText">{t('chat_closed', { name: person.displayName })}</Txt>}
      </View>
      {open ? <MessageMenu m={open} onClose={() => setOpen(null)} onGone={reload} /> : null}
    </View>
  );
}
const follows = (m: Message, before?: Message) => !!before && before.mine === m.mine && Date.parse(m.createdAt) - Date.parse(before.createdAt) < PAUSE;

function Bubble({ m, name, first, onMore }: { m: Message; name: string; first: boolean; onMore: () => void }) {
  const c = useColors();
  const me = useMe();
  const radius = useRadius();
  return (
    <View style={{ alignItems: m.mine ? 'flex-end' : 'flex-start', paddingTop: first ? space.m : space.xs }}>
      {first ? <Txt kind="small" tone="mutedText">{`${m.mine ? me.displayName : name} \u00b7 ${when(m.createdAt)}`}</Txt> : null}
      <View style={{ flexDirection: m.mine ? 'row-reverse' : 'row', alignItems: 'center', maxWidth: '92%' }}>
        <View style={{ flexShrink: 1, paddingHorizontal: space.m, paddingVertical: space.s, borderWidth: 1, borderRadius: radius * 1.5, borderColor: m.mine ? c.link : c.border, backgroundColor: m.mine ? c.background : c.surface }}>
          <Txt selectable><Linked text={m.body} /></Txt>
        </View>
        <IconButton icon="more-horiz" label={t('more_actions')} onPress={onMore} />
      </View>
    </View>
  );
}

/** Delete your own, report theirs. */
function MessageMenu({ m, onClose, onGone }: { m: Message; onClose: () => void; onGone: () => Promise<void> }) {
  const [step, setStep] = useState<'menu' | 'sure' | 'report'>('menu');
  const { busy, error, run } = useAction();
  if (step === 'report') return <ReportSheet type="message" id={m.id} note={t('chat_report_note')} onClose={onClose} />;
  if (step === 'sure') return <Confirm title={t('chat_delete_title')} body={t('chat_delete_body')} action={t('delete')} busy={busy} error={error} onClose={onClose}
    onYes={async () => { if (await run(() => api('DELETE', `/messages/${m.id}`))) { onClose(); await onGone(); } }} />;
  return (
    <Sheet title={t('more_actions')} onClose={onClose}>
      {m.mine ? <Button icon="delete-outline" label={t('delete')} onPress={() => setStep('sure')} /> : <Button icon="outlined-flag" label={words.report} onPress={() => setStep('report')} />}
      <Button kind="quiet" label={t('cancel')} onPress={onClose} />
    </Sheet>
  );
}

function Writer({ id, name, onSent }: { id: string; name: string; onSent: () => Promise<void> }) {
  const [body, setBody] = useState('');
  const { busy, error, run } = useAction();
  const limit = pack.settings.limits.message;
  const send = async () => {
    const text = body;
    if (busy || !text.trim()) return;
    setBody(''); // right away, so the next one can be typed meanwhile
    if (await run(() => api('POST', `/conversations/${id}`, { body: text }))) await onSent();
    else setBody((typed) => (typed ? `${text}\n${typed}` : text).slice(0, limit));
  };
  useEffect(() => { if (enterSends) document.getElementById('chat')?.focus(); }, []);
  return (
    <>
      <Problem error={error} />
      <Row style={{ alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>
          <Box id="chat" multiline aria-label={t('chat_write', { name })} placeholder={t('chat_write', { name })} value={body} onChangeText={setBody} maxLength={limit} style={{ minHeight: 48, maxHeight: 168, fieldSizing: 'content' } as TextStyle}
            onKeyPress={(e) => {
              const key = e.nativeEvent as unknown as KeyboardEvent;
              if (!enterSends || key.key !== 'Enter' || key.shiftKey || key.isComposing) return;
              e.preventDefault();
              void send();
            }} />
        </View>
        <Button kind="primary" icon="send" label={t('chat_send')} disabled={!body.trim()} busy={busy} onPress={send} />
      </Row>
      {limit - body.length < 200 ? <Txt kind="small" tone="mutedText">{t('characters_left', { n: limit - body.length })}</Txt> : enterSends ? <Txt kind="small" tone="mutedText">{t('chat_keys')}</Txt> : null}
    </>
  );
}
