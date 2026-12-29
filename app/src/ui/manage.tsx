// Members, and the tools for the people who run a group or circle.
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { api, type Group, type JoinMode, type Page, type Person } from '../lib/api.ts';
import { useAction, useList } from '../lib/data.ts';
import { useMe } from '../lib/session.tsx';
import { useDark, useLook } from '../lib/look.tsx';
import { t, words } from '../lib/text.ts';
import { joinModes } from './groups.tsx';
import { Button, Confirm, Dropdown, Field, IconButton, Loading, Problem, Row, Rule, Sheet, space, Txt, useColors } from './kit.tsx';
import { kindWords } from './lists.tsx';
import { PersonRow } from './people.tsx';
import { PhotoSheet } from './photo.tsx';

type Member = Person & { role: 'member' | 'moderator' | 'owner' };

export function Members({ group, reload }: { group: Group; reload: () => Promise<void> }) {
  const me = useMe();
  const list = useList<Member>(`/groups/${group.id}/members`);
  const [open, setOpen] = useState<{ what: 'menu' | 'ban' | 'owner'; who: Member } | null>(null);
  const [reason, setReason] = useState('');
  const { busy, error, run, clear } = useAction();
  const w = kindWords(group.kind);
  const title = { owner: group.ownerTitle || w.owner, moderator: group.moderatorTitle || w.moderator, member: '' };
  const close = () => { setOpen(null); setReason(''); clear(); };
  const act = async (work: () => Promise<unknown>) => { if (await run(async () => { await work(); await Promise.all([list.reload(), reload()]); })) close(); };
  const role = (who: Member, to: Member['role']) => act(() => api('PATCH', `/groups/${group.id}/members/${who.id}`, { role: to }));
  const canManage = (m: Member) => m.id !== me.id && m.role !== 'owner' && (group.yourRole === 'owner' || (group.yourRole === 'moderator' && m.role === 'member'));
  return (
    <View>
      <Problem error={list.error} retry={list.reload} />
      {list.items === null ? (list.error ? null : <Loading />) : list.items.map((m) => (
        <View key={m.id}>
          <PersonRow person={m} note={`@${m.handle}${title[m.role] ? ` \u00b7 ${title[m.role]}` : ''}`}>
            {canManage(m) ? <IconButton icon="more-horiz" label={t('more_actions')} onPress={() => setOpen({ what: 'menu', who: m })} /> : null}
          </PersonRow><Rule />
        </View>
      ))}
      {list.next ? <Button label={t('load_more')} busy={list.busy} onPress={list.more} /> : null}
      {open?.what === 'menu' ? (
        <Sheet title={open.who.displayName} onClose={close}>
          {group.yourRole === 'owner' ? <>
            <Button label={t(open.who.role === 'moderator' ? 'make_member' : 'make_moderator')} busy={busy} onPress={() => role(open.who, open.who.role === 'moderator' ? 'member' : 'moderator')} />
            <Button label={t('make_owner')} onPress={() => setOpen({ what: 'owner', who: open.who })} /></> : null}
          <Button icon="block" label={t('ban')} onPress={() => setOpen({ what: 'ban', who: open.who })} />
          <Problem error={error} /><Button kind="quiet" label={t('cancel')} onPress={close} />
        </Sheet>
      ) : null}
      {open?.what === 'owner' ? <Confirm title={t('make_owner_title', { name: open.who.displayName })} body={t('make_owner_body')} action={t('make_owner')} busy={busy} error={error} onClose={close} onYes={() => role(open.who, 'owner')} /> : null}
      {open?.what === 'ban' ? (
        <Sheet title={t('ban_title', { name: open.who.displayName })} onClose={close}>
          <Txt>{t('ban_body')}</Txt><Field label={t('ban_reason')} value={reason} onChangeText={setReason} multiline maxLength={1000} /><Problem error={error} />
          <Row style={{ justifyContent: 'flex-end' }}><Button label={t('cancel')} onPress={close} />
            <Button kind="danger" icon="block" label={t('ban')} disabled={!reason.trim()} busy={busy} onPress={() => act(() => api('PUT', `/groups/${group.id}/bans/${open.who.id}`, { reason }))} /></Row>
        </Sheet>
      ) : null}
    </View>
  );
}

