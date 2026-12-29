// Local development only: the token IS the identity, so "Bearer alice" signs in as alice.
import { loadPack } from '../../packs/index.ts';
import { createApp } from './app.ts';
import { runChecks, startChecks } from './check.ts';
import { env } from './config.ts';
import { connect } from './db.ts';
import { startLive } from './live.ts';
import type { Deps } from './http.ts';
import { localStorage } from './storage.ts';

if (process.env.NODE_ENV === 'production') {
  throw new Error('local.ts has no real sign-in and must never be deployed');
}
const pack = loadPack();
pack.identity.webOrigin = process.env.WEB_ORIGIN ?? 'http://localhost:8081';
// TEST_CHECK=1 stands in for the automatic check without AWS: it flags anything containing "flag me".
const checking = process.env.TEST_CHECK === '1';
const db = connect(env('DATABASE_URL'));
if (checking) {
  const checker = { notPrivate: async () => null, judge: async (text: string) => /flag me/i.test(text) ? { reason: pack.content.reportReasons[0]!.id, why: 'Test flag, not a real judgment.' } : null };
  startChecks((stopping) => runChecks(db, checker, { dailyLimit: 1000, fallbackReason: 'other', stopping }), async () => {});
}
const deps: Deps = {
  pack, db, checking, storage: localStorage(process.env.MEDIA_DIR ?? '.media'),
  identity: { verify: async (token) => token, refresh: async () => null, revoke: async () => {}, deleteIdentity: async () => {} },
};
startLive(deps, createApp(deps).listen(3000, '127.0.0.1', () => console.log('http://127.0.0.1:3000')));
