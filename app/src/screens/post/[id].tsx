import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import pack from '@site-pack';
import { api, type Comment, type Post } from '../../lib/api.ts';
import { useAction, useBack, useList, useLoad } from '../../lib/data.ts';
import { t } from '../../lib/text.ts';
import { Button, Empty, Field, Loading, Problem, Row, Rule, Screen, space, Txt } from '../../ui/kit.tsx';
import { CommentView, PostView } from '../../ui/post.tsx';

export default function PostScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: post, error } = useLoad<Post>(`/posts/${id}`);
  const back = useBack('/');
  return (
    <Screen>
      <Row><Button kind="quiet" icon="arrow-back" label={t('back')} onPress={back} /></Row>
      {error ? <Empty title={t('not_found_title')} body={t('not_found')} /> : !post ? <Loading /> : (
        <><PostView post={post} full onGone={back} />{pack.settings.features.comments ? <Comments id={id} group={post.group} /> : null}</>
      )}
    </Screen>
  );
}

function Comments({ id, group }: { id: string; group: Post['group'] }) {
  const { items, next, error, busy, more, reload, drop, add } = useList<Comment>(`/posts/${id}/comments`);
  const [body, setBody] = useState('');
  const send = useAction();
  const reply = async () => {
    let made: Comment | undefined;
    if (await send.run(async () => { made = await api<Comment>('POST', `/posts/${id}/comments`, { body }); })) {
      setBody('');
      if (next === null && made) add(made); else await reload();
    }
  };
  return (
    <View style={{ gap: space.l }}>
      <Rule />
      <Problem error={error} retry={reload} />
      {items === null ? (error ? null : <Loading />) : items.length === 0 ? <Txt tone="mutedText">{t('no_comments')}</Txt>
        : <View>{items.map((c) => <CommentView key={c.id} comment={c} group={group} onGone={() => drop(c.id)} />)}</View>}
      {next ? <Button label={t('load_more')} busy={busy} onPress={more} /> : null}
      <Field label={t('comment_prompt')} multiline value={body} onChangeText={setBody} maxLength={pack.settings.limits.comment} />
      <Problem error={send.error} />
      <Row style={{ justifyContent: 'flex-end' }}><Button kind="primary" label={t('comment_action')} disabled={!body.trim()} busy={send.busy} onPress={reply} /></Row>
    </View>
  );
}
