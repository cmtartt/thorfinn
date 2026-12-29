// Pieces the moderation screens share.
import { Link } from 'expo-router';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Image, Platform, View } from 'react-native';
import pack from '@site-pack';
import type { MessageKey } from '../../../packs/messages.ts';
import { api, loadPicture, type Role, type StaffPerson, type Target } from '../lib/api.ts';
import { useAction } from '../lib/data.ts';
import { useMe } from '../lib/session.tsx';
import { t, words } from '../lib/text.ts';
import { Button, Choice, Confirm, Dropdown, Field, Problem, Row, Sheet, space, Txt, useColors } from './kit.tsx';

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
