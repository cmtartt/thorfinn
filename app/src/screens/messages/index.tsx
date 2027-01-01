import { Link, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import type { Conversation, Person } from '../../lib/api.ts';
import { useList } from '../../lib/data.ts';
import { onChat } from '../../lib/live.ts';
import { t, when } from '../../lib/text.ts';
import { Button, Count, Empty, Loading, Problem, Row, Rule, Screen, Sheet, space, Txt } from '../../ui/kit.tsx';
import { Avatar } from '../../ui/people.tsx';

export default function Messages() {
  const { items, next, error, busy, more, reload } = useList<Conversation>('/conversations');
  const [choosing, setChoosing] = useState(false);
  useFocusEffect(useCallback(() => onChat(() => { void reload(); }), [reload]));
  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}><Txt kind="title">{t('nav_messages')}</Txt><Button kind="primary" icon="edit" label={t('chat_new')} onPress={() => setChoosing(true)} /></Row>
      <Txt kind="small" tone="mutedText">{t('chat_not_encrypted')}</Txt>
      <Problem error={error} retry={reload} />
      {items === null ? (error ? null : <Loading />) : items.length === 0 ? <Empty title={t('chat_none_title')} body={t('chat_none')} /> : <View role="list">{items.map((c) => <Entry key={c.id} c={c} />)}</View>}
      {next ? <Button label={t('load_more')} busy={busy} onPress={more} /> : null}
      {choosing ? <ChooseFriend onClose={() => setChoosing(false)} /> : null}
    </Screen>
  );
}

function Entry({ c }: { c: Conversation }) {
  return (
    <View role="listitem">
      <Link href={{ pathname: '/messages/[id]', params: { id: c.id } }} asChild>
        <Pressable role="link" style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m }}>
          <Avatar person={c.person} />
          <View style={{ flex: 1 }}>
            <Txt kind="strong" numberOfLines={1}>{c.person.displayName}</Txt>
            <Txt kind={c.unread ? 'strong' : 'body'} tone={c.unread ? 'text' : 'mutedText'} numberOfLines={1}>{c.mine ? t('chat_you', { text: c.excerpt }) : c.excerpt}</Txt>
          </View>
          <View style={{ alignItems: 'flex-end', gap: space.xs }}>
            <Txt kind="small" tone={c.unread ? 'link' : 'mutedText'}>{when(c.at)}</Txt>
            {c.unread ? <Count n={c.unread} label={t('chat_unread', { n: c.unread })} /> : null}
          </View>
        </Pressable>
      </Link>
      <Rule />
    </View>
  );
}

function ChooseFriend({ onClose }: { onClose: () => void }) {
  const { items, next, error, busy, more, reload } = useList<Person>('/me/friends');
  const router = useRouter();
  const friends = items?.filter((p) => !p.bot);
  return (
    <Sheet title={t('chat_new')} onClose={onClose}>
      <Problem error={error} retry={reload} />
      {!friends ? (error ? null : <Loading />) : friends.length === 0 ? <Txt tone="mutedText">{t('chat_no_friends')}</Txt> : (
        <View>{friends.map((p) => (
          <Pressable key={p.id} role="button" onPress={() => { onClose(); router.push({ pathname: '/messages/[id]', params: { id: p.id } }); }} style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.s }}>
            <Avatar person={p} /><View style={{ flex: 1 }}><Txt kind="strong">{p.displayName}</Txt><Txt kind="small" tone="mutedText">{`@${p.handle}`}</Txt></View>
          </Pressable>
        ))}</View>
      )}
      {next ? <Button label={t('load_more')} busy={busy} onPress={more} /> : null}
      <Button kind="quiet" label={t('cancel')} onPress={onClose} />
    </Sheet>
  );
}
