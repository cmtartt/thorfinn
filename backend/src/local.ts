// Local development only: the token IS the identity, so "Bearer alice" signs in as alice.
import { loadPack } from '../../packs/index.ts';
import { createApp } from './app.ts';
import { env } from './config.ts';
import { connect } from './db.ts';
import { localStorage } from './storage.ts';

if (process.env.NODE_ENV === 'production') {
  throw new Error('local.ts has no real sign-in and must never be deployed');
}
const pack = loadPack();
pack.identity.webOrigin = process.env.WEB_ORIGIN ?? 'http://localhost:8081';
const app = createApp({
  pack, db: connect(env('DATABASE_URL')), storage: localStorage(process.env.MEDIA_DIR ?? '.media'),
  identity: { verify: async (token) => token, refresh: async () => null, revoke: async () => {}, deleteIdentity: async () => {} },
});
app.listen(3000, '127.0.0.1', () => console.log('http://127.0.0.1:3000'));
