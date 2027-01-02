# Putting the site on AWS

Everything runs from your own computer with your own AWS sign-in. No keys go in the project, and nobody else needs them.

**What it creates:** one small server, a private database with 7 days of backups, sign-in accounts, private storage for pictures, and email alerts. Expect roughly $30 to $35 a month in Oregon before tax, most of it the server and the database. That's an estimate, so check the [AWS calculator](https://calculator.aws).

**What this has been through:** every script here was rehearsed against a simulated AWS, including a full sign-up, a password reset and a broken release rolling back. The first real run is yours. If something fails, copy the message; the scripts are safe to run again.

## Before you start

1. **An AWS account** with MFA on the root user. Use an everyday admin user, not root.
2. **The AWS command line tool,** version 2.32 or newer ([install it](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html)). Then run `aws login`.
3. **Node 22.18 or newer.** On Windows, run everything in Git Bash.
4. **Your domain,** and somewhere to edit its DNS. A subdomain such as `alpha.your-domain.com` is ideal.

## 1. Fill in the settings

Copy `deploy/site.conf.example` to `deploy/site.conf` and fill it in. Keep a copy outside the project folder, because replacing the folder with a newer version removes it.

## 2. Create the site

```sh
bash deploy/create.sh
```

It shows the account and region, asks before doing anything, and takes about 10 minutes. At the end it prints the server's address.

- **Confirm the alert email** that AWS sends you, or you won't get alarms.
- **Add an A record** for your domain pointing to that address, unless you filled in `HOSTED_ZONE_ID`. Give it a few minutes to spread.

## 3. Put the app on it

```sh
bash deploy/ship.sh --trial
```

`--trial` allows placeholder text, so you can look around before the wording is final. **Without it, ship.sh refuses** until the privacy note, contact addresses and art credits in `packs/norse/pack.ts` are real. Ship without `--trial` before telling anyone outside your team. **Anyone who finds the address can join,** so keep it to yourself until the checklist below is done.

Open the site. The first visit can take a minute while it gets its HTTPS certificate, which needs the DNS record to be working.

## 4. Make yourself the admin

Open the site, choose **Create an account**, confirm your email, and pick a handle. Then:

```sh
bash deploy/admin.sh make-admin your_handle
```

Reload, and Moderation appears. Make a second admin soon.

New members automatically follow the official account named in `pack.ts` (`officialAccountHandle`). Nobody can pick that handle, so sign up a second account with any handle, then hand it over:

```sh
bash deploy/admin.sh make-official that_handle
```

**To go back to invite-only,** set `inviteOnly: true` in `pack.ts` and ship. Then `bash deploy/admin.sh invite` prints a single-use code, and admins can make more under Moderation. Existing members stay.

## The automatic check (optional)

A small AI model reads new posts and comments that every member can see, and asks a moderator to look at some of them. It also looks at profile pictures and banners, and hides the worst until a moderator decides. It never removes anything and never bans anyone. Friends-only, group and kindred posts are never sent, nor are banners of invite-only kindreds. Neither is the author's name, handle or email, though people may write names in a post.

1. Read `packs/norse/check.ts`, change the wording and examples to fit, and set `reviewed: true`.
2. Say in the privacy note that an automated check reads public posts and looks at public pictures. Members are asked to confirm the new note.
3. Set `AI_CHECK=on` in `deploy/site.conf`, then run `bash deploy/create.sh` and `bash deploy/ship.sh`.
4. Run `bash deploy/admin.sh check-samples`. It tries the made-up posts and drawings at the bottom of `check.ts` on the real model, and lists what it got wrong. When Amazon says it's getting requests too fast, it waits and tries again, so it can take several minutes. Do this again whenever you change the rules.

To compare several wordings of the picture rules at once, list them under `trials` in `check.ts`, ship, and run `bash deploy/admin.sh try-pictures`. It scores each one on the drawings. Members' pictures are still judged by the live rules until you move a version's wording there. A version that describes the picture `separately` costs twice as much per picture.

**Pictures** get a level for each concern in `check.ts`: low is only noted, medium goes to the reports, high is hidden until a moderator decides. Change `queueAt` and `hideAt` there to be stricter or more relaxed about one of them. A new picture is up for a few seconds before it has been checked, and stays up if the check is down. When you first turn the check on, it works through the pictures already there. The drawings only test symbols and numbers; try nudity with paintings from a museum's website on a private test site.

**What Amazon keeps:** nothing. `create.sh` sets Amazon Bedrock to keep no data in the three US regions the model can run in, for your whole AWS account. The one exception in Amazon's terms is material its systems flag as possible child sexual abuse. The server looks at those settings again about once a minute, and if one has changed it sends nothing and emails you. Amazon says it never trains on what Bedrock is sent.

**What it costs:** roughly 50 cents per 1,000 posts, and by estimate about a dollar per 1,000 pictures. It stops at 1,000 posts and 500 pictures a day (the two `dailyLimit` lines in `check.ts`), and the rest wait.

