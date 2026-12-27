import { useState } from 'react';
import { View } from 'react-native';
import pack from '@site-pack';
import { api, type Person } from '../lib/api.ts';
import { useAction, useList } from '../lib/data.ts';
import { SIZES, themeChoices, useAppearance, type TextSize } from '../lib/look.tsx';
import { useMe, useSession } from '../lib/session.tsx';
import { t } from '../lib/text.ts';
import { DeleteAccount, Guidelines } from '../ui/entry.tsx';
import { Button, Dropdown, Field, Loading, Problem, Row, Rule, Screen, space, Txt } from '../ui/kit.tsx';
import { PersonRow } from '../ui/people.tsx';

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
      <Appearance /><Rule />
      <View style={{ gap: space.l }}>
        <Txt kind="heading">{t('edit_profile')}</Txt>
        <Field label={t('display_name')} value={displayName} onChangeText={(v) => { setName(v); setSaved(false); }} maxLength={60} />
        <Field label={t('bio')} value={bio} onChangeText={(v) => { setBio(v); setSaved(false); }} multiline maxLength={pack.settings.limits.bio} />
        <Problem error={error} />
        <Row><Button kind="primary" label={t('save')} disabled={!displayName.trim()} busy={busy} onPress={save} />{saved ? <Txt tone="mutedText" aria-live="polite">{t('saved')}</Txt> : null}</Row>
      </View>
      <Rule /><Hidden kind="block" /><Rule /><Hidden kind="mute" /><Rule /><Guidelines /><Rule />
      <View style={{ gap: space.s }}><Txt kind="heading">{t('privacy_title')}</Txt><Txt>{pack.content.privacyNote}</Txt></View>
      <Rule /><Row><Button icon="logout" label={t('sign_out')} onPress={signOut} /></Row>
      <Rule /><DeleteAccount handle={me.handle} />
    </Screen>
  );
}

/** Theme, light or dark, and text size. Each change shows at once. */
function Appearance() {
  const { theme, mode, size, choose } = useAppearance();
  return (
    <View style={{ gap: space.m }}>
      <Txt kind="heading">{t('appearance')}</Txt>
      {themeChoices.length > 1 ? <Dropdown label={t('theme')} value={theme} onChange={(v) => choose({ theme: v })} options={themeChoices} /> : null}
      <Dropdown label={t('mode')} value={mode} onChange={(v) => choose({ mode: v })} options={[['auto', t('mode_auto')], ['light', t('mode_light')], ['dark', t('mode_dark')]]} />
      <Dropdown label={t('text_size')} value={size} onChange={(v) => choose({ size: v })} options={(Object.keys(SIZES) as TextSize[]).map((s) => [s, t(`size_${s}`)])} />
      <Txt kind="small" tone="mutedText">{t('appearance_note')}</Txt>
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
