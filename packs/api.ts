// What an API token can do. The server allows exactly this list, and the app's API page shows it, so the two
// can't drift apart. Anything not listed is closed to tokens: moderating, deleting the account, making tokens.
import type { MessageKey } from './messages.ts';

export const TOKEN_PREFIX = 'api_';
export const TOKEN_PER_MINUTE = 60;
export const TOKEN_LIFETIMES = [30, 90, 365];
export const TOKEN_DAYS = 90;

export interface Endpoint { method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; path: string; what: MessageKey; send?: string; list?: true }
const get = (path: string, what: MessageKey): Endpoint => ({ method: 'GET', path, what });
const list = (path: string, what: MessageKey): Endpoint => ({ method: 'GET', path, what, list: true });
const change = (method: Endpoint['method'], path: string, what: MessageKey, send?: string): Endpoint => ({ method, path, what, ...(send ? { send } : {}) });

export const API: { title: MessageKey; endpoints: Endpoint[] }[] = [
  { title: 'api_posts', endpoints: [
    list('/feed?view=following', 'api_feed_following'), list('/feed?view=firehose', 'api_feed_firehose'),
    get('/posts/:id', 'api_post'), list('/posts/:id/comments', 'api_comments'),
    change('POST', '/posts', 'api_post_new', '{"body": "...", "audience": "everyone"}'),
    change('DELETE', '/posts/:id', 'api_post_delete'),
    change('POST', '/posts/:id/comments', 'api_comment_new', '{"body": "..."}'),
    change('DELETE', '/comments/:id', 'api_comment_delete'),
    change('PUT', '/posts/:id/reaction', 'api_react', '{"reaction": "..."}'), change('DELETE', '/posts/:id/reaction', 'api_unreact'),
    change('PUT', '/comments/:id/reaction', 'api_react_comment', '{"reaction": "..."}'), change('DELETE', '/comments/:id/reaction', 'api_unreact'),
  ] },
  { title: 'search_people', endpoints: [
    get('/me', 'api_me'), change('PATCH', '/me', 'api_me_edit', '{"displayName": "...", "bio": "..."}'),
    get('/users?query=', 'api_user_search'), get('/users/:id', 'api_user'), list('/users/:id/posts', 'api_user_posts'),
    list('/me/following', 'api_my_list'), list('/me/followers', 'api_my_list'), list('/me/friends', 'api_my_list'), list('/me/friend-requests', 'api_my_list'),
    list('/me/mutes', 'api_my_list'), list('/me/blocks', 'api_my_list'),
    change('PUT', '/users/:id/follow', 'api_follow'), change('DELETE', '/users/:id/follow', 'api_undo'), change('DELETE', '/me/followers/:id', 'api_drop_follower'),
    change('PUT', '/users/:id/friend', 'api_friend'), change('DELETE', '/users/:id/friend', 'api_undo'),
    change('PUT', '/users/:id/mute', 'api_mute'), change('DELETE', '/users/:id/mute', 'api_undo'),
    change('PUT', '/users/:id/block', 'api_block'), change('DELETE', '/users/:id/block', 'api_undo'),
    change('POST', '/reports', 'api_report', '{"targetType": "post", "targetId": "...", "reason": "..."}'),
  ] },
  { title: 'api_groups', endpoints: [
    list('/groups?kind=group', 'api_group_list'), get('/groups/:id', 'api_group'), list('/groups/:id/members', 'api_group_members'), list('/groups/:id/posts', 'api_group_posts'),
    change('POST', '/groups', 'api_group_new', '{"name": "...", "description": "..."}'), change('POST', '/circles', 'api_circle_new', '{"name": "...", "joinMode": "invite"}'),
    change('PATCH', '/groups/:id', 'api_group_edit', '{"name": "...", "description": "..."}'), change('PATCH', '/circles/:id/settings', 'api_circle_edit', '{"rules": "..."}'),
    change('DELETE', '/groups/:id', 'api_group_delete'),
    change('PUT', '/groups/:id/membership', 'api_join'), change('DELETE', '/groups/:id/membership', 'api_leave'),
    get('/me/group-invites', 'api_my_invites'), change('DELETE', '/me/group-invites/:id', 'api_decline'),
    list('/groups/:id/invites', 'api_invites'), change('PUT', '/groups/:id/invites/:id', 'api_invite'), change('DELETE', '/groups/:id/invites/:id', 'api_undo'),
  ] },
  { title: 'api_pictures', endpoints: [
    get('/media/:id', 'api_picture'),
    change('PUT', '/me/avatar', 'api_picture_set'), change('DELETE', '/me/avatar', 'api_picture_remove'),
    change('PUT', '/me/banner', 'api_picture_set'), change('DELETE', '/me/banner', 'api_picture_remove'),
    change('PUT', '/groups/:id/banner', 'api_group_banner_set'), change('DELETE', '/groups/:id/banner', 'api_picture_remove'),
  ] },
];

const allowed = API.flatMap((s) => s.endpoints).map((e) => ({ method: e.method, path: new RegExp(`^${e.path.split('?')[0]!.replaceAll(':id', '[0-9A-Za-z]+')}/?$`, 'i') }));
/** Whether a token may call this. `path` has no /v1 in front and no query. */
export const tokenMayUse = (method: string, path: string) => allowed.some((e) => e.method === method && e.path.test(path));
