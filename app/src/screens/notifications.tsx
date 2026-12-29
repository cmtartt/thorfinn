import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { Pressable, View } from 'react-native';
import { api, type Notification } from '../lib/api.ts';
import { useList } from '../lib/data.ts';
import { onNews } from '../lib/live.ts';
import { useSession } from '../lib/session.tsx';
import { t, when } from '../lib/text.ts';
import { Button, Icon, Loading, Problem, Row, Rule, Screen, space, Txt, type IconName } from '../ui/kit.tsx';
import { reasonName, targetName } from '../ui/moderation.tsx';

const icons: Record<Notification['kind'], IconName> = {
  reaction: 'favorite-border', comment: 'chat-bubble-outline', thread: 'chat-bubble-outline', removed: 'gavel', group_ban: 'block', group_unban: 'lock-open', report_closed: 'outlined-flag', new_reports: 'gavel',
};

function sentence(n: Notification): string {
  const count = n.count ?? 0;
  const name = n.group?.name ?? '';
  switch (n.kind) {
    case 'reaction': return t(`n_reaction_${n.targetType === 'comment' ? 'comment' : 'post'}${count === 1 ? '_one' : ''}`, { n: count });
    case 'comment': case 'thread': return t(`n_${n.kind}${count === 1 ? '' : count === 2 ? '_two' : '_many'}`, { name: n.person?.displayName ?? '', n: count - 1 });
    case 'removed': {
      if (n.targetType === 'group') return t('n_removed_named', { name });
      if (n.targetType === 'group_banner') return t('n_group_banner', { name });
      const what = n.targetType === 'avatar' ? t('n_picture') : n.targetType === 'banner' ? t('n_banner') : targetName(n.targetType === 'comment' ? 'comment' : 'post').toLowerCase();
      return n.group ? t('n_removed_in', { what, name }) : t('n_removed', { what });
    }
    case 'group_ban': case 'group_unban': return t(`n_${n.kind}`, { name });
    case 'report_closed': return t(`n_report_${n.status ?? 'dismissed'}`, { what: `${targetName(n.targetType as 'post').toLowerCase()}, ${reasonName(n.rule ?? '')}` });
    case 'new_reports': return t(count === 1 ? 'n_new_reports_one' : 'n_new_reports', { n: count });
  }
}
const target = (n: Notification): Href | null => n.kind === 'new_reports' ? '/moderate'
  : n.postId ? { pathname: '/post/[id]', params: { id: n.postId } } : n.kind === 'group_unban' && n.group?.id ? { pathname: '/g/[id]', params: { id: n.group.id } } : null;

export default function Notifications() {
  const { items, first, next, error, busy, more, reload, freshen } = useList<Notification>('/notifications');
  const { quietRefresh } = useSession();
  useFocusEffect(useCallback(() => onNews(() => { void freshen(); }), [freshen]));
  // Seeing the list counts as reading it. What was new stays marked until the next visit, even when more arrives.
  const marked = useRef(new Set<string>());
  useFocusEffect(useCallback(() => () => marked.current.clear(), []));
  useEffect(() => {
    for (const n of first?.items ?? []) if (!n.read) marked.current.add(n.id);
    if (first?.items.some((n) => !n.read)) api('POST', '/notifications/read', { seen: (first as unknown as { seen: string }).seen }).then(quietRefresh, () => {});
  }, [first, quietRefresh]);
  return (
    <Screen>
      <Txt kind="title">{t('nav_notifications')}</Txt>
      <Problem error={error} retry={reload} />
      {items === null ? (error ? null : <Loading />) : items.length === 0 ? <Txt tone="mutedText">{t('notifications_empty')}</Txt> : <View>{items.map((n) => <Entry key={n.id} n={marked.current.has(n.id) ? { ...n, read: false } : n} />)}</View>}
      {next ? <Button label={t('load_more')} busy={busy} onPress={more} /> : null}
    </Screen>
  );
}

function Entry({ n }: { n: Notification }) {
  const router = useRouter();
  const href = target(n);
  const why = n.kind === 'removed' && n.rule ? reasonName(n.rule) : n.note;
  const body = (
    <Row gap={space.m} style={{ alignItems: 'flex-start', paddingVertical: space.m }}>
      <Icon name={icons[n.kind]} tone={n.read ? 'mutedText' : 'link'} />
      <View style={{ flex: 1, gap: 2 }}>
        <Txt kind={n.read ? 'body' : 'strong'}>{sentence(n)}</Txt>
        {why ? <Txt>{t('n_reason', { reason: why })}</Txt> : null}
        {n.excerpt ? <Txt kind="small" tone="mutedText" numberOfLines={2}>{n.excerpt}</Txt> : null}
        <Txt kind="small" tone={n.read ? 'mutedText' : 'link'}>{n.read ? when(n.at) : `${t('new_mark')} \u00b7 ${when(n.at)}`}</Txt>
      </View>
    </Row>
  );
  return <View>{href ? <Pressable role="link" onPress={() => router.push(href)}>{body}</Pressable> : body}<Rule /></View>;
}
