// Pieces the moderation screens share.
import { Link } from 'expo-router';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Image, Platform, View } from 'react-native';
import pack from '@site-pack';
import type { MessageKey } from '../../../packs/messages.ts';
import { api, loadPicture, type PictureCheck, type Role, type StaffPerson, type Target } from '../lib/api.ts';
import { useAction, useLoad } from '../lib/data.ts';
import { useMe } from '../lib/session.tsx';
import { t, when, words } from '../lib/text.ts';
import { Button, Choice, Confirm, Dropdown, Field, Problem, Row, Sheet, space, Txt, useColors, useRadius } from './kit.tsx';

export const targetName = (type: Target) => t(`target_${type}`);
export const reasonName = (id: string) => pack.content.reportReasons.find((r) => r.id === id)?.label ?? id;
export const roleName = (role: Role) => ({ member: words.member, moderator: words.siteModerator, admin: words.siteAdmin })[role];

/** A name inside a sentence or heading, linked to the person's profile when the viewer can open it. */
export function ProfileLink({ id, linked, children }: { id: string; linked: boolean; children: string }) {
  const c = useColors();
  return linked ? <Link href={{ pathname: '/u/[id]', params: { id } }} style={{ color: c.link, textDecorationLine: 'underline' }}>{children}</Link> : children;
}
export const atHandle = (handle: string | null) => handle ? `@${handle}` : t('log_someone');
/** Like `t`, for a sentence with something other than text in place of {slot}. */
export function sentence(key: MessageKey, slot: string, piece: ReactNode, values: Record<string, string> = {}): ReactNode {
  return t(key, { ...values, [slot]: '\u0000' }).split('\u0000').map((part, i) => <Fragment key={i}>{i ? piece : null}{part}</Fragment>);
}

