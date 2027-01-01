import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { api, type Profile } from '../../lib/api.ts';
import { useAction, useLoad } from '../../lib/data.ts';
import { monthYear, t, words } from '../../lib/text.ts';
import { Button, Confirm, Empty, Icon, IconButton, Loading, Problem, Row, Screen, Sheet, space, Txt } from '../../ui/kit.tsx';
import { Avatar, Banner, BotMark, ReportSheet } from '../../ui/people.tsx';
import { useMe } from '../../lib/session.tsx';
import { PostsBy } from '../../ui/lists.tsx';

export default function ProfileScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return useMe().id === id ? <Redirect href="/you" /> : <Someone id={id} />;
}

function Someone({ id }: { id: string }) {
  const me = useMe();
  const router = useRouter();
  const { data: p, error, reload } = useLoad<Profile>(`/users/${id}`);
  if (error) return <Screen><Empty title={t('not_found_title')} body={t('not_found')} /></Screen>;
  if (!p) return <Screen><Loading /></Screen>;
  return (
    <Screen>
      <Banner id={p.bannerId} />
      <Row gap={space.l} style={{ alignItems: 'flex-start' }}>
        <Avatar person={p} size={64} />
        <View style={{ flex: 1 }}>
          <Row style={{ flexWrap: 'wrap' }}><Txt kind="title">{p.displayName}</Txt>{p.bot ? <BotMark /> : null}</Row>
          <Txt tone="mutedText">{`@${p.handle}${p.relationship?.followsYou ? ` \u00b7 ${t('follows_you')}` : ''}`}</Txt>
          <Txt kind="small" tone="mutedText">{t('joined', { date: monthYear(p.joinedAt) })}</Txt>
        </View>
      </Row>
      {p.bio ? <Txt selectable>{p.bio}</Txt> : null}
      {me.role !== 'member' ? <Row><Button icon="gavel" label={t('moderate_person')} onPress={() => router.push({ pathname: '/moderate/person/[id]', params: { id } })} /></Row> : null}
      {p.relationship ? <Relationship p={p} reload={reload} /> : null}
      <Txt kind="heading">{words.posts}</Txt><PostsBy path={`/users/${id}/posts`} empty={t('no_posts')} />
    </Screen>
  );
}

function Relationship({ p, reload }: { p: Profile; reload: () => Promise<void> }) {
  const r = p.relationship!;
  const router = useRouter();
  const [open, setOpen] = useState<'menu' | 'report' | 'block' | 'unfriend' | null>(null);
  const { busy, error, run, clear } = useAction();
  const close = () => { setOpen(null); clear(); };
  const change = async (method: 'PUT' | 'DELETE', what: string) => {
    if (await run(async () => { await api(method, `/users/${p.id}/${what}`); await reload(); })) setOpen(null);
  };
  return (
    <View style={{ gap: space.m }}>
      {r.friendship === 'request_received' ? <Txt kind="strong">{t('requested_you')}</Txt> : null}
      <Row style={{ flexWrap: 'wrap' }}>
        {r.friendship === 'request_received' ? (
          <><Button kind="primary" label={t('accept')} disabled={busy} onPress={() => change('PUT', 'friend')} /><Button label={t('decline')} disabled={busy} onPress={() => change('DELETE', 'friend')} /></>
        ) : null}
        <Button kind={r.following || r.friendship === 'request_received' ? 'plain' : 'primary'} icon={r.following ? 'check' : 'add'} label={r.following ? words.following : words.follow} pressed={r.following}
          disabled={busy} onPress={() => change(r.following ? 'DELETE' : 'PUT', 'follow')} />
        {r.friendship === 'none' && !p.bot ? <Button icon="person-add-alt" label={t('add_friend')} disabled={busy} onPress={() => change('PUT', 'friend')} /> : null}
        {r.friendship === 'request_sent' ? <Button label={t('cancel_request')} disabled={busy} onPress={() => change('DELETE', 'friend')} /> : null}
        {r.friendship === 'friends' && !p.bot ? <Button kind="primary" icon="mail-outline" label={t('chat_open')} onPress={() => router.push({ pathname: '/messages/[id]', params: { id: p.id } })} /> : null}
        {r.friendship === 'friends' ? <Button icon="people" label={words.friends} onPress={() => setOpen('unfriend')} /> : null}
        <IconButton icon="more-horiz" label={t('more_actions')} onPress={() => setOpen('menu')} />
      </Row>
      {r.muted ? <Row><Icon name="volume-off" tone="mutedText" /><Txt tone="mutedText" style={{ flex: 1 }}>{t('muted_note')}</Txt></Row> : null}
      {open ? null : <Problem error={error} />}
      {open === 'menu' ? (
        <Sheet title={p.displayName} onClose={close}>
          <Button icon={r.muted ? 'volume-up' : 'volume-off'} label={r.muted ? t('unmute') : words.mute} busy={busy} onPress={() => change(r.muted ? 'DELETE' : 'PUT', 'mute')} />
          <Button icon="block" label={words.block} onPress={() => setOpen('block')} />
          <Button icon="outlined-flag" label={words.report} onPress={() => setOpen('report')} />
          <Problem error={error} /><Button kind="quiet" label={t('cancel')} onPress={close} />
        </Sheet>
      ) : null}
      {open === 'report' ? <ReportSheet type="user" id={p.id} onClose={close} /> : null}
      {open === 'unfriend' ? <Confirm title={t('unfriend_title', { name: p.displayName })} body={t('unfriend_body')} action={t('unfriend')} busy={busy} error={error} onClose={close} onYes={() => change('DELETE', 'friend')} /> : null}
      {open === 'block' ? <Confirm title={t('block_title', { name: p.displayName })} body={t('block_body')} action={words.block} busy={busy} error={error} onClose={close}
        onYes={async () => { if (await run(() => api('PUT', `/users/${p.id}/block`))) { setOpen(null); router.replace('/'); } }} /> : null}
    </View>
  );
}
