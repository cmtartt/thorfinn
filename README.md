# Community platform

A neutral community platform. Everything that makes a site belong to one community lives in a **site pack**.

**Built:** the alpha backend, every web screen, real sign-in, and scripts that put it all on AWS.
**Not proven yet:** a deployment to a real AWS account. It has been rehearsed against a simulated one.

In the code, a kindred is a "circle". Each site's pack decides what members see.

## Run it

You need Node 22.18 or newer, and Docker for the database.

```sh
npm install
docker compose up -d
npm run check     # type check
npm test          # all tests, once with each site pack
```

To try the bots locally, sign in as an admin, create the bot under Settings, turn it on under Moderation > Features, then run `BOT_SITE_URL=http://127.0.0.1:3000 npm run admin -- run-bots`.

To try the API with a pretend sign-in, where any token acts as that person:

```sh
export DATABASE_URL=postgres://postgres@127.0.0.1:5433/postgres SITE_PACK=norse
npm run admin -- migrate
npm run dev                              # http://127.0.0.1:3000
npm run admin -- make-admin <handle>     # after signing up
npm run admin -- make-official <handle>  # gives that account the official handle
npm run admin -- invite                  # a single-use code, only if the pack sets inviteOnly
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

Open http://localhost:8081 and sign in as `wren`, or as `rowan` for an admin with test reports waiting. Any new name lets you try joining.
Set `SITE_PACK=placeholder` in both terminals to see the same app as a different community.

## Themes

Members pick a theme, light or dark, and a text size under Settings. The themes are in `packs/norse/themes/`, one file each. While `npm run web` is running, saving a change to one updates the page.

- **Add one:** copy a theme file, give it a new `id` and `label`, and add it to `themes/index.ts`.
- **Retire one:** take it out of `themes/index.ts`. Anyone using it goes back to the default. With one theme left, the choice disappears from Settings.
- **Check it:** run `npm test` in the project folder. Colors that are too hard to read fail, and the message says which.
- **Set the default:** change the theme `import` at the top of `packs/norse/pack.ts`, and `look:` below it.

## Update to a newer version

Stop both terminals, and then in the project folder:

```sh
git pull
npm install
docker compose up -d
export DATABASE_URL=postgres://postgres@127.0.0.1:5433/postgres SITE_PACK=norse
npm run admin -- migrate
```

Your test data stays, and so do `deploy/site.conf` and anything in `art-private/`. Git doesn't have those, so if you ever start from a fresh folder, copy them over first. To start over with fresh test members instead, run `docker compose down -v` first, then follow "Run it" and "See the app".

## Where things are

| Path | What it holds |
| --- | --- |
| `packs/norse/pack.ts` | The Norse site's name, colors, wording, guidelines and settings |
| `packs/placeholder/pack.ts` | A plain pack; copy it to start a new site, then add it to `packs/index.ts` |
| `packs/norse/themes/` | The Norse site's colors, fonts and corners, one file per theme |
| `packs/norse/art/` | Art you may share, sorted by folder. Its README says where files go |
| `packs/norse/art-private/` | Licensed art, such as Shutterstock. Git ignores it, so **keep your own backup** |
| `packs/schema.ts` | What a pack may set, and the checks it must pass |
| `backend/migrations/002_visibility.sql` | **The visibility rule.** Every query for member content must use it |
| `packs/norse/toys/` | What the floating button opens. `toys` in `pack.ts` decides which are on |
| `packs/norse/bindrune/` | The bindrune maker's runes, the geometry that splits, snaps, resizes and draws them, and the `.rune` file |
| `packs/norse/bots/` | Programs the site runs daily through its own API. `bots` in `pack.ts` decides which |
| `flags` in `pack.ts` | Feature flags: what admins can switch on and off under Moderation. All start off. `flagIsOn` in `backend/src/modules/flags.ts` checks one |
| `packs/links.ts` | What counts as a web address in a post or comment |
| `packs/messages.ts` | Every sentence the app shows; a pack can replace any of them |
| `packs/api.ts` | What an API token may do, and its limits. The app's `/api` page is made from it |
| `app/src/` | The app: `screens` are pages, `ui` is shared pieces, `lib` is data |
| `backend/src/notify.ts` | Who is told about what. Sending to phones would start here |
| `packs/norse/check.ts` | What the automatic check looks for in posts and pictures, and what counts as low, medium and high |
| `backend/src/picture-check.ts` | What a picture's levels lead to |
| `backend/src/modules/messages.ts` | Private messages. `can_message` and `can_view_message` in `backend/migrations/017_messages.sql` decide who may write and read |
| `backend/src/live.ts` | The live connection. `backend/migrations/014_live.sql` decides who is signalled, and when |
| `backend/src/modules/` | One file per feature |
| `backend/test/` | Tests against a real PostgreSQL database |

## Rules for changes

1. Anything that returns member content goes through `can_view_item`, `can_view_post`, `can_view_comment`, `can_view_message` or `can_view_profile`.
2. No community terms, colors or on-screen sentences in core code. The API returns codes such as `banned`; the app words them.
3. Never edit a migration that has run on a live site. Add a new numbered file.
4. IDs that leave the server are the short `public_id`, never the internal UUID. The tests fail if one gets out.
5. Anyone who can see a post or comment can see who reacted to it, except people on either side of a block and reactions from before rc-26. Those are only ever "others", without a number or a reason. Notifications give totals. Who reported something and which moderator acted is never given away.
6. A new API route is closed to tokens until it is added to `packs/api.ts`.
7. A bot is never staff, is marked as a bot wherever its name shows, and stops when the admin responsible for it does.
8. Text in the repo must allow commercial use. Keep non-commercial translations out.
9. The live connection says that something changed, never what. The app then asks the API, where the visibility rules are. Don't signal someone about anything they couldn't see: silence has to look the same as nothing happening.
10. A picture marked `sealed` is never sent to anyone, staff included. `CAN_OPEN` in `backend/src/modules/media.ts` decides who may open a picture; use it for every new way to view one.
11. Anything new that erases or overwrites a member's data must skip accounts where `is_preserved` is true.
12. Never put real or imitated abuse material in the repo, not even to test with. Plain colors do.
13. Secrets stay in AWS, never in a pack, a script or `site.conf`.
14. Staff never get a way to open a conversation. They see a reported message, with up to five on each side, as copied into the report. Messages aren't end-to-end encrypted yet, so the app has to keep saying so.

## License

The code is under the [MIT license](LICENSE). Art and media are not: each piece keeps the license in its credit, in the site pack or [CREDITS.md](CREDITS.md).

## Putting it on AWS

See [deploy/GUIDE.md](deploy/GUIDE.md). In short: fill in `deploy/site.conf`, then run `deploy/create.sh` and `deploy/ship.sh`.

`SITE_PACK=norse npm run launch-check` lists anything that isn't ready for real members, such as placeholder text or uncredited art.
