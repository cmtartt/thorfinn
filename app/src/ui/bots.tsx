// Settings for admins: accounts that programs run.
import { useState } from 'react';
import { View } from 'react-native';
import pack from '@site-pack';
import { api, type Bot } from '../lib/api.ts';
import { useAction, useList } from '../lib/data.ts';
import { t } from '../lib/text.ts';
import { Button, Confirm, Field, Loading, Problem, Row, Rule, Sheet, space, Txt } from './kit.tsx';
import { Avatar, PersonRow } from './people.tsx';
import { PhotoSheet } from './photo.tsx';

export function Bots() {
  const { items, error, reload, drop } = useList<Bot>('/admin/bots');
  const [creating, setCreating] = useState(false);
  const [picture, setPicture] = useState<Bot | null>(null);
  const [deleting, setDeleting] = useState<Bot | null>(null);
  const act = useAction();
  const close = () => { setDeleting(null); act.clear(); };
  return (
    <View style={{ gap: space.m }}>
      <Txt kind="heading">{t('bots_title')}</Txt><Txt>{t('bots_about')}</Txt>
      <Row><Button icon="smart-toy" label={t('bot_new')} onPress={() => setCreating(true)} /></Row>
      <Problem error={error ?? (deleting ? null : act.error)} retry={error ? reload : undefined} />
      {items === null ? (error ? null : <Loading />) : items.length === 0 ? <Txt tone="mutedText">{t('bots_none')}</Txt> : items.map((b) => (
        <View key={b.id}>
          <PersonRow person={b} note={`@${b.handle} \u00b7 ${b.mine ? t('bot_yours') : b.responsible ? t('bot_theirs', { name: b.responsible.handle }) : t('bot_nobody')}`} />
          <Row style={{ flexWrap: 'wrap', paddingBottom: space.m }}>
            {b.mine ? <><Button icon="photo-camera" label={t(b.avatarId ? 'photo_change' : 'photo_add')} onPress={() => setPicture(b)} /><Button icon="delete-outline" label={t('bot_delete')} onPress={() => setDeleting(b)} /></>
              : <Button label={t('bot_take')} disabled={act.busy} onPress={async () => { if (await act.run(() => api('PUT', `/admin/bots/${b.id}/responsible`))) await reload(); }} />}
          </Row>
          <Rule />
        </View>
      ))}
      {creating ? <Create onClose={() => setCreating(false)} onMade={() => { setCreating(false); void reload(); }} /> : null}
      {picture ? <PhotoSheet kind="avatar" path={`/admin/bots/${picture.id}/avatar`} current={picture.avatarId} preview={<Avatar person={picture} size={120} />} onSaved={reload} onClose={() => setPicture(null)} /> : null}
      {deleting ? <Confirm title={t('bot_delete_title', { name: deleting.displayName })} body={t('bot_delete_body')} action={t('bot_delete')} busy={act.busy} error={act.error} onClose={close}
        onYes={async () => { if (await act.run(() => api('DELETE', `/admin/bots/${deleting.id}`))) { drop(deleting.id); setDeleting(null); } }} /> : null}
    </View>
  );
}

function Create({ onClose, onMade }: { onClose: () => void; onMade: () => void }) {
  const [handle, setHandle] = useState('');
  const [displayName, setName] = useState('');
  const [bio, setBio] = useState('');
  const { busy, error, run } = useAction();
  return (
    <Sheet title={t('bot_new')} onClose={onClose}>
      <Field label={t('handle')} value={handle} onChangeText={(v) => setHandle(v.replace(/\W/g, ''))} autoCapitalize="none" autoCorrect={false} maxLength={30} />
      <Field label={t('display_name')} value={displayName} onChangeText={setName} maxLength={60} />
      <Field label={t('bot_bio')} value={bio} onChangeText={setBio} multiline maxLength={pack.settings.limits.bio} />
      <Problem error={error} />
      <Row style={{ justifyContent: 'flex-end' }}><Button label={t('cancel')} onPress={onClose} />
        <Button kind="primary" label={t('bot_new')} disabled={handle.length < 3 || !displayName.trim()} busy={busy} onPress={async () => { if (await run(() => api('POST', '/admin/bots', { handle, displayName, bio }))) onMade(); }} /></Row>
    </Sheet>
  );
}
