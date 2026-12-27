// Lists that more than one screen shows.
import { Link } from 'expo-router';
import { Pressable, View } from 'react-native';
import { api, type Group, type Kind, type Person, type Post } from '../lib/api.ts';
import { useAction, useList } from '../lib/data.ts';
import { t, words } from '../lib/text.ts';
import { Button, Icon, Loading, Problem, Row, Rule, space, Txt } from './kit.tsx';
import { PersonRow } from './people.tsx';
import { Composer, PostView } from './post.tsx';

/** The site's own words for a group or a circle. */
export const kindWords = (kind: Kind) => kind === 'circle'
  ? { kind: words.circle, kinds: words.circles, owner: words.circleOwner, moderator: words.circleModerator }
  : { kind: words.group, kinds: words.groups, owner: words.groupOwner, moderator: words.groupModerator };

export function PostsBy({ path, empty, group }: { path: string; empty: string; group?: Group }) {
  const { items, next, error, busy, more, reload, drop } = useList<Post>(path);
  return (
    <View style={{ gap: space.l }}>
      {group ? <Composer group={group} onPosted={reload} /> : null}
      <Problem error={error} retry={reload} />
      {items === null ? (error ? null : <Loading />) : items.length === 0 ? <Txt tone="mutedText">{empty}</Txt>
        : <View>{items.map((p) => <View key={p.id}><Rule /><PostView post={p} onGone={() => drop(p.id)} /></View>)}</View>}
      {next ? <Button label={t('load_more')} busy={busy} onPress={more} /> : null}
    </View>
  );
}

export function GroupRow({ group }: { group: Group }) {
  const circle = group.kind === 'circle';
  return (
    <Link href={{ pathname: '/g/[id]', params: { id: group.id } }} asChild>
      <Pressable role="link" style={{ flexDirection: 'row', gap: space.m, paddingVertical: space.m, alignItems: 'center' }}>
        <View style={{ width: 40, alignItems: 'center' }}><Icon name={circle ? 'local-fire-department' : 'groups'} tone={circle ? 'circle' : 'link'} size={28} /></View>
        <View style={{ flex: 1 }}>
          <Txt kind="strong">{group.name}</Txt>
          {circle ? <Txt kind="small" tone="mutedText">{t(`mode_${group.joinMode}`)}</Txt> : null}
          {group.description ? <Txt kind="small" tone="mutedText" numberOfLines={2}>{group.description}</Txt> : null}
        </View>
      </Pressable>
    </Link>
  );
}

export type PeopleTab = 'friend-requests' | 'friends' | 'following' | 'followers';
export function PeopleList({ tab, onChange }: { tab: PeopleTab; onChange: () => void }) {
  const { items, next, error, busy, more, reload, drop } = useList<Person & { direction?: 'sent' | 'received' }>(`/me/${tab}`);
  const act = useAction();
  const change = async (method: 'PUT' | 'DELETE', path: string, id: string) => { if (await act.run(() => api(method, path))) { drop(id); onChange(); } };
  return (
    <View style={{ gap: space.m }}>
      {tab === 'followers' ? <Txt kind="small" tone="mutedText">{t('followers_private')}</Txt> : null}
      <Problem error={error ?? act.error} retry={error ? reload : undefined} />
      {items === null ? (error ? null : <Loading />) : items.length === 0 ? <Txt tone="mutedText">{t(tab === 'friend-requests' ? 'requests_empty' : 'list_empty')}</Txt> : (
        <View>
          {items.map((p) => (
            <View key={p.id}>
              <PersonRow person={p} note={p.direction === 'received' ? t('requested_you') : p.direction === 'sent' ? t('request_waiting') : undefined}>
                {p.direction === 'received' ? <><Button kind="primary" label={t('accept')} disabled={act.busy} onPress={() => change('PUT', `/users/${p.id}/friend`, p.id)} /><Button label={t('decline')} disabled={act.busy} onPress={() => change('DELETE', `/users/${p.id}/friend`, p.id)} /></> : null}
                {p.direction === 'sent' ? <Button label={t('cancel_request')} disabled={act.busy} onPress={() => change('DELETE', `/users/${p.id}/friend`, p.id)} /> : null}
                {tab === 'followers' ? <Button label={t('remove_follower')} disabled={act.busy} onPress={() => change('DELETE', `/me/followers/${p.id}`, p.id)} /> : null}
              </PersonRow>
              <Rule />
            </View>
          ))}
        </View>
      )}
      {next ? <Button label={t('load_more')} busy={busy} onPress={more} /> : null}
    </View>
  );
}
