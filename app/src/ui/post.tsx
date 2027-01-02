import { Link } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, Share, View } from 'react-native';
import pack from '@site-pack';
import { api, type Comment, type Group, type Person, type Post } from '../lib/api.ts';
import { findLinks, shortAddress } from '../../../packs/links.ts';
import { onDraft, useAction } from '../lib/data.ts';
import { t, when, words } from '../lib/text.ts';
import { Button, Confirm, Dropdown, Box, Field, Icon, IconButton, Problem, Row, Sheet, space, Txt, useColors, useRadius } from './kit.tsx';
import { RemoveSheet } from './moderation.tsx';
import { Reactions } from './reactions.tsx';
import { Avatar, BotMark, ReportSheet } from './people.tsx';
import { useMe } from '../lib/session.tsx';

function Byline({ person, at, audience, group }: { person: Person; at: string; audience?: string; group?: { id: string } | null }) {
  return (
    <View style={{ flex: 1 }}>
      <Row style={{ flexWrap: 'wrap' }}><Link href={{ pathname: '/u/[id]', params: { id: person.id } }}><Txt kind="strong">{person.displayName}</Txt></Link>{person.bot ? <BotMark /> : null}</Row>
      <Txt kind="small" tone="mutedText">
        {`@${person.handle} \u00b7 ${when(at)}${audience ? ' \u00b7 ' : ''}`}
        {group ? <Link href={{ pathname: '/g/[id]', params: { id: group.id } }}><Txt kind="small" tone="link">{audience}</Txt></Link> : audience ?? ''}
      </Txt>
    </View>
  );
}

/** Report, delete, or for the people in charge, remove. */
function Actions({ type, id, mine, onGone, group }: { type: 'post' | 'comment'; id: string; mine: boolean; onGone: () => void; group?: Post['group'] }) {
  const [open, setOpen] = useState<'menu' | 'report' | 'delete' | 'remove' | null>(null);
  const me = useMe();
  const runsGroup = group?.yourRole === 'owner' || group?.yourRole === 'moderator';
  const { busy, error, run, clear } = useAction();
  const close = () => { setOpen(null); clear(); };
  return (
    <>
      <IconButton icon="more-horiz" label={t('more_actions')} onPress={() => setOpen('menu')} />
      {open === 'menu' ? (
        <Sheet title={t('more_actions')} onClose={close}>
          {mine ? <Button icon="delete-outline" label={t('delete')} onPress={() => setOpen('delete')} /> : <Button icon="outlined-flag" label={words.report} onPress={() => setOpen('report')} />}
          {!mine && runsGroup ? <Button icon="delete-outline" label={t('group_remove', { name: group!.name })} onPress={() => setOpen('delete')} /> : null}
          {!mine && me.role !== 'member' ? <Button icon="gavel" label={t('mod_remove')} onPress={() => setOpen('remove')} /> : null}
          <Button kind="quiet" label={t('cancel')} onPress={close} />
        </Sheet>
      ) : null}
      {open === 'report' ? <ReportSheet type={type} id={id} onClose={close} /> : null}
      {open === 'remove' ? <RemoveSheet path={`/mod/${type}s/${id}/remove`} onClose={close} onDone={() => { setOpen(null); onGone(); }} /> : null}
      {open === 'delete' ? (
        <Confirm title={t(type === 'post' ? 'delete_post_title' : 'delete_comment_title')} body={t(mine ? 'delete_body' : 'remove_body')} action={t('delete')} busy={busy} error={error} onClose={close}
          onYes={async () => { if (await run(() => api('DELETE', `/${type}s/${id}`))) { setOpen(null); onGone(); } }} />
      ) : null}
    </>
  );
}

/** Opens another site in a new tab or the phone's browser, without telling it where the person came from. */
const outside = (url: string) => (Platform.OS === 'web'
  ? { href: url, hrefAttrs: { target: 'blank', rel: 'noopener noreferrer nofollow' } } : { onPress: () => void Linking.openURL(url) }) as object;

export const OutsideWords = ({ url, children }: { url: string; children: string }) => (
  <Txt tone="link" role="link" style={{ textDecorationLine: 'underline' }} {...outside(url)}>{children}</Txt>
);

/** What someone wrote, with web addresses made into links. They read as typed, so none can pretend to go elsewhere. */
export const Linked = ({ text }: { text: string }) => findLinks(text).map((piece, i) => piece.url
  ? <OutsideWords key={i} url={piece.url}>{shortAddress(piece.text)}</OutsideWords> : piece.text);

function OutsideLink({ url }: { url: string }) {
  const c = useColors();
  const { host, pathname } = new URL(url);
  return (
    <Pressable role="link" {...outside(url)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 44, paddingHorizontal: space.m, borderWidth: 1, borderColor: c.border, borderRadius: useRadius() }}>
      <Icon name="link" tone="link" /><Txt tone="link" numberOfLines={1} style={{ flex: 1 }}>{host + (pathname === '/' ? '' : pathname)}</Txt>
    </Pressable>
  );
}

/** Copies a post's address. The link gives nobody extra access: people who can't see the post still can't. */
function CopyLink({ id }: { id: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state !== 'copied') return;
    const timer = setTimeout(() => setState('idle'), 2500);
    return () => clearTimeout(timer);
  }, [state]);
  const url = `${Platform.OS === 'web' ? location.origin : pack.identity.webOrigin}/post/${id}`;
  const copy = async () => {
    try {
      if (Platform.OS === 'web') { await navigator.clipboard.writeText(url); setState('copied'); } else await Share.share({ message: url });
    } catch { setState('failed'); }
  };
  return (
    <>
      <Pressable role="button" onPress={copy} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs + 2, minHeight: 44 }}>
        <Icon name={state === 'copied' ? 'check' : 'link'} tone="mutedText" size={18} />
        <Txt kind="small" tone="mutedText" aria-live="polite">{t(state === 'copied' ? 'link_copied' : 'copy_link')}</Txt>
      </Pressable>
      {state === 'failed' ? <View style={{ width: '100%' }}><Txt kind="small">{t('link_copy_failed')}</Txt><Txt kind="small" selectable>{url}</Txt></View> : null}
    </>
  );
}