export function Manage({ group, reload }: { group: Group; reload: () => Promise<void> }) {
  const circle = group.kind === 'circle';
  return (
    <View style={{ gap: space.xl }}>
      {circle ? <><Waiting group={group} what="requests" /><Invite group={group} /></> : null}
      {group.yourRole === 'owner' ? <SetBanner group={group} reload={reload} /> : null}
      {group.yourRole === 'owner' ? <Details group={group} reload={reload} /> : null}
      <Waiting group={group} what="bans" />
      {group.yourRole === 'owner' ? <Remove group={group} /> : null}
    </View>
  );
}

/** People asking to join, invited, or banned: the same list with different buttons. */
function Waiting({ group, what, version }: { group: Group; what: 'requests' | 'invites' | 'bans'; version?: number }) {
  const { items, next, busy, error, more, reload, drop } = useList<Person & { note?: string; reason?: string }>(`/groups/${group.id}/${what}`);
  const act = useAction();
  useEffect(() => { if (version) void reload(); }, [version, reload]);
  const change = async (method: 'PUT' | 'DELETE', id: string) => { if (await act.run(() => api(method, `/groups/${group.id}/${what}/${id}`))) drop(id); };
  return (
    <View>
      <Txt kind="heading">{t(({ requests: 'join_requests', invites: 'pending_invites', bans: 'group_bans' } as const)[what])}</Txt>
      <Problem error={error ?? act.error} retry={error ? reload : undefined} />
      {items === null ? (error ? null : <Loading />) : items.length === 0 ? <Txt tone="mutedText">{t('list_empty')}</Txt> : items.map((p) => (
        <View key={p.id}>
          <PersonRow person={p} note={p.note || p.reason || undefined}>
            {what === 'requests' ? <><Button kind="primary" label={t('accept')} disabled={act.busy} onPress={() => change('PUT', p.id)} /><Button label={t('decline')} disabled={act.busy} onPress={() => change('DELETE', p.id)} /></>
              : <Button label={t(what === 'invites' ? 'withdraw' : 'lift_ban')} disabled={act.busy} onPress={() => change('DELETE', p.id)} />}
          </PersonRow><Rule />
        </View>
      ))}
      {next ? <Button label={t('load_more')} busy={busy} onPress={more} /> : null}
    </View>
  );
}

function Invite({ group }: { group: Group }) {
  const me = useMe();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Person[]>([]);
  const [sent, setSent] = useState<string[]>([]);
  const { busy, error, run } = useAction();
  const wanted = query.trim().replace(/^@/, '').slice(0, 60);
  useEffect(() => {
    setFound([]);
    if (!wanted) return;
    let current = true;
    const timer = setTimeout(() => { api<Page<Person>>('GET', `/users?query=${encodeURIComponent(wanted)}`).then((r) => { if (current) setFound(r.items.filter((p) => p.id !== me.id).slice(0, 6)); }, () => {}); }, 250);
    return () => { current = false; clearTimeout(timer); };
  }, [wanted, me.id]);
  return (
    <View style={{ gap: space.m }}>
      <Field label={t('invite_people')} hint={t('search_hint')} value={query} onChangeText={setQuery} autoCapitalize="none" autoCorrect={false} />
      <Problem error={error} />
      {found.map((p) => (
        <PersonRow key={p.id} person={p}>
          <Button label={t(sent.includes(p.id) ? 'invited' : 'invite')} disabled={busy || sent.includes(p.id)} onPress={async () => { if (await run(() => api('PUT', `/groups/${group.id}/invites/${p.id}`))) setSent([...sent, p.id]); }} />
        </PersonRow>
      ))}
      <Waiting group={group} what="invites" version={sent.length} />
    </View>
  );
}

