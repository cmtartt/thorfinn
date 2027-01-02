# Changelog

Newest first. Each revision matches a `community-platform-rc-N.zip`. Revisions 1 to 8 were sent before zips were numbered.

**Update notes:** "Reinstall" means run `npm install` in the project folder and in `app`. "Migrate" means also run `npm run admin -- migrate`.

## rc-32 (2027-01-02)
- `deploy/admin.sh try-pictures` scores the live picture rules and every version listed under `trials` in `check.ts` on the same drawings, in one run. It changes nothing on the site
- The automatic check can be told to describe a picture before judging it, in the same request or in a separate one that doesn't say what's looked for (`describe` in `check.ts`)
- The Norse site has four versions to try, because rc-31 made the model see SS bolts in ordinary runes. The live rules are unchanged until one of them proves better. Three more drawings to test with
- To update: on AWS, run `ship.sh`, then `deploy/admin.sh try-pictures`. Nothing to do on your computer

## rc-31 (2027-01-02)
- Automatic check, Norse site: two Sowilo side by side (the SS bolts) are always high, however they're drawn. The real model had seen nothing wrong with a plain pair. One Sowilo in a rune word is still ordinary
- Automatic check, Norse site: members of color talking about their experiences or looking for a welcoming kindred, and warnings about folkish groups, are never a reason to flag
- `check-samples` has seven more drawings and three more posts. A drawing in `check.ts` can set `width` for thicker lines and `dark: true` for white on black
- To update: on AWS, run `ship.sh`, then `deploy/admin.sh check-samples`. Nothing to do on your computer

## rc-30 (2027-01-02)
- `deploy/admin.sh check-samples` no longer stops when Amazon says it's getting requests too fast. It pauses and tries again, longer each time, and gives up after about two minutes on one sample or ten minutes in all. The live check is unchanged
- To update: on AWS, `ship.sh` does it for you. Nothing to do on your computer

## rc-29 (2027-01-01)
- New guideline on the Norse site, second in the list: Thorfinn has signed Declaration 127, version 3.0. It links to the Troth's page
- Any pack can link some of a guideline's words. Write the guideline as `{ text, link: { words, url } }`, with an address that starts with `https://`. Plain text still works
- To update: on your computer, restart both terminals; on AWS, `ship.sh` does it for you

## rc-28 (2027-01-01)
- Private messages between two friends. The Messages page lists your conversations, newest first, and new messages appear without reloading. It's in the menu, or at the top of Home on a phone, with the number of conversations that have something new. Start one there or from a friend's profile
- Only accepted friends can write to each other. Unfriending stops new messages both ways and keeps the old ones readable. A block hides the conversation from both people, and it comes back if the block is lifted
- Text only, with working links. Nobody is told whether their message was read. Someone you've muted doesn't add to the number in the menu
- Delete your own messages for both people. They are erased after 30 days, and when either person's account is erased. Nothing is erased while either person is kept as evidence
- Report a message you received: moderators get a copy of it with up to five messages on each side, and no other way into a conversation
- Messages are not end-to-end encrypted. The Messages page and every conversation say so
- Closed to API tokens and bots, and the automatic check doesn't look at messages
- To update: on your computer, migrate and restart both terminals; on AWS, `ship.sh` does it for you. A pack of your own needs `message` under `limits`

## rc-27 (2026-12-30)
- Bindrune maker: save a design as a `.rune` file and open it later to go on with it. Every rune, stroke, position, angle, size and mirroring comes back, and still snaps. Undo brings back whatever was open before
- A `.rune` file is JSON with a version number. It is read in the browser and never sent to the server. A damaged file, or one that isn't a bindrune, gets a plain message
- You name a design, and the `.rune`, SVG and PNG files all use that name
- Resize a rune or a single stroke, from a quarter to four times its size: drag a square at any corner, or use the Smaller and Larger buttons. Lines get thicker and thinner with it. It stops lightly at the original size, and when a stroke gets as long as one nearby that runs the same way
- "Start over" asks first
- To update: on your computer, restart both terminals; on AWS, `ship.sh` does it for you

## rc-26 (2026-12-30)
- See who reacted: point at the reactions on a post or comment and a small box lists the names under each one. On a phone, hold a reaction. With a keyboard, tab to it
- Anyone who can see the post can see the names. People you've blocked, or who have blocked you, are only "and others"
- Reactions from before this version stay a number, because they were made when nobody could see them. Changing one names it from then on
- Notifications still give only a total, and API tokens can't ask for the names
- To update: on your computer, migrate and restart both terminals; on AWS, `ship.sh` does it for you