**How it's doing:** `bash deploy/admin.sh check-stats` shows how many of its flags needed action. It only knows about what it flagged, so member reports still matter for what it misses.

To stop it, set `AI_CHECK=off` and run `ship.sh`. Bedrock stays set to keep nothing.

## Illegal pictures

For child sexual abuse material there is **Report and preserve**, under any picture an admin opens on a moderation page. It works whether or not the automatic check is on. It:

- hides the picture from everyone, admins included
- locks the account that uploaded it
- stops everything of theirs from being erased, including their sign-in email, even if they delete the account

It doesn't send a report. In the US that goes to the CyberTipline, at report.cybertip.org. `bash deploy/admin.sh holds` lists what is being kept, with the file's name in the pictures bucket and the ID of the sign-in, which you can look up in Cognito. `bash deploy/admin.sh release-hold <handle>` ends it, and the picture is then erased for good. Neither command shows the picture.

When the automatic check suspects such a picture, or Amazon refuses to look at one, it's hidden at once and only admins get a report. They can preserve it, or close it as a mistake, which erases it.

**Ask your lawyer before you rely on this:**

- Who may look at a suspected picture, and how, when the check's sentence isn't enough to decide?
- How long must it be kept? The law says one year from the report, and allows longer. Nothing here ends a hold by itself.
- Is this storage good enough? The law asks for a secure place, few people with access, and practices in line with the NIST Cybersecurity Framework.
- What else must be kept? The server's logs and the visitor's address are not part of this.
- May the person be told why their account is locked? For now they only read that something is being looked into.
- Does the privacy note need to say that content can be kept when the law requires it, even after an account is deleted?

## Bots (optional)

The site can run small programs that post on their own. The Norse pack has one, HavamalBot, which posts one stanza a day. It stays quiet until its account exists and it's switched on:

1. As an admin, open Settings, then **Create a bot**. Its handle must be the one in `bots` in `pack.ts`, which is `HavamalBot`.
2. Add its picture with the button under its name.
3. Open Moderation, then **Features**, and turn on HavamalBot. It's off to begin with.
4. Run `bash deploy/admin.sh run-bots` to post the first stanza now, or wait: it runs every day at about 16:00 UTC, and never posts twice in one UTC day.

You're responsible for the bots you create. If you stop being an admin, they stop too, until another admin takes them over. There are no keys to look after: each run gets its own, which is deleted when it finishes.

To stop a bot, turn it off under **Features**. What it already posted stays. Deleting it under Settings removes its posts too.

## Everyday use

| To do this | Run |
| --- | --- |
| Ship a new version | `bash deploy/ship.sh` |
| See the server's recent messages | `bash deploy/admin.sh logs` |
| Change something in `site.conf` | `bash deploy/create.sh` |
| Move to a server with the latest security updates (monthly is good) | `bash deploy/create.sh --new-server`, then `bash deploy/ship.sh`. The site is down in between, usually 10 minutes or so |

A release that doesn't start is undone by itself, and the previous version keeps running.

## Before real people join

- [ ] The privacy note says what's stored, who can see it, and that deleted accounts are erased within 30 days
- [ ] A second admin you trust
- [ ] A test restore of a database backup, so you know it works
- [ ] A plan for illegal images, checked by a lawyer, before you share the address: with open sign-up, strangers can upload from day one. US law can require a site to report child sexual abuse material it knows about to the CyberTipline and to preserve it, so ask about both. See "Illegal pictures" above for what the site does and what to ask
- [ ] Sign-in emails: Cognito's own sender stops at 50 a day, for sign-ups and password resets together. After that, nobody new can join until the next day. Before opening up, verify your domain in Amazon SES, get out of its sandbox, and fill in the two SES lines in `site.conf`
- [ ] Another developer has reviewed sign-in and permissions

## If something goes wrong

- **"You aren't signed in to AWS":** run `aws login` again. Sign-ins expire.
- **The browser says it can't connect, or warns about the certificate:** the DNS record is usually missing or still spreading. Check it, wait, and run `bash deploy/admin.sh logs`.
- **create.sh fails on the database, mentioning the free plan or backups:** new free-plan accounts can have limits. Upgrade to the paid plan, or set `BackupDays` to 1 in `deploy/site.yaml`.
- **No sign-in code arrives:** look in spam. The sender is `no-reply@verificationemail.com` until you set up SES.

## Taking it all down

This is deliberately not one command, because it destroys members' data.

1. In `deploy/site.yaml`, change the default of `Protected` to `false`. In `deploy/create.sh`, change `apply true` to `apply false`. Then run it.
2. Run `aws cloudformation delete-stack --stack-name site-YOUR_SITE`.
3. AWS keeps a final database snapshot, the sign-in accounts and both storage buckets. Delete those yourself in the console once you're sure.
