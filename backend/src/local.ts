// Local development only: the token IS the identity, so "Bearer alice" signs in as alice.
import { loadPack } from '../../packs/index.ts';
import { createApp } from './app.ts';
import sharp from 'sharp';
import { loadCheck } from '../../packs/check.ts';
import { runChecks, startChecks } from './check.ts';
import { bothChecks, runPictureChecks, type Look } from './picture-check.ts';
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
// TEST_CHECK=1 stands in for the automatic check without AWS: it flags anything containing "flag me", and goes by a picture's
// main color: green is low, yellow medium, red high, and magenta a suspicion that only admins hear of.
const checking = process.env.TEST_CHECK === '1';
const db = connect(env('DATABASE_URL'));
const storage = localStorage(process.env.MEDIA_DIR ?? '.media');
if (checking) {
  const checker = { notPrivate: async () => null, judge: async (text: string) => /flag me/i.test(text) ? { reason: pack.content.reportReasons[0]!.id, why: 'Test flag, not a real judgment.' } : null };
  const rules = loadCheck().pictures;
  const look = async (picture: Buffer): Promise<Look> => {
    const [r, g, b] = (await sharp(picture).stats()).channels.map((c) => c.mean > 128) as [boolean, boolean, boolean];
    const level = r && !g && !b ? 'high' : r && g && !b ? 'medium' : g && !r && !b ? 'low' : 'none';
    const child = r && b && !g;
    return { child, why: child ? 'Test flag, not a real judgment.' : '', found: child ? [] : rules.concerns.map((c, i) => i ? { id: c.id, level: 'none', saw: '' } : { id: c.id, level, saw: level === 'none' ? '' : 'Test result, going by the color alone.' }) };
  };
  const options = { fallbackReason: 'other' };
  startChecks((stopping) => bothChecks(runChecks(db, checker, { dailyLimit: 1000, ...options, stopping }), runPictureChecks(db, storage, { ...checker, look }, rules, { ...options, stopping })), async () => {});
}
const deps: Deps = {
  pack, db, checking, storage,
  identity: { verify: async (token) => token, refresh: async () => null, revoke: async () => {}, deleteIdentity: async () => {} },
};
startLive(deps, createApp(deps).listen(3000, '127.0.0.1', () => console.log('http://127.0.0.1:3000')));
