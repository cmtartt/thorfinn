import { Router, type Request } from 'express';
import { z } from 'zod';
import { cookie, member, REFRESH_COOKIE, SESSION_COOKIE, sessionKeys, signedIn } from '../auth.ts';
import { lockGroup, tx } from '../db.ts';
import {
  ApiError, idParam, notFound, parse, rateLimit, viewerOf, type Deps, type Viewer,
} from '../http.ts';
import { person, personColumns, pictureId } from '../people.ts';
import { privacyVersion } from '../../../packs/privacy.ts';
import { unread } from '../notify.ts';
import { UNREAD_CHATS } from './messages.ts';
import { dropTokens } from './tokens.ts';
import { closeGroup } from './groups.ts';
import { holdInvite, spendInvite } from './invites.ts';

/** Handles nobody can simply pick. */
export const RESERVED = new Set(['admin', 'administrator', 'moderator', 'mod', 'support', 'staff', 'system', 'official', 'security', 'me']);
export const handle = z.string().regex(/^[A-Za-z0-9_]{3,30}$/);
export const displayName = z.string().trim().min(1).max(60);

export const isUniqueViolation = (error: unknown, constraint: string) =>
  error instanceof Error && 'code' in error && error.code === '23505' && 'constraint' in error && error.constraint === constraint;

/** Sign-up and web sessions: for people who are signed in but may not have an account. */
export function signup(deps: Deps): Router {
  const { db, pack, identity } = deps;
  const router = Router();
  const body = z.strictObject({
    handle, displayName,
    // The person confirms they meet the site's minimum age. We don't store a birth date.
    confirmsMinimumAge: z.literal(true),
    // Which wording of the privacy note they were shown and confirmed.
    confirmsPrivacy: z.string().min(1).max(40),
    ...(pack.settings.inviteOnly ? { inviteCode: z.string().min(1).max(100) } : {}),
  });

  const note = pack.content.privacyNote;
  const currentNote = privacyVersion(note);
  router.post('/signup', signedIn(deps), async (req, res) => {
    const providerId = res.locals.providerId as string;
    await rateLimit(db, `signup:${providerId}`, 10, 3600);
    const input = parse(body, req.body) as z.infer<typeof body> & { inviteCode?: string };
    // A page left open since before the note changed showed them something else.
    if (input.confirmsPrivacy !== currentNote) throw new ApiError(409, 'privacy_changed');
    try {
      const id = await tx(db, async (q) => {
        // The invite comes first, so people without one learn nothing about which handles exist.
        const invite = input.inviteCode ? await holdInvite(q, input.inviteCode) : undefined;
        const wanted = input.handle.toLowerCase();
        const official = pack.content.officialAccountHandle.toLowerCase();
        if ((RESERVED.has(wanted) || wanted === official) && !invite?.fromCommandLine) {
          throw new ApiError(409, 'handle_unavailable');
        }
        await q.query('insert into privacy_notes (version, body) values ($1, $2) on conflict do nothing', [currentNote, note]);
        const { rows } = await q.query<{ id: string; public_id: string }>(
          `insert into users (auth_provider_id, handle, display_name, age_confirmed_at, privacy_version, privacy_confirmed_at)
           values ($1, $2, $3, now(), $4, now()) returning id, public_id`,
          [providerId, input.handle, input.displayName, currentNote],
        );
        const userId = rows[0]!.id;
        await q.query('insert into privacy_confirmations (user_id, version) values ($1, $2)', [userId, currentNote]);
        if (invite) await spendInvite(q, invite.id, userId);
        // Follow the official account, so a new member's feed isn't empty.
        await q.query(
          `insert into follows (follower_id, followed_id)
           select $1, id from users where lower(handle) = $2 and id <> $1 and is_active(id)`, [userId, official]);
        return rows[0]!.public_id;
      });
      res.status(201).json({ id });
    } catch (error) {
      if (isUniqueViolation(error, 'users_handle_key')) throw new ApiError(409, 'handle_unavailable');
      if (isUniqueViolation(error, 'users_auth_provider_id_key')) throw new ApiError(409, 'account_exists');
      throw error;
    }
  });

  // For members who joined before the note changed.
  router.post('/me/privacy', signedIn(deps), member(deps, { evenIfUnconfirmed: true }), async (req, res) => {
    const { confirmsPrivacy } = parse(z.strictObject({ confirmsPrivacy: z.string().min(1).max(40) }), req.body);
    if (confirmsPrivacy !== currentNote) throw new ApiError(409, 'privacy_changed');
    const me = viewerOf(res).id;
    await tx(db, async (q) => {
      await q.query('insert into privacy_notes (version, body) values ($1, $2) on conflict do nothing', [currentNote, note]);
      await q.query('insert into privacy_confirmations (user_id, version) values ($1, $2) on conflict (user_id, version) do update set confirmed_at = now()', [me, currentNote]);
      await q.query('update users set privacy_version = $2, privacy_confirmed_at = now() where id = $1', [me, currentNote]);
    });
    res.status(204).end();
  });

  // The web app trades its tokens for cookies that page scripts can't read. Phones keep their tokens.
  const safe = { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 30 * 86_400_000 } as const;
  const { maxAge: _, ...clear } = safe;
  const sameSite = (req: Request) => { if (req.headers.origin !== pack.identity.webOrigin) throw new ApiError(403, 'wrong_origin'); };
  router.post('/session', signedIn(deps), (req, res) => {
    const { refreshToken } = parse(z.strictObject({ refreshToken: z.string().max(4000).optional() }), req.body ?? {});
    res.cookie(SESSION_COOKIE, res.locals.token, safe);
    if (refreshToken) res.cookie(REFRESH_COOKIE, refreshToken, safe);
    res.status(204).end();
  });
  // Sign-in tokens last an hour. This quietly gets the next one.
  router.post('/session/refresh', async (req, res) => {
    sameSite(req);
    const refreshToken = cookie(req, REFRESH_COOKIE);
    const token = refreshToken ? await identity.refresh(refreshToken) : null;
    if (!token) {
      res.clearCookie(SESSION_COOKIE, clear).clearCookie(REFRESH_COOKIE, clear);
      throw new ApiError(401, 'sign_in_required');
    }
    res.cookie(SESSION_COOKIE, token, safe).status(204).end();
  });
  router.delete('/session', async (req, res) => {
    const refreshToken = cookie(req, REFRESH_COOKIE);
    if (refreshToken) {
      sameSite(req);
      // Signing out here must work even if the sign-in service is having trouble.
      await identity.revoke(refreshToken).catch((error: unknown) => console.warn('could not revoke a session', error));
    }
    // Other tabs in this browser lose their live connection too.
    for (const key of sessionKeys(req)) await db.query(`select pg_notify('live', $1)`, [`bye ${key}`]).catch((error: unknown) => console.warn('could not end live connections', error));
    res.clearCookie(SESSION_COOKIE, clear).clearCookie(REFRESH_COOKIE, clear).status(204).end();
  });

  // Deleting an account must work even for someone who is banned, or who says no to a new privacy note.
  router.delete('/me', signedIn(deps), member(deps, { evenIfBanned: true, evenIfUnconfirmed: true }), async (_req, res) => {
    await deleteAccount(deps, viewerOf(res).id);
    res.clearCookie(SESSION_COOKIE, clear).clearCookie(REFRESH_COOKIE, clear).status(204).end();
  });
  return router;
}

