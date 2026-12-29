import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useMe, useSession } from '../lib/session.tsx';
import { monthYear, t, words } from '../lib/text.ts';
import { Button, Row, Screen, Segments, space, Txt } from '../ui/kit.tsx';
import { PeopleList, PostsBy, type PeopleTab } from '../ui/lists.tsx';
import { Avatar, Banner } from '../ui/people.tsx';
import { PhotoSheet } from '../ui/photo.tsx';

export default function You() {
  const me = useMe();
  const { quietRefresh, refresh } = useSession();
  const router = useRouter();
  const [tab, setTab] = useState<PeopleTab | 'posts'>('posts');
  const [photo, setPhoto] = useState<'avatar' | 'banner' | null>(null);
  const waiting = me.waiting.friendRequests;
  return (
    <Screen>
      <Banner id={me.bannerId} />
      <Row gap={space.l} style={{ alignItems: 'flex-start' }}>
        <Avatar person={me} size={72} />
        <View style={{ flex: 1 }}>
          <Txt kind="title">{me.displayName}</Txt>
          <Txt tone="mutedText">{`@${me.handle}`}</Txt>
          <Txt kind="small" tone="mutedText">{t('joined', { date: monthYear(me.joinedAt) })}</Txt>
        </View>
      </Row>
      {me.bio ? <Txt>{me.bio}</Txt> : null}
      <Row style={{ flexWrap: 'wrap' }}>
        <Button icon="photo-camera" label={t(me.avatarId ? 'photo_change' : 'photo_add')} onPress={() => setPhoto('avatar')} />
        <Button icon="panorama" label={t(me.bannerId ? 'banner_change' : 'banner_add')} onPress={() => setPhoto('banner')} />
        {me.role !== 'member' ? <Button icon="gavel" label={me.waiting.reports ? `${t('nav_moderate')} (${me.waiting.reports})` : t('nav_moderate')} onPress={() => router.navigate('/moderate')} /> : null}
        <Button icon="edit" label={t('edit_profile')} onPress={() => router.navigate('/settings')} />
      </Row>
      <Segments label={t('nav_you')} value={tab} onChange={setTab} options={[
        ['posts', words.posts], ['friend-requests', waiting ? t('people_requests_n', { n: waiting }) : t('people_requests')],
        ['friends', words.friends], ['following', words.following], ['followers', words.followers],
      ]} />
      {tab === 'posts' ? <PostsBy path={`/users/${me.id}/posts`} empty={t('no_posts')} /> : <PeopleList key={tab} tab={tab} onChange={quietRefresh} />}
      {photo ? <PhotoSheet kind={photo} path={`/me/${photo}`} current={photo === 'avatar' ? me.avatarId : me.bannerId} preview={photo === 'avatar' ? <Avatar person={me} size={120} /> : undefined} onSaved={refresh} onClose={() => setPhoto(null)} /> : null}
    </Screen>
  );
}
