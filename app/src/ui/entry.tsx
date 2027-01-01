// What people see before they are in: welcome, joining, bans and outages.
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import pack from '@site-pack';
import { api, setTestToken, TEST_SIGN_IN } from '../lib/api.ts';
import { useAction } from '../lib/data.ts';
import { useSession } from '../lib/session.tsx';
import { privacyVersion } from '../../../packs/privacy.ts';
import { t } from '../lib/text.ts';
import { REAL_SIGN_IN } from '../lib/cognito.ts';
import { Appearance } from './appearance.tsx';
import { Button, Choice, Field, Icon, Logo, Problem, Row, Rule, Screen, space, Txt } from './kit.tsx';
import { OutsideWords } from './post.tsx';
import { SignIn } from './sign-in.tsx';

function Guideline({ rule }: { rule: (typeof pack.content.guidelines)[number] }) {
  if (typeof rule === 'string') return <Txt>{rule}</Txt>;
  const { text, link } = rule;
  const at = text.indexOf(link.words);
  return <Txt>{text.slice(0, at)}<OutsideWords url={link.url}>{link.words}</OutsideWords>{text.slice(at + link.words.length)}</Txt>;
}

export const Guidelines = () => (
  <View style={{ gap: space.m }}>
    <Txt kind="heading">{t('guidelines_title')}</Txt>
    <View role="list" style={{ gap: space.m }}>
      {pack.content.guidelines.map((g, i) => <View key={i} role="listitem"><Guideline rule={g} /></View>)}
    </View>
  </View>
);

// Kept while the page is open, so someone who confirms before giving an email isn't asked twice.
let confirmedNote: string | null = null;
export const currentNote = privacyVersion(pack.content.privacyNote);
export function usePrivacy() {
  const [confirmed, set] = useState(confirmedNote === currentNote);
  return { confirmed, confirm: () => { confirmedNote = currentNote; set(true); }, reopen: () => { confirmedNote = null; set(false); } };
}
/** The whole note, with the button at the very end of it. */
export const PrivacyStep = ({ onConfirm, children, intro = t('privacy_first'), busy = false }: { onConfirm: () => void; children?: ReactNode; intro?: string; busy?: boolean }) => (
  <View style={{ gap: space.l }}>
    <Txt kind="title">{t('privacy_title')}</Txt>
    <Txt>{intro}</Txt>
    <Txt selectable>{pack.content.privacyNote}</Txt>
    <Row style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>{children}<Button kind="primary" icon="check" label={t('privacy_confirm')} busy={busy} onPress={onConfirm} /></Row>
  </View>
);

export function Welcome() {
  const { refresh, session } = useSession();
  const [name, setName] = useState('');
  const { busy, run } = useAction();
  const enter = () => run(async () => { setTestToken(name.trim()); await refresh(); });
  return (
    <Screen narrow>
      <View style={{ gap: space.m, paddingTop: space.xxl }}><Logo size={96} /><Txt kind="title">{pack.identity.name}</Txt><Txt>{pack.content.welcome}</Txt></View>
      {session.state === 'signed_out' && session.deleted ? <Txt aria-live="polite">{t('account_was_deleted')}</Txt> : null}
      {TEST_SIGN_IN ? (
        <View style={{ gap: space.m }}>
          <Field label={t('test_sign_in_name')} hint={t('test_sign_in_hint')} value={name} onChangeText={setName} autoCapitalize="none" onSubmitEditing={enter} />
          <Button kind="primary" label={t('sign_in')} disabled={!/^\w+$/.test(name.trim())} busy={busy} onPress={enter} />
        </View>
      ) : REAL_SIGN_IN ? <SignIn /> : <Txt tone="mutedText">{t('sign_in_unavailable')}</Txt>}
      <Rule /><Guidelines />
    </Screen>
  );
}

