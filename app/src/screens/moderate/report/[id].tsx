import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { api, type Report, type Reported } from '../../../lib/api.ts';
import { useAction, useBack, useLoad } from '../../../lib/data.ts';
import { useMe, useSession } from '../../../lib/session.tsx';
import { t, when } from '../../../lib/text.ts';
import { Button, Confirm, Empty, Loading, Problem, Row, Rule, Screen, space, Txt, useColors, useRadius } from '../../../ui/kit.tsx';
import { BanButton, Mark, PictureNote, PreserveButton, reasonName, RemoveSheet, ReportedPicture, targetName } from '../../../ui/moderation.tsx';
import { PersonRow } from '../../../ui/people.tsx';

export default function ReportScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useMe();
  const { data: r, error, reload } = useLoad<Report>(`/mod/reports/${id}`);
  const back = useBack('/moderate');
  const router = useRouter();
  const { quietRefresh } = useSession();
  const [removing, setRemoving] = useState<string | null>(null);
  const [did, setDid] = useState(false);
  const act = useAction();
  if (me.role === 'member' || error) return <Screen><Empty title={t('not_found_title')} body={t('not_found')} /></Screen>;
  if (!r) return <Screen><Loading /></Screen>;
  const what = targetName(r.targetType);
  const done = () => { setRemoving(null); setDid(true); void reload(); };
  const close = async (status: 'actioned' | 'dismissed') => { if (await act.run(() => api('PATCH', `/mod/reports/${id}`, { status }))) { quietRefresh(); router.replace('/moderate'); } };
  const standing = r.aboutStanding;
  // Only admins act on other staff.
  const allowed = !standing || standing.role === 'member' || me.role === 'admin';
  if (r.sealed) return <Sealed r={r} act={act} back={back} close={close} reload={reload} />;
  const flagged = typeof r.content.pictureId === 'string' ? r.content.pictureId : null;
  const banner = typeof r.content.bannerId === 'string' ? r.content.bannerId : null;
  const picture = typeof r.content.avatarId === 'string' ? r.content.avatarId : null;
  return (
    <Screen>
      <Row><Button kind="quiet" icon="arrow-back" label={t('back')} onPress={back} /></Row>
      <View><Txt kind="title">{reasonName(r.reason)}</Txt><Txt tone="mutedText">{`${t('report_heading', { what: what.toLowerCase() })} \u00b7 ${when(r.createdAt)}`}</Txt></View>
      <Content r={r} picture={picture} banner={banner} flagged={flagged} onPreserved={reload} />
      {r.about ? (
        <View>
          <PersonRow person={r.about} linked={r.about.hasProfile} note={standing?.deleted ? t('deleted_mark') : undefined}>
            {standing?.banned ? <Mark>{t('banned_mark')}</Mark> : null}
            {standing && !standing.deleted ? <Button label={t('moderate_person')} onPress={() => router.push({ pathname: '/moderate/person/[id]', params: { id: r.about!.id } })} /> : null}
          </PersonRow>
        </View>
      ) : null}
      {allowed ? (
        <Row style={{ flexWrap: 'wrap' }}>
          {flagged && r.stillThere ? <Button icon="delete-outline" label={t('remove_picture')} onPress={() => setRemoving(`/mod/pictures/${flagged}/remove`)} /> : null}
          {r.targetType !== 'user' && r.targetType !== 'message' && !flagged && r.stillThere ? <Button icon="delete-outline" label={t('remove_it', { what: what.toLowerCase() })} onPress={() => setRemoving(`/mod/${r.targetType}s/${r.targetId}/remove`)} /> : null}
          {r.targetType === 'user' && r.stillThere && picture && r.about?.avatarId ? <Button icon="delete-outline" label={t('remove_picture')} onPress={() => setRemoving(`/mod/users/${r.targetId}/avatar/remove`)} /> : null}
          {r.hasBanner && banner && r.stillThere ? <Button icon="delete-outline" label={t('banner_remove')} onPress={() => setRemoving(`/mod/${r.targetType}s/${r.targetId}/banner/remove`)} /> : null}
          {r.about && standing && !standing.deleted ? <BanButton person={{ ...r.about, role: standing.role, banned: standing.banned }} onDone={done} /> : null}
        </Row>
      ) : <Txt tone="mutedText">{t('error_admins_only')}</Txt>}
      <Rule />
      <View style={{ gap: space.m }}>
        <Txt kind="heading">{t('reported_by')}</Txt>
        {[{ id: r.id, reason: r.reason, note: r.note, createdAt: r.createdAt, reporter: r.reporter }, ...r.others].map((o) => (
          <View key={o.id}>{o.reporter ? <PersonRow person={o.reporter} linked={o.reporter.hasProfile} note={`${reasonName(o.reason)} \u00b7 ${when(o.createdAt)}`} />
            : <><Txt kind="strong">{t('auto_check')}</Txt><Txt kind="small" tone="mutedText">{`${reasonName(o.reason)} \u00b7 ${when(o.createdAt)}`}</Txt><Txt kind="small" tone="mutedText">{t('auto_check_note')}</Txt></>}{o.note ? <Txt>{o.note}</Txt> : null}</View>
        ))}
      </View>
      <Rule />
      {r.status === 'open' ? (
        <View style={{ gap: space.m }}>
          <Txt kind="heading">{t('close_report')}</Txt>
          {r.hidden ? <Txt>{t('pic_decide')}</Txt> : null}
          <Problem error={act.error} />
          <Row style={{ flexWrap: 'wrap' }}>
            <Button kind={did ? 'primary' : 'plain'} icon="check" label={t('close_actioned')} disabled={act.busy || r.hidden} onPress={() => close('actioned')} />
            <Button label={t(r.hidden ? 'pic_put_back' : 'close_dismissed')} disabled={act.busy} onPress={() => close('dismissed')} />
          </Row>
          <Txt kind="small" tone="mutedText">{t('close_note')}</Txt>
        </View>
      ) : <Txt kind="strong">{`${t(`status_${r.status}`)} \u00b7 ${t('handled', { date: when(r.handledAt!) })}`}</Txt>}
      <Txt kind="small" tone="mutedText">{t('report_logged')}</Txt>
      {removing ? <RemoveSheet path={removing} rule={r.reason} onClose={() => setRemoving(null)} onDone={done} /> : null}
    </Screen>
  );
}