/** Removing anything as site staff needs a rule, which the person is told, and a reason, which only goes in the log. */
export function RemoveSheet({ path, rule: suggested, onClose, onDone }: { path: string; rule?: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [rule, setRule] = useState(suggested);
  const { busy, error, run } = useAction();
  return (
    <Sheet title={t('remove_title')} onClose={onClose}>
      <Txt>{t('remove_body')}</Txt>
      <View role="radiogroup" aria-label={t('remove_rule')}>
        <Txt kind="strong">{t('remove_rule')}</Txt>
        {pack.content.reportReasons.map((r) => <Choice key={r.id} kind="radio" label={r.label} on={rule === r.id} onPress={() => setRule(r.id)} />)}
      </View>
      <Field label={t('remove_reason')} hint={t('remove_reason_hint')} value={reason} onChangeText={setReason} multiline maxLength={1000} />
      <Problem error={error} />
      <Row style={{ justifyContent: 'flex-end' }}><Button label={t('cancel')} onPress={onClose} />
        <Button kind="danger" icon="delete-outline" label={t('delete')} disabled={!reason.trim() || !rule} busy={busy} onPress={async () => { if (await run(() => api('POST', path, { reason, rule }))) onDone(); }} /></Row>
    </Sheet>
  );
}

/** Ban, or lift a ban. Hidden where the viewer couldn't use it. */
export function BanButton({ person, onDone }: { person: Pick<StaffPerson, 'id' | 'displayName' | 'role' | 'banned'>; onDone: () => void }) {
  const me = useMe();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const { busy, error, run, clear } = useAction();
  if (person.id === me.id || (person.role !== 'member' && me.role !== 'admin')) return null;
  const path = `/mod/users/${person.id}/ban`;
  const close = () => { setOpen(false); clear(); };
  const act = async (work: () => Promise<unknown>) => { if (await run(work)) { setOpen(false); setReason(''); setNote(''); onDone(); } };
  return (
    <>
      <Button icon={person.banned ? 'lock-open' : 'block'} label={t(person.banned ? 'site_unban' : 'site_ban')} onPress={() => setOpen(true)} />
      {open && person.banned ? <Confirm title={t('site_unban_title', { name: person.displayName })} body={t('site_unban_body')} action={t('site_unban')} busy={busy} error={error} onClose={close} onYes={() => act(() => api('DELETE', path))} /> : null}
      {open && !person.banned ? (
        <Sheet title={t('site_ban_title', { name: person.displayName })} onClose={close}>
          <Txt>{t('site_ban_body')}</Txt>
          <Field label={t('site_ban_reason')} value={reason} onChangeText={setReason} multiline maxLength={1000} />
          <Field label={t('site_ban_note')} value={note} onChangeText={setNote} multiline maxLength={2000} />
          <Problem error={error} />
          <Row style={{ justifyContent: 'flex-end' }}><Button label={t('cancel')} onPress={close} />
            <Button kind="danger" icon="block" label={t('ban')} disabled={!reason.trim()} busy={busy} onPress={() => act(() => api('PUT', path, { reason, internalNote: note }))} /></Row>
        </Sheet>
      ) : null}
    </>
  );
}

/** For admins: change someone's role, after saying what it means. */
export function RolePicker({ person, onDone }: { person: StaffPerson; onDone: () => void }) {
  const me = useMe();
  const [to, setTo] = useState<Role | null>(null);
  const { busy, error, run, clear } = useAction();
  if (me.role !== 'admin' || person.id === me.id || person.banned || person.bot) return null;
  const close = () => { setTo(null); clear(); };
  return (
    <>
      <Dropdown label={t('role')} value={person.role} onChange={(r) => { if (r !== person.role) setTo(r); }} options={(['member', 'moderator', 'admin'] as const).map((r) => [r, roleName(r)])} />
      {to ? <Confirm title={t('role_change_title', { name: person.displayName })} body={t(`role_${to}_body`)} action={t('role_change_action')} busy={busy} error={error} onClose={close}
        onYes={async () => { if (await run(() => api('PATCH', `/admin/users/${person.id}/role`, { role: to }))) { setTo(null); onDone(); } }} /> : null}
    </>
  );
}

const did = { nothing: 'pic_nothing', queued: 'pic_queued', hidden: 'pic_hid', sealed: 'pic_hid' } as const;
/** Goes under any picture a moderator is looking at: what the automatic check saw, and what to do about the worst kind. */
export function PictureNote({ id, onPreserved }: { id: string; onPreserved: () => void }) {
  const me = useMe();
  const c = useColors();
  const radius = useRadius();
  const { data: p, reload } = useLoad<PictureCheck>(`/mod/pictures/${id}`);
  const { busy, error, run } = useAction();
  if (!p) return null; // their own picture, or one that has just gone
  const { check } = p;
  const noted = check?.concerns.filter((x) => x.level !== 'none') ?? [];
  return (
    <View style={{ gap: space.s, padding: space.m, borderWidth: 1, borderColor: c.border, borderRadius: radius, backgroundColor: c.background }}>
      <Txt kind="strong">{t('pic_check')}</Txt>
      {!check ? <Txt tone="mutedText">{t('pic_none')}</Txt> : (
        <>
          {check.concerns.length === 0 ? <Txt>{t('pic_unclear')}</Txt> : noted.length === 0 ? <Txt>{t('pic_clear')}</Txt> : noted.map((x) => (
            <View key={x.id}>
              <Txt kind="strong" tone={x.level === 'high' ? 'danger' : 'text'}>{t('pic_level', { concern: x.label, level: t(`level_${x.level as 'low'}`) })}</Txt>
              {x.saw ? <Txt>{x.saw}</Txt> : null}
            </View>
          ))}
          <Txt kind="small" tone="mutedText">{`${t(did[check.did])} ${t('pic_at', { date: when(check.at) })}.`}</Txt>
          <Problem error={error} />
          <Row style={{ flexWrap: 'wrap' }}>
            <Button icon={check.wrong ? 'check' : 'thumb-down-off-alt'} label={t(check.wrong ? 'pic_wrong_done' : 'pic_wrong')} pressed={check.wrong} busy={busy}
              onPress={async () => { if (await run(() => api('PUT', `/mod/pictures/${id}/wrong`, { wrong: !check.wrong }))) await reload(); }} />
          </Row>
          <Txt kind="small" tone="mutedText">{t('pic_wrong_note')}</Txt>
        </>
      )}
      {p.hidden ? <Mark>{t('pic_is_hidden')}</Mark> : null}
      <Txt kind="small" tone="mutedText">{t(me.role === 'admin' ? 'preserve_admin' : 'preserve_ask')}</Txt>
      {me.role === 'admin' ? <Row><PreserveButton id={id} onDone={onPreserved} /></Row> : null}
    </View>
  );
}

/** For admins, and only for child sexual abuse material. */
export function PreserveButton({ id, onDone }: { id: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const { busy, error, run, clear } = useAction();
  return (
    <>
      <Button icon="lock-outline" label={t('preserve')} onPress={() => setOpen(true)} />
      {open ? (
        <Sheet title={t('preserve_title')} onClose={() => { setOpen(false); clear(); }}>
          <Txt>{t('preserve_body')}</Txt>
          <Txt kind="strong">{t('preserve_next')}</Txt>
          <Problem error={error} />
          <Row style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}><Button label={t('cancel')} onPress={() => { setOpen(false); clear(); }} />
            <Button kind="danger" icon="lock-outline" label={t('preserve')} busy={busy} onPress={async () => { if (await run(() => api('POST', `/admin/pictures/${id}/preserve`, { reason: t('preserve_ban') }))) { setOpen(false); onDone(); } }} /></Row>
        </Sheet>
      ) : null}
    </>
  );
}

export function ReportedPicture({ id, wide }: { id: string; wide?: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { let current = true; void loadPicture(id).then((u) => { if (current) setUrl(u); }); return () => { current = false; }; }, [id]);
  return url ? <Image source={{ uri: url }} alt="" style={wide ? { width: '100%', aspectRatio: 3 } : { width: 160, height: 160, borderRadius: 80 }} /> : null;
}

export function CopyButton({ text, name = 'copy_code' }: { text: string; name?: MessageKey }) {
  const [done, setDone] = useState(false);
  if (Platform.OS !== 'web') return null;
  return <Button icon={done ? 'check' : 'content-copy'} label={t(done ? 'code_copied' : name)} onPress={() => { navigator.clipboard.writeText(text).then(() => setDone(true), () => {}); }} />;
}
export const Mark = ({ children }: { children: string }) => <Txt kind="small" tone="danger" style={{ fontWeight: '700' }}>{children}</Txt>;