/** Hides the account at once. purgeDeletedAccounts() erases the content afterwards. */
export async function deleteAccount({ db }: Pick<Deps, 'db'>, id: string): Promise<void> {
  await tx(db, async (q) => {
    await lockAdmins(q);
    if (await isLastAdmin(q, id)) throw new ApiError(409, 'last_admin');

    // Holding the member's own row stops them creating or joining a group mid-deletion.
    await q.query('select 1 from users where id = $1 for update', [id]);
    const joined = await q.query<{ group_id: string }>('select group_id from group_members where user_id = $1 order by group_id', [id]);
    for (const { group_id } of joined.rows) await lockGroup(q, group_id);
    const owned = await q.query<{ group_id: string }>(
      `delete from group_members where user_id = $1 and role = 'owner' returning group_id`, [id]);
    await q.query('delete from group_members where user_id = $1', [id]);
    for (const { group_id } of owned.rows) {
      const { rowCount } = await q.query(
        `update group_members set role = 'owner' where group_id = $1 and user_id = (
           select user_id from group_members where group_id = $1 and is_active(user_id)
           order by role = 'moderator' desc, created_at, user_id limit 1)`, [group_id]);
      if (!rowCount) await closeGroup(q, group_id);
    }
    // Being kept as evidence: it disappears from the site like any other, and the rest stays as it is.
    const kept = (await q.query<{ kept: boolean }>('select is_preserved($1) as kept', [id])).rows[0]!.kept;
    if (kept) {
      await dropTokens(q, id);
      await q.query('update groups set banner_id = null where banner_id in (select id from media where owner_id = $1)', [id]);
      await q.query(`update users set deleted_at = now(), role = 'member' where id = $1`, [id]);
      return;
    }
    await q.query('delete from friendships where user_low_id = $1 or user_high_id = $1', [id]);
    await q.query('delete from follows where follower_id = $1 or followed_id = $1', [id]);
    await q.query('delete from blocks where blocker_id = $1 or blocked_id = $1', [id]);
    await q.query('delete from mutes where muter_id = $1 or muted_id = $1', [id]);
    await q.query('delete from group_invites where user_id = $1 or invited_by = $1', [id]);
    await q.query('delete from join_requests where user_id = $1', [id]);
    await dropTokens(q, id);
    await q.query('delete from notifications where user_id = $1', [id]);
    // Pictures they uploaded go with them, including a banner on a group someone else now runs.
    await q.query('update groups set banner_id = null where banner_id in (select id from media where owner_id = $1)', [id]);
    await q.query('update media set deleted_at = now() where owner_id = $1 and deleted_at is null', [id]);
    await q.query(`update users set deleted_at = now(), role = 'member', avatar_id = null, banner_id = null where id = $1`, [id]);
  });
}

