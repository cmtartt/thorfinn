import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { Post } from '../lib/api.ts';
import { onHome, useList } from '../lib/data.ts';
import { useMe } from '../lib/session.tsx';
import { t, words } from '../lib/text.ts';
import { Button, Empty, IconButton, Loading, Problem, Row, Rule, Screen, Segments, space, Txt, useWide } from '../ui/kit.tsx';
import { Composer, PostView } from '../ui/post.tsx';

type Feed = 'following' | 'firehose';

export default function Home() {
  // Always opens on the people you follow. Coming back from a post keeps your place; the menu starts over.
  const [view, setView] = useState<Feed>('following');
  const [round, setRound] = useState(0); // a new number loads the list afresh
  const wide = useWide();
  const me = useMe();
  const router = useRouter();
  const again = () => setRound((n) => n + 1);
  useEffect(() => onHome(() => setView('following')), []);
  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between' }}><Txt kind="title">{words.feed}</Txt><Row gap={0}>
        {wide ? null : <IconButton icon="mail-outline" label={t('nav_messages')} count={me.waiting.messages} onPress={() => router.navigate('/messages')} />}
        {wide ? null : <IconButton icon="notifications-none" label={t('nav_notifications')} count={me.waiting.notifications} onPress={() => router.navigate('/notifications')} />}
        <IconButton icon="refresh" label={t('refresh')} onPress={again} />
      </Row></Row>
      <Composer onPosted={again} />
      <Segments label={t('feed_views')} value={view} onChange={setView} options={[['following', words.following], ['firehose', t('firehose')]]} />
      <Posts key={view} view={view} round={round} onFirehose={() => setView('firehose')} />
    </Screen>
  );
}

function Posts({ view, round, onFirehose }: { view: Feed; round: number; onFirehose: () => void }) {
  const { items, next, error, busy, reload, more, drop } = useList<Post>(`/feed?view=${view}`);
  const router = useRouter();
  const [seen, setSeen] = useState(round);
  useEffect(() => { if (round !== seen) { setSeen(round); void reload(); } }, [round, seen, reload]);
  return (
    <View style={{ gap: space.l }}>
      {items === null ? <Problem error={error} retry={reload} /> : null}
      {items === null ? (error ? null : <Loading />) : items.length > 0 ? <View>{items.map((p, i) => <View key={p.id}>{i ? <Rule /> : null}<PostView post={p} onGone={() => drop(p.id)} /></View>)}</View>
        : view === 'firehose' ? <Empty title={t('feed_empty_title')} body={t('firehose_empty')} /> : (
          <Empty title={t('feed_empty_title')} body={t('feed_empty')}>
            <Row style={{ flexWrap: 'wrap' }}><Button kind="primary" icon="search" label={t('feed_find_people')} onPress={() => router.navigate('/search')} /><Button label={t('feed_try_firehose')} onPress={onFirehose} /></Row>
          </Empty>
        )}
      {items ? <Problem error={error} /> : null /* down here, next to the button that was pressed */}
      {next ? <Button label={t('load_more')} busy={busy} onPress={more} /> : null}
    </View>
  );
}
