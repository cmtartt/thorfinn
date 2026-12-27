// The Groups and Circles tabs, which share everything but their wording and invitations.
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { api, type Group, type JoinMode, type Kind, type Person } from '../lib/api.ts';
import { useAction, useList } from '../lib/data.ts';
import { useSession } from '../lib/session.tsx';
import { t } from '../lib/text.ts';
import { Button, Dropdown, Field, Loading, Problem, Row, Rule, Screen, Sheet, space, Txt } from './kit.tsx';
import { GroupRow, kindWords } from './lists.tsx';

export function GroupsTab({ kind }: { kind: Kind }) {
  const w = kindWords(kind);
  const mine = useList<Group>(`/groups?kind=${kind}&mine=1`);
  const all = useList<Group>(`/groups?kind=${kind}`);
  const [creating, setCreating] = useState(false);
  const others = all.items?.filter((g) => g.status === 'none' || g.status === 'requested') ?? null;
  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}><Txt kind="title">{w.kinds}</Txt><Button kind="primary" icon="add" label={t('new_kind', w)} onPress={() => setCreating(true)} /></Row>
      {kind === 'circle' ? <Invitations onAnswer={() => { void mine.reload(); void all.reload(); }} /> : null}
      <Problem error={mine.error ?? all.error} retry={() => { void mine.reload(); void all.reload(); }} />
      <View>
        <Txt kind="heading">{t('yours')}</Txt>
        {mine.items === null ? (mine.error ? null : <Loading />) : mine.items.length === 0 ? <Txt tone="mutedText">{t('none_yours', w)}</Txt> : mine.items.map((g) => <View key={g.id}><GroupRow group={g} /><Rule /></View>)}
        {mine.next ? <Button label={t('load_more')} busy={mine.busy} onPress={mine.more} /> : null}
      </View>
      <View>
        <Txt kind="heading">{t('discover')}</Txt>
        {others === null ? (all.error ? null : <Loading />) : others.length === 0 ? <Txt tone="mutedText">{t('none_discover')}</Txt> : others.map((g) => <View key={g.id}><GroupRow group={g} /><Rule /></View>)}
        {all.next ? <Button label={t('load_more')} busy={all.busy} onPress={all.more} /> : null}
      </View>
      {creating ? <Create kind={kind} onClose={() => setCreating(false)} /> : null}
    </Screen>
  );
}

export const joinModes = (['invite', 'approval', 'open'] as const).map((m): [JoinMode, string] => [m, t(`mode_${m}`)]);

function Create({ kind, onClose }: { kind: Kind; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [joinMode, setMode] = useState<JoinMode>('invite');
  const { busy, error, run } = useAction();
  const create = () => run(async () => {
    const made = await api<Group>('POST', kind === 'circle' ? '/circles' : '/groups', { name, description, ...(kind === 'circle' ? { joinMode } : {}) });
    onClose();
    router.push({ pathname: '/g/[id]', params: { id: made.id } });
  });
  return (
    <Sheet title={t('new_kind', kindWords(kind))} onClose={onClose}>
      <Field label={t('name')} value={name} onChangeText={setName} maxLength={80} />
      <Field label={t('description')} value={description} onChangeText={setDescription} multiline maxLength={2000} />
      {kind === 'circle' ? <View style={{ gap: space.xs }}><Dropdown label={t('join_mode')} value={joinMode} onChange={setMode} options={joinModes} /><Txt kind="small" tone="mutedText">{t(`mode_${joinMode}_hint`)}</Txt></View> : null}
      <Problem error={error} />
      <Row style={{ justifyContent: 'flex-end' }}><Button label={t('cancel')} onPress={onClose} /><Button kind="primary" label={t('create')} disabled={!name.trim()} busy={busy} onPress={create} /></Row>
    </Sheet>
  );
}

function Invitations({ onAnswer }: { onAnswer: () => void }) {
  const { items, drop } = useList<{ id: string; group: Group; invitedBy: Person | null }>('/me/group-invites');
  const { quietRefresh } = useSession();
  const { busy, error, run } = useAction();
  const answer = async (id: string, yes: boolean) => {
    if (await run(() => (yes ? api('PUT', `/groups/${id}/membership`) : api('DELETE', `/me/group-invites/${id}`)))) { drop(id); quietRefresh(); onAnswer(); }
  };
  if (!items?.length) return null;
  return (
    <View>
      <Txt kind="heading">{t('invitations')}</Txt><Problem error={error} />
      {items.map(({ id, group, invitedBy }) => (
        <View key={id} style={{ paddingBottom: space.m }}>
          <GroupRow group={group} />
          {invitedBy ? <Txt kind="small" tone="mutedText">{t('invited_by', { name: invitedBy.displayName })}</Txt> : null}
          <Row style={{ paddingVertical: space.s }}><Button kind="primary" label={t('accept')} disabled={busy} onPress={() => answer(id, true)} /><Button label={t('decline')} disabled={busy} onPress={() => answer(id, false)} /></Row>
          <Rule />
        </View>
      ))}
    </View>
  );
}
