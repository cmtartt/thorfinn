import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before } from 'node:test';
import { loadPack, type SitePack } from '../../packs/index.ts';
import { privacyVersion } from '../../packs/privacy.ts';
import { createApp } from '../src/app.ts';
import { connect, migrate, type Db } from '../src/db.ts';
import { internalId, type IdKind } from '../src/http.ts';
import { startLive, type LiveOptions } from '../src/live.ts';
import { localStorage } from '../src/storage.ts';
import { tmpdir } from 'node:os';
import { rm } from 'node:fs/promises';
import { createInvite } from '../src/modules/invites.ts';

export const adminUrl = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:5433/postgres';
export interface Reply { status: number; body: any; headers: Headers; text: string }
/** `id` is what the API calls them; `uid` is the UUID only the database knows. */
export interface Person { id: string; uid: string; token: string; handle: string }
/** Whatever a test asks, no answer may contain a UUID, not even inside a "next page" marker. */
function noUuids(what: string, text: string, next: unknown) {
  const all = text + (typeof next === 'string' ? Buffer.from(next, 'base64url').toString() : '');
  assert.doesNotMatch(all, /[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/i, `${what} gives away an internal ID`);
}

/** A real server on a brand-new real database for each test file. */
export function setup(adjust: (pack: SitePack) => void = () => {}, live?: LiveOptions) {
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  const pack = structuredClone(loadPack());
  adjust(pack);
  const erasedIdentities: string[] = [];
  const revoked = new Set<string>();
  const identity = {
    async verify(token: string) { if (!token.startsWith('t-')) throw new Error('bad token'); return token; },
    async refresh(r: string) { return r.startsWith('refresh-') && !revoked.has(r) ? r.slice(8) : null; },
    async revoke(r: string) { revoked.add(r); },
    async deleteIdentity(id: string) { if (id.includes('stuck')) throw new Error('service down'); erasedIdentities.push(id); },
  };
  const folder = `${tmpdir()}/${name}`;
  const storage = localStorage(folder);
  let root: Db; let db: Db; let server: Server; let stopLive = async () => {}; let base = ''; let n = 0;

  before(async () => {
    root = connect(adminUrl, 1);
    await root.query(`create database ${name}`);
    const url = new URL(adminUrl);
    url.pathname = `/${name}`;
    db = connect(url.href, 10);
    await migrate(db, new URL('../migrations/', import.meta.url));
    const deps = { db, pack, identity, storage, checking: true };
    server = createApp(deps).listen(0, '127.0.0.1');
    if (live) stopLive = startLive(deps, server, live);
    await new Promise((done) => server.once('listening', done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(async () => {
    server?.close();
    await stopLive();
    await db?.end();
    await root?.query(`drop database if exists ${name} with (force)`);
    await root?.end();
    await rm(folder, { recursive: true, force: true });
  });

  const t = {
    pack, identity, storage, erasedIdentities,
    stopLive: () => stopLive(),
    get base() { return base; },
    get db() { return db; },
    async raw(method: string, path: string, headers: Record<string, string> = {}, body?: unknown): Promise<Reply> {
      const res = await fetch(base + path, {
        method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
        ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
      });
      const text = await res.text();
      const parsed = text ? JSON.parse(text) : undefined;
      noUuids(`${method} ${path}`, text, parsed?.next);
      return { status: res.status, body: parsed, headers: res.headers, text };
    },
    call: (who: Person | string, method: string, path: string, body?: unknown) =>
      t.raw(method, `/v1${path}`, { authorization: `Bearer ${typeof who === 'string' ? who : who.token}` }, body),
    async invite() { return (await createInvite(db, null, 1)).code; },
    async join(prefix = 'user', role = 'member'): Promise<Person> {
      const handle = `${prefix}_${++n}`;
      const token = `t-${handle}`;
      const res = await t.call(token, 'POST', '/signup', { handle, displayName: handle, confirmsMinimumAge: true, confirmsPrivacy: privacyVersion(pack.content.privacyNote), ...(pack.settings.inviteOnly ? { inviteCode: await t.invite() } : {}) });
      if (res.status !== 201) throw new Error(`signup failed: ${res.text}`);
      const uid = await t.uuid('user', res.body.id);
      if (role !== 'member') await db.query('update users set role = $2 where id = $1', [uid, role]);
      return { id: res.body.id, uid, token, handle };
    },
    async befriend(a: Person, b: Person) {
      await t.call(a, 'PUT', `/users/${b.id}/friend`);
      await t.call(b, 'PUT', `/users/${a.id}/friend`);
    },
    uuid: (kind: IdKind, id: string) => internalId(db, kind, id),
    // Straight into the database, which is quicker than asking.
    async group(owner: Person, members: [Person, string][] = []) {
      const { rows } = await db.query('insert into groups (name, created_by) values ($1, $2) returning id, public_id', ['g', owner.uid]);
      for (const [p, role] of [[owner, 'owner'], ...members] as [Person, string][]) {
        await db.query('insert into group_members (group_id, user_id, role) values ($1, $2, $3)', [rows[0].id, p.uid, role]);
      }
      return rows[0].public_id as string;
    },
    async post(author: Person, audience: string, groupId: string | null = null) {
      const { rows } = await db.query(
        'insert into posts (author_id, body, audience, group_id) values ($1, $2, $3, $4) returning public_id', [author.uid, 'hello', audience, groupId && await t.uuid('group', groupId)]);
      return rows[0].public_id as string;
    },
    async comment(author: Person, postId: string) {
      const { rows } = await db.query('insert into comments (post_id, author_id, body) values ($1, $2, $3) returning public_id', [await t.uuid('post', postId), author.uid, 'hi']);
      return rows[0].public_id as string;
    },
    async sees(who: Person, postId: string) { return (await t.call(who, 'GET', `/posts/${postId}`)).status === 200; },
    async seesComment(who: Person, id: string) {
      return (await db.query('select can_view_comment($1, $2) as ok', [who.uid, await t.uuid('comment', id)])).rows[0].ok as boolean;
    },
  };
  return t;
}
