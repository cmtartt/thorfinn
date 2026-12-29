import { useState } from 'react';
import { View } from 'react-native';
import pack from '@site-pack';
import { api, type Person } from '../lib/api.ts';
import { useAction, useList } from '../lib/data.ts';
import { useMe, useSession } from '../lib/session.tsx';
import { t } from '../lib/text.ts';
import { Appearance } from '../ui/appearance.tsx';
import { DeleteAccount, Guidelines } from '../ui/entry.tsx';
import { Button, Choice, Field, Loading, Problem, Row, Rule, Screen, space, Txt } from '../ui/kit.tsx';
import { PersonRow } from '../ui/people.tsx';
import { Bots } from '../ui/bots.tsx';
import { Tokens } from '../ui/tokens.tsx';

export default function Settings() {
  const me = useMe();
  const { refresh, signOut } = useSession();
  const [displayName, setName] = useState(me.displayName);
  const [bio, setBio] = useState(me.bio);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  const save = async () => { setSaved(false); if (await run(async () => { await api('PATCH', '/me', { displayName, bio }); await refresh(); })) setSaved(true); };
  return (
    <Screen>
      <Txt kind="title">{t('nav_settings')}</Txt>
      <Appearance note={t('appearance_note')} /><Rule />
      <View style={{ gap: space.l }}>
        <Txt kind="heading">{t('edit_profile')}</Txt>
        <Field label={t('display_name')} value={displayName} onChangeText={(v) => { setName(v); setSaved(false); }} maxLength={60} />
        <Field label={t('bio')} value={bio} onChangeText={(v) => { setBio(v); setSaved(false); }} multiline maxLength={pack.settings.limits.bio} />
        <Problem error={error} />
        <Row><Button kind="primary" label={t('save')} disabled={!displayName.trim()} busy={busy} onPress={save} />{saved ? <Txt tone="mutedText" aria-live="polite">{t('saved')}</Txt> : null}</Row>
      </View>
      <Rule /><Notify />
      {me.role === 'admin' ? <><Rule /><Bots /><Rule /><Tokens /></> : null}
      <Rule /><Hidden kind="block" /><Rule /><Hidden kind="mute" /><Rule /><Guidelines /><Rule />
      <View style={{ gap: space.s }}><Txt kind="heading">{t('privacy_title')}</Txt><Txt>{pack.content.privacyNote}</Txt></View>
      <Rule /><Row><Button icon="logout" label={t('sign_out')} onPress={signOut} /></Row>
      <Rule /><DeleteAccount handle={me.handle} />
    </Screen>
  );
}

/** What to be told about. Moderators' decisions have no switch. */
function Notify() {
  const me = useMe();
  const { refresh } = useSession();
  const { busy, error, run } = useAction();
  const flip = (what: 'reactions' | 'comments') => { if (!busy) void run(async () => { await api('PUT', '/me/notify', { ...me.notify, [what]: !me.notify[what] }); await refresh(); }); };
  return (
    <View style={{ gap: space.s }}>
      <Txt kind="heading">{t('nav_notifications')}</Txt>
      <View>
        {pack.reactions.length ? <Choice kind="checkbox" label={t('notify_reactions')} on={me.notify.reactions} onPress={() => flip('reactions')} /> : null}
        {pack.settings.features.comments ? <Choice kind="checkbox" label={t('notify_comments')} on={me.notify.comments} onPress={() => flip('comments')} /> : null}
      </View>
      <Txt kind="small" tone="mutedText">{t('notify_always')}</Txt><Problem error={error} />
    </View>
  );
}

function Hidden({ kind }: { kind: 'block' | 'mute' }) {
  const { items, next, busy, error, more, reload, drop } = useList<Person>(`/me/${kind}s`);
  const act = useAction();
  return (
    <View style={{ gap: space.s }}>
      <Txt kind="heading">{t(kind === 'block' ? 'blocked_people' : 'muted_people')}</Txt>
      <Problem error={error ?? act.error} retry={error ? reload : undefined} />
      {items === null ? (error ? null : <Loading />) : items.length === 0 ? <Txt tone="mutedText">{t('list_empty')}</Txt> : items.map((p) => (
        <PersonRow key={p.id} person={p}>
          <Button label={t(kind === 'block' ? 'unblock' : 'unmute')} disabled={act.busy} onPress={async () => { if (await act.run(() => api('DELETE', `/users/${p.id}/${kind}`))) drop(p.id); }} />
        </PersonRow>
      ))}
      {next ? <Button label={t('load_more')} busy={busy} onPress={more} /> : null}
    </View>
  );
}
