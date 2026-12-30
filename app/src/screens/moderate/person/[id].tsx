import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { StaffProfile } from '../../../lib/api.ts';
import { useBack, useLoad } from '../../../lib/data.ts';
import { useMe } from '../../../lib/session.tsx';
import { monthYear, t, when } from '../../../lib/text.ts';
import { Button, Empty, Loading, Row, Rule, Screen, space, Txt } from '../../../ui/kit.tsx';
import { atHandle, BanButton, Mark, PictureNote, ProfileLink, RemoveSheet, roleName, RolePicker, sentence } from '../../../ui/moderation.tsx';
import { Avatar, Banner, BotMark } from '../../../ui/people.tsx';

export default function PersonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useMe();
  const { data: p, error, reload } = useLoad<StaffProfile>(`/mod/users/${id}`);
  const back = useBack('/moderate');
  const [removing, setRemoving] = useState<'avatar' | 'banner' | null>(null);
  if (me.role === 'member' || error) return <Screen><Empty title={t('not_found_title')} body={t('not_found')} /></Screen>;
  if (!p) return <Screen><Loading /></Screen>;
  const allowed = p.id !== me.id && (p.role === 'member' || me.role === 'admin');
  return (
    <Screen>
      <Row><Button kind="quiet" icon="arrow-back" label={t('back')} onPress={back} /></Row>
      <Banner id={p.bannerId} />
      <Row gap={space.l} style={{ alignItems: 'flex-start' }}>
        <Avatar person={p} size={64} />
        <View style={{ flex: 1 }}>
          <Row style={{ flexWrap: 'wrap' }}><Txt kind="title"><ProfileLink id={p.id} linked={p.hasProfile}>{p.displayName}</ProfileLink></Txt>{p.bot ? <BotMark /> : null}</Row>
          <Txt tone="mutedText">{`@${p.handle} \u00b7 ${roleName(p.role)}`}</Txt>
          <Txt kind="small" tone="mutedText">{t('joined', { date: monthYear(p.joinedAt) })}</Txt>
          {p.banned ? <Mark>{t('banned_mark')}</Mark> : null}
        </View>
      </Row>
      {p.bio ? <Txt selectable>{p.bio}</Txt> : null}
      {p.preservedAt ? <View role="status"><Mark>{t('preserved_mark', { date: when(p.preservedAt) })}</Mark><Txt>{t('preserved_note')}</Txt></View> : null}
      {p.reports ? <Txt>{t('report_counts', p.reports)}</Txt> : null}
      <Row style={{ flexWrap: 'wrap' }}>
        <BanButton person={p} onDone={reload} />
        {allowed && p.avatarId ? <Button icon="delete-outline" label={t('remove_picture')} onPress={() => setRemoving('avatar')} /> : null}
        {allowed && p.bannerId ? <Button icon="delete-outline" label={t('banner_remove')} onPress={() => setRemoving('banner')} /> : null}
      </Row>
      {[['photo_title_theirs', p.avatarId], ['banner_title', p.bannerId]].map(([title, picture]) => picture ? <View key={picture} style={{ gap: space.s }}><Txt kind="heading">{t(title as 'banner_title')}</Txt><PictureNote id={picture} onPreserved={reload} /></View> : null)}
      <RolePicker person={p} onDone={reload} />
      <Rule />
      <View style={{ gap: space.m }}>
        <Txt kind="heading">{t('ban_history')}</Txt>
        {p.bans.length === 0 ? <Txt tone="mutedText">{t('no_bans')}</Txt> : p.bans.map((b) => (
          <View key={b.at}>
            <Txt kind="strong">{b.reason}</Txt>{b.internalNote ? <Txt>{b.internalNote}</Txt> : null}
            <Txt kind="small" tone="mutedText">{sentence('ban_by', 'by', <ProfileLink id={b.byId} linked={b.byHasProfile}>{atHandle(b.by)}</ProfileLink>, { date: when(b.at) })}{b.liftedAt ? ` \u00b7 ${t('ban_lifted', { date: when(b.liftedAt) })}` : ''}</Txt>
          </View>
        ))}
      </View>
      {removing ? <RemoveSheet path={`/mod/users/${id}/${removing}/remove`} onClose={() => setRemoving(null)} onDone={() => { setRemoving(null); void reload(); }} /> : null}
    </Screen>
  );
}
