import { Link } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import pack from '@site-pack';
import { api, type Flag, type LogEntry, type ReportSummary, type SiteInvite, type StaffPerson } from '../../lib/api.ts';
import { useAction, useList, useLoad } from '../../lib/data.ts';
import { useMe } from '../../lib/session.tsx';
import { t, when } from '../../lib/text.ts';
import { defaultMessages, type MessageKey } from '../../../../packs/messages.ts';
import { Button, Choice, Dropdown, Empty, Field, Icon, Loading, Problem, Row, Rule, Screen, Segments, space, Txt } from '../../ui/kit.tsx';
import { atHandle, CopyButton, Mark, ProfileLink, reasonName, roleName, sentence, targetName } from '../../ui/moderation.tsx';
import { Avatar } from '../../ui/people.tsx';

type Tab = 'reports' | 'people' | 'invites' | 'team' | 'flags' | 'log';

export default function Moderation() {
  const me = useMe();
  const [tab, setTab] = useState<Tab>('reports');
  if (me.role === 'member') return <Screen><Empty title={t('not_found_title')} body={t('not_found')} /></Screen>;
  return (
    <Screen>
      <Txt kind="title">{t('nav_moderate')}</Txt>
      <Segments label={t('nav_moderate')} value={tab} onChange={setTab} options={[['reports', t('mod_reports')], ['people', t('mod_people')], ...(pack.settings.inviteOnly ? [['invites', t('mod_invites')] as ['invites', string]] : []), ['team', t('mod_team')], ...(me.role === 'admin' && pack.flags.length ? [['flags', t('mod_flags')] as ['flags', string]] : []), ['log', t('mod_log')]]} />
      {tab === 'reports' ? <Reports /> : tab === 'people' ? <People /> : tab === 'invites' ? <Invites /> : tab === 'team' ? <Team /> : tab === 'flags' ? <Flags /> : <Log />}
    </Screen>
  );
}

function Reports() {
  const [status, setStatus] = useState<ReportSummary['status']>('open');
  const { items, next, busy, error, more, reload } = useList<ReportSummary>(`/mod/reports?status=${status}`);
  const { data: check } = useLoad<{ on: boolean; waiting: number; stalled: boolean }>('/mod/checks');
  return (
    <View style={{ gap: space.l }}>
      {check?.on && check.stalled ? <View role="status"><Txt tone="danger">{t('auto_check_stalled', { n: check.waiting })}</Txt></View> : null}
      <Dropdown label={t('show')} value={status} onChange={setStatus} options={(['open', 'actioned', 'dismissed'] as const).map((s) => [s, t(`status_${s}`)])} />
      <Problem error={error} retry={reload} />
      {items === null ? (error ? null : <Loading />) : items.length === 0 ? <Txt tone="mutedText">{t(status === 'open' ? 'reports_empty' : 'reports_none')}</Txt> : (
        <View>
          {items.map((r) => (
            <View key={r.id}>
              <Link href={{ pathname: '/moderate/report/[id]', params: { id: r.id } }} asChild>
                <Pressable role="link" style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingTop: space.m, paddingBottom: r.about ? space.xs : space.m }}>
                  <View style={{ flex: 1 }}>
                    <Txt kind="strong" tone={r.sealed ? 'danger' : 'text'}>{r.sealed ? t('sealed_title') : reasonName(r.reason)}</Txt>
                    <Txt kind="small" tone="mutedText">{`${targetName(r.targetType)} \u00b7 ${when(r.createdAt)}`}</Txt>
                    {r.times > 1 ? <Txt kind="small" tone="danger" style={{ fontWeight: '700' }}>{t('reported_times', { n: r.times })}</Txt> : null}
                  </View>
                  <Icon name="chevron-right" tone="mutedText" />
                </Pressable>
              </Link>
              {/* Beside the report's link, not in it: a link can't hold another. */}
              {r.about ? <Txt kind="small" tone="mutedText" style={{ paddingBottom: space.m }}>{sentence('report_about', 'name', <ProfileLink id={r.about.id} linked={r.about.hasProfile}>{r.about.displayName || r.about.id.slice(0, 8)}</ProfileLink>)}</Txt> : null}
              <Rule />
            </View>
          ))}
        </View>
      )}
      {next ? <Button label={t('load_more')} busy={busy} onPress={more} /> : null}
    </View>
  );
}

function PeopleRows({ path }: { path: string }) {
  const { items, next, busy, error, more, reload } = useList<StaffPerson>(path);
  return (
    <View>
      <Problem error={error} retry={reload} />
      {items === null ? (error ? null : <Loading />) : items.length === 0 ? <Txt tone="mutedText">{t('search_none')}</Txt> : items.map((p) => (
        <View key={p.id}>
          <Link href={{ pathname: '/moderate/person/[id]', params: { id: p.id } }} asChild>
            <Pressable role="link" style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m }}>
              <Avatar person={p} />
              <View style={{ flex: 1 }}>
                <Txt kind="strong">{p.displayName}</Txt>
                <Txt kind="small" tone="mutedText">{`@${p.handle}${p.role === 'member' ? '' : ` \u00b7 ${roleName(p.role)}`}`}</Txt>
              </View>
              {p.banned ? <Mark>{t('banned_mark')}</Mark> : null}
              <Icon name="chevron-right" tone="mutedText" />
            </Pressable>
          </Link><Rule />
        </View>
      ))}
      {next ? <Button label={t('load_more')} busy={busy} onPress={more} /> : null}
    </View>
  );
}

