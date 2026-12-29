// HavamalBot: posts one stanza of the Hávamál a day, in order, starting over after the last.
// It uses nothing but the site's public API, so it doubles as an example. The site runs it daily by itself. To run it
// from anywhere else, create a "Read and write" token for the bot under Settings, then:
//   SITE_URL=https://your-site.example BOT_TOKEN=api_... node packs/norse/bots/havamal.ts
import { cite, citedVerse, nextStanza } from '../havamal/cite.ts';

const { SITE_URL, BOT_TOKEN } = process.env;
if (!SITE_URL || !BOT_TOKEN) throw new Error('Set SITE_URL and BOT_TOKEN');

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${SITE_URL}/v1${path}`, {
    method, headers: { authorization: `Bearer ${BOT_TOKEN}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return await res.json() as T;
}

// Its own last post says where it got to, so it needs no memory, and running it twice in a day posts once.
const me = await call<{ id: string }>('GET', '/me');
const { items } = await call<{ items: { body: string; createdAt: string }[] }>('GET', `/users/${me.id}/posts`);
const last = items.find((post) => citedVerse(post.body) !== null);
const today = new Date().toISOString().slice(0, 10);
if (last && new Date(last.createdAt).toISOString().slice(0, 10) === today) {
  console.log('Already posted today');
} else {
  const stanza = nextStanza(last ? citedVerse(last.body) : null);
  await call('POST', '/posts', { body: cite(stanza, 'bellows'), audience: 'everyone' });
  console.log(`Posted stanza ${stanza.verse}`);
}
export {};