export function PostView({ post, full, onGone }: { post: Post; full?: boolean; onGone: () => void }) {
  const me = useMe();
  const audience = post.audience === 'group' ? t('audience_group', { name: post.group?.name ?? '' }) : post.audience === 'friends' ? t('audience_friends') : undefined;
  const long = !full && (post.body.length > 700 || post.body.split('\n').length > 12);
  const href = { pathname: '/post/[id]' as const, params: { id: post.id } };
  return (
    <View role="article" style={{ paddingVertical: space.l, gap: space.m }}>
      <Row gap={space.m}><Avatar person={post.author} /><Byline person={post.author} at={post.createdAt} audience={audience} group={post.group} />
        <Actions type="post" id={post.id} mine={post.author.id === me.id} onGone={onGone} group={post.group} /></Row>
      {post.body ? <Txt selectable numberOfLines={long ? 10 : undefined}><Linked text={post.body} /></Txt> : null}
      {long ? <Link href={href}><Txt kind="strong" tone="link">{t('read_more')}</Txt></Link> : null}
      {post.linkUrl ? <OutsideLink url={post.linkUrl} /> : null}
      <Reactions path={`/posts/${post.id}`} item={post} />
      <Row gap={space.xl} style={{ flexWrap: 'wrap' }}>
        {full || !pack.settings.features.comments ? null : (
          <Link href={href} asChild>
            <Pressable role="link" style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs + 2, minHeight: 44 }}>
              <Icon name="chat-bubble-outline" tone="mutedText" size={18} />
              <Txt kind="small" tone="mutedText">{post.commentCount === 1 ? t('comment_count_one') : post.commentCount ? t('comment_count', { n: post.commentCount }) : t('comment_action')}</Txt>
            </Pressable>
          </Link>
        )}
        <CopyLink id={post.id} />
      </Row>
    </View>
  );
}

export function CommentView({ comment, onGone, group }: { comment: Comment; onGone: () => void; group?: Post['group'] }) {
  const me = useMe();
  return (
    <Row gap={space.m} style={{ alignItems: 'flex-start', paddingVertical: space.m }}>
      <Avatar person={comment.author} size={32} />
      <View style={{ flex: 1, gap: space.xs }}><Byline person={comment.author} at={comment.createdAt} /><Txt selectable><Linked text={comment.body} /></Txt><Reactions path={`/comments/${comment.id}`} item={comment} /></View>
      <Actions type="comment" id={comment.id} mine={comment.author.id === me.id} onGone={onGone} group={group} />
    </Row>
  );
}

/** Pass a group to post inside it; otherwise the person picks who can see it. */
export function Composer({ group, onPosted }: { group?: Pick<Group, 'id' | 'name'>; onPosted: () => void }) {
  const c = useColors();
  const [body, setBody] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const [audience, setAudience] = useState<'everyone' | 'friends'>('everyone');
  const { busy, error, run } = useAction();
  useEffect(() => group ? undefined : onDraft((text) => {
    setBody((old) => (old.trim() ? `${old.trimEnd()}\n\n${text}` : text));
    if (Platform.OS === 'web') setTimeout(() => document.getElementById('compose')?.focus(), 100);
  }), [group]);
  const limit = pack.settings.limits.post;
  const url = link?.trim() ? (/^https?:\/\//i.test(link.trim()) ? link.trim() : `https://${link.trim()}`) : null;
  const send = async () => {
    const where = group ? { audience: 'group', groupId: group.id } : { audience };
    if (await run(() => api('POST', '/posts', { body, ...where, ...(url ? { linkUrl: url } : {}) }))) { setBody(''); setLink(null); onPosted(); }
  };
  return (
    <View style={{ gap: space.m, padding: space.l, backgroundColor: c.surface, borderRadius: useRadius() * 2, borderWidth: 1, borderColor: c.border }}>
      <Box id={group ? 'compose-group' : 'compose'} aria-label={t('compose_prompt')} placeholder={t('compose_prompt')} multiline value={body} onChangeText={setBody} maxLength={limit} />
      {link !== null ? <Field label={t('compose_link_label')} value={link} onChangeText={setLink} inputMode="url" autoCapitalize="none" maxLength={1990} /> : null}
      {group ? <Txt kind="small" tone="mutedText">{t('audience_group', { name: group.name })}</Txt> : (
        <Dropdown label={t('audience_label')} value={audience} onChange={setAudience} options={[['everyone', t('audience_everyone')], ['friends', t('audience_friends')]]} />
      )}
      <Problem error={error} />
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <Button kind="quiet" icon={link === null ? 'link' : 'link-off'} label={t(link === null ? 'compose_link' : 'compose_remove_link')} onPress={() => setLink(link === null ? '' : null)} />
        <Row>
          {limit - body.length < 500 ? <Txt kind="small" tone="mutedText">{t('characters_left', { n: limit - body.length })}</Txt> : null}
          <Button kind="primary" label={t('compose_action')} disabled={!body.trim() && !url} busy={busy} onPress={send} />
        </Row>
      </Row>
    </View>
  );
}
