import { Platform, View } from 'react-native';
import pack from '@site-pack';
import { API, TOKEN_PER_MINUTE } from '../../../packs/api.ts';
import { useBack } from '../lib/data.ts';
import { t } from '../lib/text.ts';
import { Button, Row, Rule, Screen, space, Txt, useColors, useRadius } from '../ui/kit.tsx';

/** How to use the API. The list is the same one the server goes by, so it can't be out of date. */
export default function ApiPage() {
  const back = useBack('/settings');
  const base = `${Platform.OS === 'web' ? location.origin : pack.identity.webOrigin}/v1`;
  const { groups, circles, comments } = pack.settings.features;
  // Leaves out what this site has turned off.
  const here = (path: string) => (comments || !path.includes('comments')) && (circles || !/circles|invites/.test(path)) && (groups || path !== '/groups')
    && (groups || circles || !path.startsWith('/groups')) && (pack.reactions.length > 0 || !path.endsWith('/reaction'));
  const ids = (list: { id: string }[]) => list.map((x) => x.id).join(', ');
  return (
    <Screen>
      <Row><Button kind="quiet" icon="arrow-back" label={t('back')} onPress={back} /></Row>
      <Txt kind="title">{t('api_title')}</Txt>
      <Txt>{t('api_start')}</Txt>
      <Code>{`curl -H 'Authorization: Bearer YOUR_TOKEN' '${base}/feed?view=firehose'`}</Code>
      {[t('api_answers', { example: '{"error": "not_found"}' }), t('api_paging', { n: 20 }), t('api_limits', { n: TOKEN_PER_MINUTE }), t('api_server'), t('api_ends')].map((line) => <Txt key={line}>{line}</Txt>)}
      <Txt kind="strong">{t('api_care')}</Txt>
      {API.map(({ title, endpoints }) => ({ title, shown: endpoints.filter((e) => here(e.path)) })).filter((s) => s.shown.length).map(({ title, shown }) => (
        <View key={title} style={{ gap: space.m }}>
          <Rule /><Txt kind="heading">{t(title)}</Txt>
          {shown.map((e) => (
            <View key={e.method + e.path} style={{ gap: 2 }}>
              <Txt kind="strong" selectable>{`${e.method} ${e.path}`}</Txt>
              <Txt tone="mutedText">{`${t(e.what)}${e.list ? ` (${t('api_list')})` : ''}`}</Txt>
              {e.send ? <Txt kind="small" tone="mutedText" selectable>{t('api_sends', { body: e.send })}</Txt> : null}
            </View>
          ))}
        </View>
      ))}
      <Rule />
      {pack.reactions.length ? <Txt selectable>{t('api_reaction_ids', { ids: ids(pack.reactions) })}</Txt> : null}
      <Txt selectable>{t('api_reason_ids', { ids: ids(pack.content.reportReasons) })}</Txt>
    </Screen>
  );
}

function Code({ children }: { children: string }) {
  const c = useColors();
  return <View style={{ padding: space.m, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: useRadius() }}><Txt selectable>{children}</Txt></View>;
}
