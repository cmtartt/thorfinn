// Settings for admins: keys that let a script use the site as them.
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { TOKEN_DAYS, TOKEN_LIFETIMES } from '../../../packs/api.ts';
import { api, type Bot, type Token } from '../lib/api.ts';
import { useAction, useList, useLoad } from '../lib/data.ts';
import { t, when } from '../lib/text.ts';
import { Button, Confirm, Dropdown, Field, Loading, Problem, Row, Rule, Sheet, space, Txt } from './kit.tsx';
import { CopyButton } from './moderation.tsx';

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export function Tokens() {
  const { items, error, reload, drop } = useList<Token>('/admin/tokens');
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [made, setMade] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Token | null>(null);
  const act = useAction();
  const close = () => { setDeleting(null); act.clear(); };
  return (
    <View style={{ gap: space.m }}>
      <Txt kind="heading">{t('tokens_title')}</Txt><Txt>{t('tokens_about')}</Txt>
      <Row style={{ flexWrap: 'wrap' }}><Button icon="add" label={t('token_new')} onPress={() => { setMade(null); setCreating(true); }} /><Button kind="quiet" icon="menu-book" label={t('api_link')} onPress={() => router.navigate('/api')} /></Row>
      {made ? (
        <View role="status" style={{ gap: space.s }}>
          <Txt kind="strong">{t('token_once')}</Txt><Txt selectable id="new-token">{made}</Txt><Row><CopyButton text={made} name="token_copy" /></Row>
        </View>
      ) : null}
      <Problem error={error} retry={reload} />
      {items === null ? (error ? null : <Loading />) : items.length === 0 ? <Txt tone="mutedText">{t('tokens_none')}</Txt> : items.map((k) => (
        <View key={k.id}>
          <Row style={{ paddingVertical: space.m, flexWrap: 'wrap' }}>
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 200 }}>
              <Txt kind="strong">{k.name}</Txt>
              <Txt kind="small" tone="mutedText">{`${k.bot ? `@${k.bot.handle} \u00b7 ` : ''}${t(k.access === 'write' ? 'token_write' : 'token_read')}`}</Txt>
              <Txt kind="small" tone={k.expired ? 'danger' : 'mutedText'}>{k.expired ? t('token_expired', { date: day(k.expiresAt) }) : t('token_dates', { expires: day(k.expiresAt), used: k.lastUsedAt ? t('token_used', { date: when(k.lastUsedAt) }) : t('token_unused') })}</Txt>
            </View>
            <Button icon="delete-outline" label={t('token_delete')} onPress={() => setDeleting(k)} />
          </Row><Rule />
        </View>
      ))}
      {creating ? <Create onClose={() => setCreating(false)} onMade={(token) => { setCreating(false); setMade(token); void reload(); }} /> : null}
      {deleting ? <Confirm title={t('token_delete_title', { name: deleting.name })} body={t('token_delete_body')} action={t('token_delete')} busy={act.busy} error={act.error} onClose={close}
        onYes={async () => { if (await act.run(() => api('DELETE', `/admin/tokens/${deleting.id}`))) { drop(deleting.id); setDeleting(null); } }} /> : null}
    </View>
  );
}

function Create({ onClose, onMade }: { onClose: () => void; onMade: (token: string) => void }) {
  const [name, setName] = useState('');
  const [access, setAccess] = useState<Token['access']>('read');
  const [days, setDays] = useState(String(TOKEN_DAYS));
  const [who, setWho] = useState('');
  const bots = (useLoad<{ items: Bot[] }>('/admin/bots').data?.items ?? []).filter((b) => b.mine);
  const { busy, error, run } = useAction();
  const create = async () => {
    let token = '';
    if (await run(async () => { token = (await api<{ token: string }>('POST', '/admin/tokens', { name, access, days: Number(days), ...(who ? { botId: who } : {}) })).token; })) onMade(token);
  };
  return (
    <Sheet title={t('token_new')} onClose={onClose}>
      <Field label={t('token_name')} value={name} onChangeText={setName} maxLength={60} />
      {bots.length ? <Dropdown label={t('token_for')} value={who} onChange={setWho} options={[['', t('token_for_you')], ...bots.map((b): [string, string] => [b.id, `@${b.handle}`])]} /> : null}
      <Dropdown label={t('token_access')} value={access} onChange={setAccess} options={[['read', t('token_read')], ['write', t('token_write')]]} />
      <Dropdown label={t('token_days')} value={days} onChange={setDays} options={TOKEN_LIFETIMES.map((n) => [String(n), t('token_days_n', { n })])} />
      <Problem error={error} />
      <Row style={{ justifyContent: 'flex-end' }}><Button label={t('cancel')} onPress={onClose} /><Button kind="primary" label={t('token_new')} disabled={!name.trim()} busy={busy} onPress={create} /></Row>
    </Sheet>
  );
}
