import express, { type ErrorRequestHandler, type Express } from 'express';
import { member, signedIn } from './auth.ts';
import { ApiError, notFound, type Deps } from './http.ts';
import { accounts, signup } from './modules/accounts.ts';
import { bots } from './modules/bots.ts';
import { circles } from './modules/circles.ts';
import { comments } from './modules/comments.ts';
import { feed } from './modules/feed.ts';
import { flags } from './modules/flags.ts';
import { groups } from './modules/groups.ts';
import { invites } from './modules/invites.ts';
import { messages } from './modules/messages.ts';
import { moderation } from './modules/moderation.ts';
import { notifications } from './modules/notifications.ts';
import { media } from './modules/media.ts';
import { pictures } from './modules/pictures.ts';
import { posts } from './modules/posts.ts';
import { reactions } from './modules/reactions.ts';
import { relationships } from './modules/relationships.ts';
import { reports } from './modules/reports.ts';
import { apiToken, tokens } from './modules/tokens.ts';

export function createApp(deps: Deps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');

  app.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' });
    if (req.headers.origin === deps.pack.identity.webOrigin) {
      res.set({
        'Access-Control-Allow-Origin': deps.pack.identity.webOrigin,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE',
        'Access-Control-Allow-Headers': 'authorization,content-type',
      });
    }
    if (req.method === 'OPTIONS') res.status(204).end();
    else next();
  });
  app.get('/health', async (_req, res) => {
    await deps.db.query('select 1'); // healthy means the database answers too
    res.json({ ok: true });
  });
  app.use(express.json({ limit: '32kb' }));

  const v1 = express.Router();
  v1.use(signup(deps));
  // Everything below this line needs a member in good standing.
  v1.use(apiToken(deps), signedIn(deps), member(deps));
  v1.use(accounts(deps), relationships(deps), posts(deps), reactions(deps), feed(deps), media(deps), pictures(deps), reports(deps), moderation(deps), notifications(deps), messages(deps), tokens(deps), bots(deps), flags(deps));
  if (deps.pack.settings.inviteOnly) v1.use(invites(deps));
  // Optional features. When a site's pack turns one off, its addresses simply don't exist.
  const { features } = deps.pack.settings;
  if (features.groups || features.circles) v1.use(groups(deps));
  if (features.circles) v1.use(circles(deps));
  if (features.comments) v1.use(comments(deps));
  app.use('/v1', v1);

  app.use(() => { throw notFound(); });
  app.use(((error, _req, res, _next) => {
    if (error instanceof ApiError) {
      res.status(error.status).json({ error: error.code, ...error.details });
    } else if (error?.expose && error.status >= 400 && error.status < 500) {
      res.status(error.status).json({ error: error.status === 413 ? 'too_large' : 'invalid_input' });
    } else {
      console.error(error);
      res.status(500).json({ error: 'server_error' });
    }
  }) satisfies ErrorRequestHandler);
  return app;
}