function People() {
  const [query, setQuery] = useState('');
  const [wanted, setWanted] = useState('');
  const [show, setShow] = useState<'all' | 'banned'>('all');
  useEffect(() => { const timer = setTimeout(() => setWanted(query.trim().replace(/^@/, '')), 250); return () => clearTimeout(timer); }, [query]);
  const path = `/mod/users?query=${encodeURIComponent(wanted)}${show === 'banned' ? '&show=banned' : ''}`;
  return (
    <View style={{ gap: space.l }}>
      <Field label={t('mod_search')} value={query} onChangeText={setQuery} autoCapitalize="none" autoCorrect={false} maxLength={60} />
      <Dropdown label={t('show')} value={show} onChange={setShow} options={[['all', t('filter_everyone')], ['banned', t('filter_banned')]]} />
      <PeopleRows key={path} path={path} />
    </View>
  );
}

const Team = () => <View style={{ gap: space.l }}><Txt tone="mutedText">{t('team_note')}</Txt><PeopleRows path="/mod/users?show=staff" /></View>;

/** Feature flags, for admins. The pack says what each one is; the server says which are on. */
function Flags() {
  const { items, error, reload } = useList<Flag>('/admin/flags');
  const act = useAction();
  const flip = (f: Flag) => { if (!act.busy) void act.run(async () => { await api('PUT', `/admin/flags/${f.id}`, { on: !f.on }); await reload(); }); };
  return (
    <View style={{ gap: space.l }}>
      <Txt tone="mutedText">{t('flags_about')}</Txt>
      <Problem error={act.error ?? error} retry={error ? reload : undefined} />
      {items === null ? (error ? null : <Loading />) : items.map((f) => {
        const is = pack.flags.find((p) => p.id === f.id);
        return is ? <View key={f.id}><Choice kind="checkbox" label={is.label} on={f.on} onPress={() => flip(f)} /><Txt kind="small" tone="mutedText">{is.about}</Txt></View> : null;
      })}
    </View>
  );
}

function Invites() {
  const { items, next, busy, error, more, reload } = useList<SiteInvite>('/invites');
  const [code, setCode] = useState<string | null>(null);
  const act = useAction();
  const create = async () => { if (await act.run(async () => setCode((await api<{ code: string }>('POST', '/invites')).code))) await reload(); };
  return (
    <View style={{ gap: space.l }}>
      <Row><Button kind="primary" icon="add" label={t('invite_new')} busy={act.busy} onPress={create} /></Row>
      {code ? (
        <View role="status" style={{ gap: space.s }}>
          <Txt>{t('invite_once', { days: pack.settings.inviteValidDays })}</Txt>
          <Txt kind="heading" selectable id="invite-code">{code}</Txt>
          <Row><CopyButton key={code} text={code} /></Row>
        </View>
      ) : null}
      <Problem error={act.error ?? error} retry={error ? reload : undefined} />
      {items === null ? (error ? null : <Loading />) : items.map((i) => (
        <View key={i.id}>
          <Row style={{ paddingVertical: space.m, flexWrap: 'wrap' }}>
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 180 }}>
              <Txt kind="strong">{i.status === 'used' ? t('invite_used', { name: i.usedBy ?? '\u2026' }) : t(`invite_${i.status}`)}</Txt>
              <Txt kind="small" tone="mutedText">{i.createdBy ? t('invite_from', { date: when(i.createdAt), by: i.createdBy }) : t('invite_from_setup', { date: when(i.createdAt) })}</Txt>
            </View>
            {i.status === 'open' ? <Button label={t('invite_cancel')} disabled={act.busy} onPress={async () => { if (await act.run(() => api('DELETE', `/invites/${i.id}`))) await reload(); }} /> : null}
          </Row><Rule />
        </View>
      ))}
      {next ? <Button label={t('load_more')} busy={busy} onPress={more} /> : null}
    </View>
  );
}

function Log() {
  const { items, next, busy, error, more, reload } = useList<LogEntry>('/mod/log');
  const says = (l: LogEntry) => sentence((`log_${l.action}` in defaultMessages ? `log_${l.action}` : 'log_other') as MessageKey, 'who',
    <ProfileLink id={l.targetId ?? ''} linked={l.targetHasProfile}>{atHandle(l.targetHandle)}</ProfileLink>);
  return (
    <View>
      <Problem error={error} retry={reload} />
      {items === null ? (error ? null : <Loading />) : items.length === 0 ? <Txt tone="mutedText">{t('reports_none')}</Txt> : items.map((l) => (
        <View key={l.id}>
          <View style={{ paddingVertical: space.m }}>
            <Txt><Txt kind="strong"><ProfileLink id={l.actorId} linked={l.actorHasProfile}>{atHandle(l.actorHandle)}</ProfileLink></Txt> {says(l)}</Txt>
            {l.reason ? <Txt>{l.reason}</Txt> : null}
            <Txt kind="small" tone="mutedText">{new Date(l.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</Txt>
          </View><Rule />
        </View>
      ))}
      {next ? <Button label={t('load_more')} busy={busy} onPress={more} /> : null}
    </View>
  );
}
