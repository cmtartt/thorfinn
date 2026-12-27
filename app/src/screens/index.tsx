import { Link, useRouter } from 'expo-router';
import { View } from 'react-native';
import type { FeedItem } from '../lib/api.ts';
import { useList } from '../lib/data.ts';
import { t, when, words } from '../lib/text.ts';
import { Button, Empty, Icon, IconButton, Loading, Problem, Row, Rule, Screen, space, Txt } from '../ui/kit.tsx';
import { Composer, PostView } from '../ui/post.tsx';

/** One entry. Types this version doesn't know show nothing, so new ones can't break old apps. */
function Entry({ item, onGone }: { item: FeedItem; onGone: () => void }) {
  if (item.type === 'post' && item.post) return <><Rule /><PostView post={item.post} onGone={onGone} /></>;
  if (item.type === 'group_created' && item.group) return (
    <><Rule />
      <Row gap={space.m} style={{ paddingVertical: space.l, alignItems: 'flex-start' }}>
        <View style={{ width: 40, alignItems: 'center', paddingTop: 2 }}><Icon name="groups" tone="link" size={26} /></View>
        <View style={{ flex: 1 }}>
          <Txt><Link href={{ pathname: '/u/[id]', params: { id: item.actor.id } }}><Txt kind="strong">{item.actor.displayName}</Txt></Link>{` ${t('group_created')}`}</Txt>
          <Link href={{ pathname: '/g/[id]', params: { id: item.group.id } }}><Txt kind="strong" tone="link">{item.group.name}</Txt></Link>
          {item.group.description ? <Txt tone="mutedText">{item.group.description}</Txt> : null}
          <Txt kind="small" tone="mutedText">{when(item.at)}</Txt>
        </View>
      </Row></>
  );
  return null;
}

export default function Feed() {
  const { items, next, error, busy, reload, more, drop } = useList<FeedItem>('/feed');
  const router = useRouter();
  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between' }}><Txt kind="title">{words.feed}</Txt><IconButton icon="refresh" label={t('refresh')} onPress={reload} /></Row>
      <Composer onPosted={reload} />
      <Problem error={error} retry={reload} />
      {items === null ? (error ? null : <Loading />) : items.length === 0 ? (
        <Empty title={t('feed_empty_title')} body={t('feed_empty')}><Button label={t('feed_find_people')} onPress={() => router.navigate('/search')} /></Empty>
      ) : <View>{items.map((item) => <Entry key={item.id} item={item} onGone={() => drop(item.id)} />)}</View>}
      {next ? <Button label={t('load_more')} busy={busy} onPress={more} /> : null}
    </Screen>
  );
}