function SetBanner({ group, reload }: { group: Group; reload: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  return (
    <Row>
      <Button icon="panorama" label={t(group.bannerId ? 'banner_change' : 'banner_add')} onPress={() => setOpen(true)} />
      {open ? <PhotoSheet kind="banner" path={`/groups/${group.id}/banner`} current={group.bannerId} onSaved={reload} onClose={() => setOpen(false)} /> : null}
    </Row>
  );
}

function Details({ group, reload }: { group: Group; reload: () => Promise<void> }) {
  const circle = group.kind === 'circle';
  const c = useColors();
  const dark = useDark();
  const look = useLook();
  const w = kindWords(group.kind);
  const [f, setF] = useState({
    name: group.name, description: group.description, joinMode: group.joinMode, rules: group.rules ?? '', welcome: group.welcome ?? '',
    accent: group.accent ?? '', ownerTitle: group.ownerTitle ?? '', moderatorTitle: group.moderatorTitle ?? '',
  });
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  const set = (change: Partial<typeof f>) => { setF({ ...f, ...change }); setSaved(false); };
  const save = async () => {
    const { name, description, ...settings } = f;
    if (await run(async () => {
      await api('PATCH', `/groups/${group.id}`, { name, description });
      if (circle) await api('PATCH', `/circles/${group.id}/settings`, settings);
      await reload();
    })) setSaved(true);
  };
  return (
    <View style={{ gap: space.l }}>
      <Field label={t('name')} value={f.name} onChangeText={(name) => set({ name })} maxLength={80} />
      <Field label={t('description')} value={f.description} onChangeText={(description) => set({ description })} multiline maxLength={2000} />
      {circle ? (
        <>
          <View style={{ gap: space.xs }}><Dropdown label={t('join_mode')} value={f.joinMode} onChange={(joinMode: JoinMode) => set({ joinMode })} options={joinModes} /><Txt kind="small" tone="mutedText">{t(`mode_${f.joinMode}_hint`)}</Txt></View>
          <Field label={t('rules')} hint={t('rules_note')} value={f.rules} onChangeText={(rules) => set({ rules })} multiline maxLength={2000} />
          <Field label={t('welcome_message')} hint={t('welcome_hint')} value={f.welcome} onChangeText={(welcome) => set({ welcome })} multiline maxLength={1000} />
          <Row gap={space.m}><Dropdown label={t('accent')} value={f.accent} onChange={(accent) => set({ accent })} options={look.accents.map((a) => [a.id, a.label])} />
            <View aria-hidden style={{ width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: look.accents.find((a) => a.id === f.accent)?.[dark ? 'dark' : 'light'] }} /></Row>
          <Field label={t('owner_title')} hint={t('title_hint', { default: w.owner })} value={f.ownerTitle} onChangeText={(ownerTitle) => set({ ownerTitle })} maxLength={30} />
          <Field label={t('moderator_title')} hint={t('title_hint', { default: w.moderator })} value={f.moderatorTitle} onChangeText={(moderatorTitle) => set({ moderatorTitle })} maxLength={30} />
        </>
      ) : null}
      <Problem error={error} />
      <Row><Button kind="primary" label={t('save')} disabled={!f.name.trim()} busy={busy} onPress={save} />{saved ? <Txt tone="mutedText" aria-live="polite">{t('saved')}</Txt> : null}</Row>
    </View>
  );
}

function Remove({ group }: { group: Group }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <Row>
      <Button icon="delete-outline" label={t('delete_group', kindWords(group.kind))} onPress={() => setOpen(true)} />
      {open ? <Confirm title={t('delete_group_title', { name: group.name })} body={t('delete_group_body')} action={t('delete')} busy={busy} error={error} onClose={() => setOpen(false)}
        onYes={async () => { if (await run(() => api('DELETE', `/groups/${group.id}`))) router.replace(group.kind === 'circle' ? '/circles' : '/groups'); }} /> : null}
    </Row>
  );
}