type Q = Parameters<Parameters<typeof tx>[1]>[0];
/** Serializes changes to who is an admin, so two at once can't leave the site with none. */
export const lockAdmins = (q: Q) => q.query(`select pg_advisory_xact_lock(hashtextextended('admins', 0))`);
export async function isLastAdmin(q: Q, id: string): Promise<boolean> {
  const { rows } = await q.query<{ last: boolean }>(
    `select exists (select 1 from users where id = $1 and role = 'admin')
        and not exists (select 1 from users where role = 'admin' and id <> $1 and is_active(id)) as last`, [id]);
  return rows[0]!.last;
}

export function accounts({ db, pack }: Deps): Router {
  const router = Router();

  const me = async (viewer: Viewer) => {
    const { id, role } = viewer;
    const { rows } = await db.query(
      `select ${personColumns('u')}, u.bio, ${pictureId('u.banner_id')} as banner, u.role, u.created_at, u.notify_reactions, u.notify_comments,
         (select count(*)::int from friendships f where $1 in (f.user_low_id, f.user_high_id) and f.status = 'pending' and f.requested_by <> $1
            and can_view_profile($1, f.requested_by)) as friend_requests,
         (select count(*)::int from group_invites i where i.user_id = $1 and can_view_group($1, i.group_id)) as group_invites,
         case when $2 = 'member' then 0 else (select count(distinct (r.target_type, r.target_id))::int from reports r
            where r.status = 'open' and r.about_user_id is distinct from $1 and (not r.admins_only or $2 = 'admin')) end as reports,
         ${UNREAD_CHATS} as chats
       from users u where u.id = $1`, [id, role]);
    const u = rows[0];
    return { ...person(u), bio: u.bio, bannerId: u.banner, role: u.role, joinedAt: u.created_at, waiting: { friendRequests: u.friend_requests, groupInvites: u.group_invites, reports: u.reports, notifications: await unread(db, viewer, pack), messages: u.chats },
      notify: { reactions: u.notify_reactions, comments: u.notify_comments } };
  };

  router.get('/me', async (_req, res) => { res.json(await me(viewerOf(res))); });

  const edit = z.strictObject({ displayName: displayName.optional(), bio: z.string().trim().max(pack.settings.limits.bio).optional() });
  router.patch('/me', async (req, res) => {
    const input = parse(edit, req.body);
    const viewer = viewerOf(res);
    await db.query('update users set display_name = coalesce($2, display_name), bio = coalesce($3, bio) where id = $1',
      [viewer.id, input.displayName ?? null, input.bio ?? null]);
    res.json(await me(viewer));
  });

  router.get('/users', async (req, res) => {
    const query = parse(z.string().trim().min(1).max(60), req.query.query);
    const { rows } = await db.query(
      `select ${personColumns('u')} from users u
       where (position(lower($2) in lower(handle)) > 0 or position(lower($2) in lower(display_name)) > 0) and can_view_profile($1, u.id)
       order by starts_with(lower(handle), lower($2)) or starts_with(lower(display_name), lower($2)) desc, lower(handle) limit 20`,
      [viewerOf(res).id, query]);
    res.json({ items: rows.map((u) => person(u)) });
  });

  router.get('/users/:id', async (req, res) => {
    const viewer = viewerOf(res).id;
    const { rows } = await db.query(
      `select ${personColumns('u')}, u.bio, ${pictureId('u.banner_id')} as banner, u.created_at, u.id = $1 as mine,
              exists (select 1 from follows where follower_id = $1 and followed_id = u.id) as following,
              exists (select 1 from follows where follower_id = u.id and followed_id = $1) as follows_you,
              exists (select 1 from mutes where muter_id = $1 and muted_id = u.id) as muted,
              (select case when status = 'accepted' then 'friends' when requested_by = $1 then 'request_sent' else 'request_received' end
               from friendships where user_low_id = least($1::uuid, u.id) and user_high_id = greatest($1::uuid, u.id)) as friendship
       from users u where u.id = $2 and can_view_profile($1, u.id)`, [viewer, await idParam(db, req, 'user')]);
    const u = rows[0];
    if (!u) throw notFound();
    res.json({
      ...person(u), bio: u.bio, bannerId: u.banner, joinedAt: u.created_at,
      relationship: u.mine ? null
        : { following: u.following, followsYou: u.follows_you, muted: u.muted, friendship: u.friendship ?? 'none' },
    });
  });

  return router;
}
