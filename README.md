# Community platform

A neutral community platform. Everything that makes a site belong to one community lives in a **site pack**.

**Built:** the alpha backend and every web screen: joining, the feed, posting, comments, profiles and pictures, search, groups, kindreds, reporting, settings, and moderation.
**Not built yet:** real sign-in screens, the artwork launch check, and the AWS setup. Cognito is written on the server but untested against a real account.

In the code, a kindred is a "circle". Each site's pack decides what members see.

## Run it

You need Node 22.18 or newer, and Docker for the database.

```sh
npm install
docker compose up -d
npm run check     # type check
npm test          # all tests, once with each site pack
```

To try the API with a pretend sign-in, where any token acts as that person:

```sh
export DATABASE_URL=postgres://postgres@127.0.0.1:5433/postgres SITE_PACK=norse
npm run admin -- migrate
npm run admin -- invite                  # prints a single-use code
npm run dev                              # http://127.0.0.1:3000
npm run admin -- make-admin <handle>     # after signing up
```

## See the app

With the database running and migrated, in one terminal:

```sh
export DATABASE_URL=postgres://postgres@127.0.0.1:5433/postgres SITE_PACK=norse
npm run dev
```

In a second terminal, add made-up members once, then start the app:

```sh
export DATABASE_URL=postgres://postgres@127.0.0.1:5433/postgres SITE_PACK=norse
node backend/scripts/seed-dev.ts
cd app && npm ci
EXPO_PUBLIC_API_URL=http://localhost:3000 EXPO_PUBLIC_TEST_SIGN_IN=1 npm run web
```

Open http://localhost:8081 and sign in as `wren`, or as `rowan` for an admin with test reports waiting. Any new name lets you try joining with an invite code.
Set `SITE_PACK=placeholder` in both terminals to see the same app as a different community.

## Themes

Members pick a theme, light or dark, and a text size under Settings. The themes are in `packs/norse/themes/`, one file each. While `npm run web` is running, saving a change to one updates the page.

- **Add one:** copy a theme file, give it a new `id` and `label`, and add it to `themes/index.ts`.
- **Retire one:** take it out of `themes/index.ts`. Anyone using it goes back to the default. With one theme left, the choice disappears from Settings.
- **Check it:** run `npm test` in the project folder. Colors that are too hard to read fail, and the message says which.
- **Set the default:** change the theme `import` at the top of `packs/norse/pack.ts`, and `look:` below it.

## Update to a newer version

Stop both terminals, replace the project folder with the new one, keeping the same folder name, and then in the project folder:

```sh
npm install
docker compose up -d
export DATABASE_URL=postgres://postgres@127.0.0.1:5433/postgres SITE_PACK=norse
npm run admin -- migrate
```

Your test data stays. To start over with fresh test members instead, run `docker compose down -v` first, then follow "Run it" and "See the app".

## Where things are

| Path | What it holds |
| --- | --- |
| `packs/norse/pack.ts` | The Norse site's name, colors, wording, guidelines and settings |
| `packs/placeholder/pack.ts` | A plain pack; copy it to start a new site, then add it to `packs/index.ts` |
| `packs/norse/themes/` | The Norse site's colors, fonts and corners, one file per theme |
| `packs/schema.ts` | What a pack may set, and the checks it must pass |
| `backend/migrations/002_visibility.sql` | **The visibility rule.** Every query for member content must use it |
| `packs/messages.ts` | Every sentence the app shows; a pack can replace any of them |
| `app/src/` | The app: `screens` are pages, `ui` is shared pieces, `lib` is data |
| `backend/src/modules/` | One file per feature |
| `backend/test/` | Tests against a real PostgreSQL database |

## Rules for changes

1. Anything that returns member content goes through `can_view_item`, `can_view_post`, `can_view_comment` or `can_view_profile`.
2. No community terms, colors or on-screen sentences in core code. The API returns codes such as `banned`; the app words them.
3. Never edit a migration that has run on a live site. Add a new numbered file.
4. Secrets go in the environment, never in a pack.

## Running on EC2

One long-running Node process per site, behind a proxy that handles HTTPS and passes WebSocket upgrades through.

1. Set `SITE_PACK`, `DATABASE_URL`, `MEDIA_DIR` (a folder for pictures, included in backups), `COGNITO_USER_POOL_ID` and `COGNITO_CLIENT_IDS` (comma-separated). `PORT` defaults to 8080.
2. `npm ci --omit=dev`, then `npm run admin -- migrate`, then `npm start` under a process manager that restarts it.
3. Schedule `npm run admin -- purge` once a day. It erases deleted accounts.
4. Point health checks at `/health`. It fails if the database is unreachable.

Give the server AWS access through an instance role, never stored keys. It needs `cognito-idp:ListUsers` and `cognito-idp:AdminDeleteUser` on this site's user pool only.