## rc-25 (2026-12-30)
- Picture check, part of the automatic check and off until you turn that on: every profile picture and banner that all members can see gets a level for nudity, hate symbols, gore and harassment. Low is only noted, medium goes to the moderators' reports, and high is hidden until a moderator decides. The levels are in `packs/norse/check.ts`, a draft for you to edit and approve
- Moderators see what the check saw under any picture they open, with a button to say it was wrong. Members see none of it
- "Report and preserve", for admins and only for child sexual abuse material: it hides the picture from everyone, staff included, locks the account and stops anything of theirs from being erased. It works with the check off too. It doesn't send the report itself. See "Illegal pictures" in `deploy/GUIDE.md`
- When the check suspects such material, it hides the picture at once and tells only admins, who can't open it either
- New report reason in the Norse pack: "Nudity, sexual content or gore"
- With the check on, the privacy note has to say that it looks at pictures too
- To try it without AWS, start the server with `env TEST_CHECK=1 npm run dev` and upload a plain picture: green is low, yellow medium, red high, and magenta a suspicion
- To update: on your computer, migrate and restart both terminals; on AWS, `ship.sh` does it for you. A pack of your own needs the new `pictures` block in its `check.ts`

## rc-24 (2026-12-30)
- A bindrune maker behind the floating button on the Norse site. Drag runes together and they snap: end to end, end to stroke, or stroke along stroke. Slants that nearly match turn to line up, and strokes that overlap become one
- "Single strokes" pulls one stroke off a rune to use by itself. "Put back together" restores the rune
- Turn with the round handle, which stops lightly every 15 degrees and beside a matching slant. There are also buttons for turning, mirroring, deleting, undo and starting over
- Downloads as SVG or PNG: black on a see-through background. The file is made in the browser and nothing is sent to the server. Closing the toy keeps the drawing until the page is reloaded
- Toys can be `wide` in the pack, for more room on big screens
- To update: on your computer, reinstall and restart both terminals; on AWS, `ship.sh` does it for you

## rc-23 (2026-12-30)
- Folders for art and media in the Norse pack, sorted into logo, banners, themes, toys, video, audio and misc. `art/` is public. `art-private/` is for licensed art: git ignores it, and `ship.sh` still sends it to the server. See `packs/norse/art/README.md`
- Visitors can only load the files that `pack.ts` names. A missing one leaves the site's plain look
- The MIT license covers the code, not the art and media
- To update: on your computer, restart both terminals; on AWS, `ship.sh` does it for you. If your own pack names any art, write the file with its folders, such as `art/logo/name.svg`

## rc-22 (2026-12-29)
- Moderation: members' names in reports, on their moderator page and in the log link to their profile. A name stays plain text when there is no profile to open, because the person deleted their account, is banned, or one of you has blocked the other
- To update: on your computer, restart both terminals; on AWS, `ship.sh` does it for you

## rc-21 (2026-12-29)
- Live updates: the bell, and the other numbers in the menu, change as things happen. An open notifications page adds what's new by itself, and reading it on one device clears the number on the others
- The app keeps one connection open for this and reconnects by itself. When it can't connect, it checks about once a minute, as before
- The connection only ever says "look again". It never says what happened, and stays silent wherever a signal would give away a report, a block or a mute
- A ban, a deleted account or signing out ends it at once. A ban now shows on an open page right away, and signing out in one tab signs out the others in that browser
- To update: on your computer, reinstall, migrate and restart both terminals; on AWS, `ship.sh` does it for you

## rc-20 (2026-12-29)
- Web addresses in posts and comments are links, in older ones too. They show as typed, and the other site isn't told where the visitor came from. What counts as an address is in `packs/links.ts`
- Notifications: a bell for reactions, comments on your posts or in conversations you joined, what moderators do, and new reports for moderators. Reactions show only a total. Members can turn off reactions and comments, but not moderation
- When moderators remove something they now pick which rule it broke, and the person is told that rule. The written reason still only goes in the log
- A floating button for small extras, set with `toys` in the pack. The Norse site has a Hávamál citation finder, with the Bellows and Bray translations
- Bot accounts, under Settings for admins: always marked "Bot", never staff, and run through API tokens. `bots` in the pack lists programs the server runs daily. HavamalBot posts one stanza a day once you create its account and turn it on; see "Bots" in `deploy/GUIDE.md`
- Feature flags: admins can switch parts of the site on and off under Moderation, Features. They're listed under `flags` in the pack and all start off. The first one is HavamalBot
- To update: on your computer, migrate and restart both terminals; on AWS, `ship.sh` does it for you. A pack of your own needs the new `toys`, `bots` and `flags` lines, which can be empty

## rc-19 (2026-12-29)
- Links and the API now use short IDs of 11 letters and digits. They are random, so nobody can guess or count through them. **Old links to posts, profiles, groups and kindreds stop working**
- Reactions on posts and comments. The set is in the pack, under `reactions`. Everyone sees the counts, nobody sees who reacted, and reactions never change the order of a feed
- Home has two tabs: Following (you and the people you follow) and Firehose (every post you may see, newest first). Reading far back in the Firehose is limited, to slow down copying the whole site
- "Started a new group" no longer shows on Home
- Banners for people, groups and kindreds. Only the owner sets one. A banner is reported with its profile or group, and moderators can remove it
- API tokens for admins, under Settings. A token acts as the admin who made it, but can't moderate, manage the account or make more tokens. It stops for good if they are banned or no longer an admin. What tokens may do is in `packs/api.ts`, and the site shows it at `/api`
- To update: back up first, keep your own `deploy/site.conf`, and merge the `reactions` block into your own `packs/norse/pack.ts`. On your computer, migrate; on AWS, `ship.sh` does that for you

