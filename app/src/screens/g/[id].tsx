import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { api, type Group } from '../../lib/api.ts';
import { useAction, useBack, useLoad } from '../../lib/data.ts';
import { useSession } from '../../lib/session.tsx';
import { useDark, useLook } from '../../lib/look.tsx';
import { t, words } from '../../lib/text.ts';
import { Button, Confirm, Empty, Field, IconButton, Loading, Problem, Row, Screen, Segments, Sheet, space, Txt, useColors } from '../../ui/kit.tsx';
import { kindWords, PostsBy } from '../../ui/lists.tsx';
import { Manage, Members } from '../../ui/manage.tsx';
import { Banner, ReportSheet } from '../../ui/people.tsx';

const WEEK = 7 * 86_400_000;

export default function GroupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: group, error, reload } = useLoad<Group>(`/groups/${id}`);
  const [tab, setTab] = useState<'posts' | 'members' | 'about' | 'manage'>('posts');
  const back = useBack('/');
  const c = useColors();
  const dark = useDark();
  const look = useLook();
  if (error) return <Screen><Empty title={t('not_found_title')} body={t('not_found')} /></Screen>;
  if (!group) return <Screen><Loading /></Screen>;
  const inside = group.status === 'member';
  const staff = group.yourRole === 'owner' || group.yourRole === 'moderator';
  const accent = look.accents.find((a) => a.id === group.accent);
  const color = accent ? accent[dark ? 'dark' : 'light'] : c.link;
  const isNew = inside && group.welcome && Date.now() - new Date(group.joinedAt!).getTime() < WEEK;
  return (
    <Screen>
      <Row><Button kind="quiet" icon="arrow-back" label={t('back')} onPress={back} /></Row>
      <Banner id={group.bannerId} />
      <View style={{ borderRadius: look.cornerRadius * 2, overflow: 'hidden', borderWidth: 1, borderColor: c.border, backgroundColor: c.surface }}>
        <View style={{ height: 12, backgroundColor: color }} />
        <View style={{ padding: space.l, gap: space.m }}>
          <View>
            <Txt kind="small" tone="mutedText">{group.kind === 'circle' ? `${kindWords('circle').kind} \u00b7 ${t(`mode_${group.joinMode}`)}` : kindWords('group').kind}</Txt>
            <Txt kind="title">{group.name}</Txt>
          </View>
          {group.description ? <Txt>{group.description}</Txt> : null}
          <Membership group={group} reload={reload} />
        </View>
      </View>
      {isNew ? <View role="note" style={{ gap: space.xs, padding: space.l, borderRadius: look.cornerRadius, backgroundColor: c.surface, borderWidth: 1, borderColor: color }}><Txt>{group.welcome}</Txt></View> : null}
      {!inside ? <Txt tone="mutedText">{t('members_only')}</Txt> : (
        <>
          <Segments label={group.name} value={tab} onChange={setTab} options={[['posts', words.posts], ['members', words.members], ['about', t('tab_about')], ...(staff ? [['manage', t('tab_manage')] as ['manage', string]] : [])]} />
          {tab === 'posts' ? <PostsBy path={`/groups/${id}/posts`} empty={t('no_posts')} group={group} /> : null}
          {tab === 'members' ? <Members group={group} reload={reload} /> : null}
          {tab === 'about' ? <View style={{ gap: space.m }}><Txt kind="heading">{t('rules')}</Txt><Txt>{group.rules || t('no_rules')}</Txt>{group.rules ? <Txt kind="small" tone="mutedText">{t('rules_note')}</Txt> : null}</View> : null}
          {tab === 'manage' && staff ? <Manage group={group} reload={reload} /> : null}
        </>
      )}
    </Screen>
  );
}

function Membership({ group, reload }: { group: Group; reload: () => Promise<void> }) {
  const [open, setOpen] = useState<'ask' | 'menu' | 'leave' | 'report' | null>(null);
  const [note, setNote] = useState('');
  const router = useRouter();
  const { quietRefresh } = useSession();
  const { busy, error, run, clear } = useAction();
  const close = () => { setOpen(null); clear(); };
  const path = `/groups/${group.id}/membership`;
  const go = async (work: () => Promise<unknown>) => { if (await run(async () => { await work(); await reload(); })) { setOpen(null); quietRefresh(); } };
  const join = () => go(() => api('PUT', path, { note }));
  return (
    <>
      {group.status === 'invited' ? <Txt kind="strong">{t('invited_you')}</Txt> : null}
      {group.status === 'requested' ? <Txt tone="mutedText">{t('asked')}</Txt> : null}
      <Row style={{ flexWrap: 'wrap' }}>
        {group.status === 'invited' ? <><Button kind="primary" label={t('accept')} busy={busy} onPress={join} />
          <Button label={t('decline')} disabled={busy} onPress={async () => { if (await run(() => api('DELETE', `/me/group-invites/${group.id}`))) { quietRefresh(); router.replace('/circles'); } }} /></> : null}
        {group.status === 'none' ? (group.joinMode === 'approval' ? <Button kind="primary" label={t('ask_to_join')} onPress={() => setOpen('ask')} /> : <Button kind="primary" label={t('join')} busy={busy} onPress={join} />) : null}
        {group.status === 'requested' ? <Button label={t('cancel_request')} busy={busy} onPress={() => go(() => api('DELETE', path))} /> : null}
        <IconButton icon="more-horiz" label={t('more_actions')} onPress={() => setOpen('menu')} />
      </Row>
      {open ? null : <Problem error={error} />}
      {open === 'ask' ? (
        <Sheet title={t('ask_title', { name: group.name })} onClose={close}>
          <Field label={t('ask_note')} value={note} onChangeText={setNote} multiline maxLength={300} /><Problem error={error} />
          <Row style={{ justifyContent: 'flex-end' }}><Button label={t('cancel')} onPress={close} /><Button kind="primary" label={t('ask_send')} busy={busy} onPress={join} /></Row>
        </Sheet>
      ) : null}
      {open === 'menu' ? (
        <Sheet title={group.name} onClose={close}>
          <Button icon="outlined-flag" label={words.report} onPress={() => setOpen('report')} />
          {group.status === 'member' ? <Button icon="logout" label={t('leave')} onPress={() => setOpen('leave')} /> : null}
          <Button kind="quiet" label={t('cancel')} onPress={close} />
        </Sheet>
      ) : null}
      {open === 'leave' ? <Confirm title={t('leave_title', { name: group.name })} body={t('leave_body')} action={t('leave')} busy={busy} error={error} onClose={close}
        onYes={async () => { if (await run(() => api('DELETE', path))) router.replace(group.kind === 'circle' ? '/circles' : '/groups'); }} /> : null}
      {open === 'report' ? <ReportSheet type="group" id={group.id} onClose={close} /> : null}
    </>
  );
}