export function Join() {
  const privacy = usePrivacy();
  const { refresh, signOut } = useSession();
  const [handle, setHandle] = useState('');
  const [displayName, setName] = useState('');
  const [inviteCode, setCode] = useState('');
  const [age, setAge] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const { busy, error, run } = useAction();
  const invited = pack.settings.inviteOnly;
  const ready = /^\w{3,30}$/.test(handle) && displayName.trim() && (!invited || inviteCode.trim()) && age && agreed;
  const join = () => run(async () => {
    await api('POST', '/signup', { handle, displayName, confirmsMinimumAge: true, confirmsPrivacy: currentNote, ...(invited ? { inviteCode: inviteCode.trim() } : {}) });
    await refresh();
  });
  if (!privacy.confirmed) return <Screen narrow><PrivacyStep onConfirm={privacy.confirm}><Button kind="quiet" label={t('sign_out')} onPress={signOut} /></PrivacyStep></Screen>;
  return (
    <Screen narrow key="form">
      <Txt kind="title">{t('join_title', { site: pack.identity.name })}</Txt>
      {invited ? <><Txt>{t('join_intro')}</Txt><Field label={t('invite_code')} value={inviteCode} onChangeText={setCode} autoCapitalize="none" autoCorrect={false} /></> : null}
      <Field label={t('handle')} hint={t('handle_hint')} value={handle} onChangeText={(v) => setHandle(v.replace(/\W/g, ''))} autoCapitalize="none" autoCorrect={false} maxLength={30} />
      <Field label={t('display_name')} hint={t('display_name_hint')} value={displayName} onChangeText={setName} maxLength={60} />
      <Appearance note={t('appearance_note_joining')} />
      <Guidelines />
      <Row style={{ flexWrap: 'wrap' }}><Icon name="check" tone="mutedText" /><Txt tone="mutedText">{t('privacy_confirmed')}</Txt><Button kind="quiet" label={t('privacy_read_again')} onPress={privacy.reopen} /></Row>
      <View>
        <Choice kind="checkbox" label={t('confirm_guidelines')} on={agreed} onPress={() => setAgreed(!agreed)} />
        <Choice kind="checkbox" label={t('confirm_age', { age: pack.settings.minimumAge })} on={age} onPress={() => setAge(!age)} />
      </View>
      <Problem error={error} />
      <Row style={{ justifyContent: 'space-between' }}><Button kind="quiet" label={t('sign_out')} onPress={signOut} /><Button kind="primary" label={t('join_action')} disabled={!ready} busy={busy} onPress={join} /></Row>
    </Screen>
  );
}

/** Members see this once after the note changes, before anything else. */
export function PrivacyChanged() {
  const { refresh, signOut } = useSession();
  const { busy, error, run } = useAction();
  const confirm = () => run(async () => { await api('POST', '/me/privacy', { confirmsPrivacy: currentNote }); await refresh(); });
  return (
    <Screen narrow>
      <PrivacyStep intro={t('privacy_new')} busy={busy} onConfirm={confirm}><Button kind="quiet" label={t('sign_out')} onPress={signOut} /></PrivacyStep>
      <Problem error={error} />
      <Rule /><Txt>{t('privacy_no')}</Txt><DeleteAccount />
    </Screen>
  );
}

export function Banned() {
  const { session, signOut } = useSession();
  if (session.state !== 'banned') return null;
  return (
    <Screen narrow>
      <Txt kind="title">{t('banned_title')}</Txt>
      <View><Txt kind="strong">{t('banned_reason')}</Txt><Txt>{session.reason}</Txt></View>
      <Txt>{t('banned_appeal', { contact: session.appealTo })}</Txt>
      <Row><Button label={t('sign_out')} onPress={signOut} /></Row>
      <Rule /><DeleteAccount />
    </Screen>
  );
}
export function Offline() {
  const { refresh } = useSession();
  return <Screen narrow><Txt>{t('error_offline')}</Txt><Row><Button label={t('try_again')} onPress={refresh} /></Row></Screen>;
}

export function DeleteAccount({ handle }: { handle?: string }) {
  const { signOut } = useSession();
  const [typed, setTyped] = useState('');
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useAction();
  const matches = handle ? typed.trim().replace(/^@/, '').toLowerCase() === handle.toLowerCase() : typed.trim().length > 2;
  return (
    <View style={{ gap: space.m, alignItems: 'stretch' }}>
      <Txt kind="heading">{t('delete_account')}</Txt><Txt>{t('delete_account_body')}</Txt>
      {open ? (
        <>
          <Field label={t('delete_account_confirm')} value={typed} onChangeText={setTyped} autoCapitalize="none" autoCorrect={false} />
          <Problem error={error} />
          <Row><Button label={t('cancel')} onPress={() => setOpen(false)} />
            <Button kind="danger" label={t('delete_account')} disabled={!matches} busy={busy} onPress={async () => { if (await run(() => api('DELETE', '/me'))) await signOut(); }} /></Row>
        </>
      ) : <Row><Button label={t('delete_account')} onPress={() => setOpen(true)} /></Row>}
    </View>
  );
}