/** Suspected child sexual abuse material. The picture itself is never shown, so all there is to go on is what the check said. */
function Sealed({ r, act, back, close, reload }: { r: Report; act: ReturnType<typeof useAction>; back: () => void; close: (status: 'dismissed') => void; reload: () => Promise<unknown> }) {
  const [mistake, setMistake] = useState(false);
  return (
    <Screen>
      <Row><Button kind="quiet" icon="arrow-back" label={t('back')} onPress={back} /></Row>
      <View><Txt kind="title">{t('sealed_title')}</Txt><Txt tone="mutedText">{when(r.createdAt)}</Txt></View>
      <Txt>{t('sealed_body')}</Txt>
      {r.note ? <View><Txt kind="strong">{t('sealed_said')}</Txt><Txt selectable>{r.note}</Txt></View> : <Txt>{t('sealed_refused')}</Txt>}
      {r.about ? <PersonRow person={r.about} linked={r.about.hasProfile} /> : null}
      {r.status === 'open' ? (
        <>
          <Txt kind="strong">{t('preserve_next')}</Txt>
          <Row style={{ flexWrap: 'wrap' }}>
            <PreserveButton id={String(r.content.pictureId)} onDone={() => void reload()} />
            <Button label={t('sealed_mistake')} onPress={() => setMistake(true)} />
          </Row>
        </>
      ) : <Txt kind="strong">{r.status === 'actioned' ? t('preserve_done') : `${t('status_dismissed')} \u00b7 ${t('handled', { date: when(r.handledAt!) })}`}</Txt>}
      <Txt kind="small" tone="mutedText">{t('report_logged')}</Txt>
      {mistake ? <Confirm title={t('sealed_mistake_title')} body={t('sealed_mistake_body')} action={t('sealed_mistake')} busy={act.busy} error={act.error} onClose={() => { setMistake(false); act.clear(); }} onYes={() => close('dismissed')} /> : null}
    </Screen>
  );
}

/** What was reported, as plain text: links are shown but not clickable. */
function Content({ r, picture, banner, flagged, onPreserved }: { r: Report; picture: string | null; banner: string | null; flagged: string | null; onPreserved: () => void }) {
  const c = useColors();
  const radius = useRadius();
  const settings = (r.content.settings ?? {}) as Record<string, unknown>;
  const around = Array.isArray(r.content.around) ? r.content.around as Reported[] : null;
  const name = (byReporter: boolean) => (byReporter ? r.reporter : r.about)?.displayName || t('log_someone');
  const lines = around ? [] : [r.content.displayName, r.content.handle && `@${r.content.handle}`, r.content.name, r.content.body, r.content.bio, r.content.description, r.content.linkUrl,
    settings.rules, settings.welcome, settings.ownerTitle, settings.moderatorTitle].filter((x): x is string => typeof x === 'string' && x !== '');
  return (
    <View style={{ gap: space.m, padding: space.l, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: radius }}>
      {[[banner, true], [picture, false], [flagged, r.content.purpose !== 'avatar']].map(([id, wide]) => typeof id === 'string'
        ? <View key={id} style={{ gap: space.m }}><ReportedPicture id={id} wide={wide === true} /><PictureNote id={id} onPreserved={onPreserved} /></View> : null)}
      {lines.map((line, i) => <Txt key={i} selectable>{line}</Txt>)}
      {around?.map((m, i) => (
        <View key={i} style={m.reported ? { paddingLeft: space.m, borderLeftWidth: 4, borderColor: c.danger } : { paddingLeft: space.m + 4 }}>
          <Txt kind="small" tone="mutedText">{`${name(m.byReporter)} \u00b7 ${when(m.at)}`}</Txt>
          {m.reported ? <Mark>{t('chat_reported')}</Mark> : null}
          <Txt selectable>{m.body}</Txt>
        </View>
      ))}
      {around ? <Txt kind="small" tone="mutedText">{t('chat_report_scope')}</Txt> : null}
      <Txt kind="small" tone="mutedText">{t('report_as_it_was')}</Txt>
      {r.stillThere ? null : <Mark>{t('report_gone')}</Mark>}
    </View>
  );
}
