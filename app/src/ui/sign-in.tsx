import { useState } from 'react';
import { View } from 'react-native';
import pack from '@site-pack';
import { cleanEmail, confirmSignUp, forgotPassword, resendCode, resetPassword, signIn, signUp } from '../lib/cognito.ts';
import { useAction } from '../lib/data.ts';
import { useSession } from '../lib/session.tsx';
import { t } from '../lib/text.ts';
import type { MessageKey } from '../../../packs/messages.ts';
import { PrivacyStep, usePrivacy } from './entry.tsx';
import { Button, Field, Problem, Row, space, Txt } from './kit.tsx';

type Step = 'in' | 'new' | 'confirm' | 'forgot' | 'reset';

/** Sign in, create a sign-in, confirm an email, or reset a password. */
export function SignIn() {
  const { refresh } = useSession();
  const privacy = usePrivacy();
  const [step, setStep] = useState<Step>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [username, setUsername] = useState('');
  const [note, setNote] = useState<MessageKey | null>(null);
  const { busy, error, run, clear } = useAction();
  const go = (next: Step, say: MessageKey | null = null) => { clear(); setNote(say); setCode(''); setStep(next); };
  const okEmail = /^\S+@\S+\.\S+$/.test(email.trim());
  const okPassword = password.length >= 12;

  const enter = () => run(async () => { await signIn(email, password); await refresh(); });
  const create = async () => { if (await run(async () => setUsername(await signUp(email, password)))) go('confirm'); };
  const confirm = async () => {
    if (!(await run(() => confirmSignUp(username, code)))) return;
    // Straight in if possible; otherwise the sign-in form, with the reason.
    if (!(await run(async () => { await signIn(email, password); await refresh(); }))) go('in', 'confirmed_sign_in');
  };
  const forgot = async () => { if (await run(() => forgotPassword(email))) { setPassword(''); go('reset'); } };
  const reset = async () => { if (await run(() => resetPassword(email, code, password))) { setPassword(''); go('in', 'password_changed'); } };

  const emailField = <Field label={t('email')} hint={step === 'new' ? t('email_hint') : undefined} value={email} onChangeText={setEmail} inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect={false} maxLength={254} />;
  const passwordField = (fresh: boolean, submit: () => void) => (
    <Field label={t(step === 'reset' ? 'new_password' : 'password')} hint={fresh ? t('password_hint') : undefined} value={password} onChangeText={setPassword}
      secureTextEntry autoComplete={fresh ? 'new-password' : 'current-password'} maxLength={256} onSubmitEditing={submit} />
  );
  const codeField = <Field label={t('code')} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, ''))} inputMode="numeric" autoComplete="one-time-code" maxLength={10} />;
  const status = <>{note ? <Txt aria-live="polite">{t(note)}</Txt> : null}<Problem error={error} /></>;
  const link = (label: MessageKey, to: Step) => <Button kind="quiet" label={t(label)} onPress={() => go(to)} />;

  return (
    <View style={{ gap: space.l }}>
      {step === 'in' ? (
        <>{emailField}{passwordField(false, enter)}{status}
          <Button kind="primary" label={t('sign_in')} disabled={!okEmail || !password} busy={busy} onPress={enter} />
          <Row style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>{link(pack.settings.inviteOnly ? 'have_invite' : 'create_account_link', 'new')}{link('forgot_password', 'forgot')}</Row></>
      ) : step === 'new' && !privacy.confirmed ? (
        <PrivacyStep onConfirm={privacy.confirm}>{link('have_account', 'in')}</PrivacyStep>
      ) : step === 'new' ? (
        <><Txt kind="heading">{t('create_title')}</Txt><Txt>{t(pack.settings.inviteOnly ? 'create_body' : 'create_body_open')}</Txt>{emailField}{passwordField(true, create)}{status}
          <Button kind="primary" label={t('continue')} disabled={!okEmail || !okPassword} busy={busy} onPress={create} /><Row>{link('have_account', 'in')}</Row></>
      ) : step === 'confirm' ? (
        <><Txt kind="heading">{t('code_title')}</Txt><Txt>{t('code_body', { email: cleanEmail(email) })}</Txt>{codeField}{status}
          <Button kind="primary" label={t('code_confirm')} disabled={code.length < 4} busy={busy} onPress={confirm} />
          <Row style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
            <Button kind="quiet" label={t('code_resend')} disabled={busy} onPress={async () => { if (await run(() => resendCode(username))) setNote('code_resent'); }} />{link('have_account', 'in')}
          </Row></>
      ) : step === 'forgot' ? (
        <><Txt kind="heading">{t('reset_title')}</Txt>{emailField}{status}
          <Button kind="primary" label={t('reset_send')} disabled={!okEmail} busy={busy} onPress={forgot} /><Row>{link('have_account', 'in')}</Row></>
      ) : (
        <><Txt kind="heading">{t('reset_title')}</Txt><Txt>{t('code_body', { email: cleanEmail(email) })}</Txt>{codeField}{passwordField(true, reset)}{status}
          <Button kind="primary" label={t('reset_save')} disabled={code.length < 4 || !okPassword} busy={busy} onPress={reset} />
          <Row style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>{link('code_resend', 'forgot')}{link('have_account', 'in')}</Row></>
      )}
    </View>
  );
}