## rc-18 (2026-12-27)
- Automatic check (off until you turn it on): a small AI model reads new posts and comments that every member can see, and asks a moderator to look at some. It never acts by itself. See "The automatic check" in `deploy/GUIDE.md`
- It only runs while Amazon Bedrock is set to keep no data. If that changes, it stops and emails you
- What it looks for is in `packs/norse/check.ts`, which is a draft for you to edit and approve
- When the privacy note changes, members must confirm the new one before going on. Any change counts, even a typo, so batch your edits
- To try the flags without AWS, start the server with `env TEST_CHECK=1 npm run dev` and post something containing "flag me"
- To update: keep your own `packs/norse/pack.ts` and `deploy/site.conf`. On your computer, reinstall and migrate; on AWS, `create.sh` then `ship.sh`

## rc-17 (2026-12-27)
- Anyone can join: invites are gone from sign-up, moderation and the server. `inviteOnly: true` in the pack brings them back
- New admin command, `make-official`, to set up the account new members follow
- To update: set `inviteOnly: false` in your own `packs/norse/pack.ts`, or your copy keeps the site invite-only. Nothing to migrate from rc-16

## rc-16 (2026-12-27)
- The privacy note comes first when signing up, before an email address is asked for, and has to be confirmed
- The server refuses sign-ups without it, and records who confirmed, when, and the exact wording
- To update: keep your own `packs/norse/pack.ts` and `deploy/site.conf`. On your computer, migrate; on AWS, `ship.sh` does that for you. From before rc-15, reinstall too

## rc-15 (2026-12-27)
- Deployable to AWS: see `deploy/GUIDE.md`
- Real sign-in with email and password, including confirming an email and resetting a password. Nobody can use it to find out whether an email has an account
- Web sessions renew themselves for up to 30 days
- Pictures can be stored in a private S3 bucket
- `npm run launch-check` finds test art, missing credits and placeholder text, and shipping stops if it finds any
- To update: reinstall. There is no database change since rc-6

## rc-14 (2026-12-27)
- Moderation screens: reports, people, invites, team and log
- Moderators can remove a post or comment from its menu, and open anyone's moderator view from their profile
- Group and kindred staff can remove posts and comments in their own space from the same menu
- Several reports of the same thing show once and close together
- Fixed: the site log no longer shows what happens inside kindreds the viewer can't see
- To update: from rc-7 or later, replace the files and restart both terminals. There is no database change. For test reports to moderate, start over with fresh test members (see the README).

## rc-13 (2026-12-27)
- Theme, light or dark, and text size can be chosen while signing up
- Peat and oat confirmed as the default theme
- To update: from rc-10 or later, replace the `packs` and `app/src` folders and reload. From older versions, see the notes below.

## rc-12 (2026-12-27)
- Brisingamen's light version is a lighter, brighter yellow
- To update: from rc-11, copy the `packs/norse/themes` folder and reload. From older versions, see the notes below.

## rc-11 (2026-12-27)
- Brisingamen theme: gold and yellow with garnet red and brick
- The count on You and Kindreds stands out in every theme
- To update: from rc-10, replace the `packs` and `app/src` folders and reload. From older versions, see rc-10.

## rc-10 (2026-12-27)
- Settings is back in the main menu
- Appearance settings for every member: theme, light or dark, and five text sizes
- The test bar along the top is gone; themes now live in Settings
- To update: from rc-7 or later, just replace the files. From rc-6, reinstall. From anything older, reinstall and migrate.

## rc-9 (2026-12-27)
- Copy link button on every post
- Numbered zips and this changelog
- To update: from rc-7 or rc-8, just replace the files. From rc-6, reinstall. From anything older, reinstall and migrate.

## rc-8 (2026-12-27)
- Tweed jacket and Pipe tobacco themes

## rc-7 (2026-12-27)
- Themes are separate files, with a live switcher in the test build
- Birch and woad, Moss and stone, and Red clay themes

## rc-6 (2026-12-27)
- Kindreds, with three ways to join and their own settings
- Tabs for Search, Groups and Kindreds; friends and requests moved to You
- Profile pictures; search by handle or display name
- Post visibility as a dropdown, clearer text boxes, earth-tone colors, new working title
- To update: reinstall and migrate

## rc-5 (2026-12-27)
- First web screens: joining, feed, posting, comments, profiles, people, reporting and settings

## rc-4 (2026-12-27)
- Guidelines on AI content and folkism

## rc-3 (2026-12-27)
- Groups, posts, comments, the feed, reports and moderator tools on the server

## rc-2 (2026-12-25)
- Runs as an always-on server for EC2 instead of Lambda

## rc-1 (2026-12-25)
- Accounts, invites, bans, friends, follows, blocks, mutes, account deletion, the visibility check and site packs
