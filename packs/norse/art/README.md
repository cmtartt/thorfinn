# Art and media

**Not covered by the repo's MIT license.** Each piece belongs to whoever made it, on the terms given in its credit. If you copy this repo, bring your own art.

| Folder | For | In the public repo? |
| --- | --- | --- |
| `art/` | Art you own or may share with anyone | Yes |
| `art-private/` | Shutterstock and other licensed art | No. Git ignores it, but `ship.sh` still sends it to the server |

Both are sorted the same way: `logo`, `banners`, `themes`, `toys`, `video`, `audio` and `misc`.

- **Back up `art-private/` yourself.** Git has no copy, so deleting the project folder deletes it.
- **Dropping a file in doesn't put it on the site.** Visitors can only load a file that `pack.ts` names, with its credit. The rest of `art-private/` sits on the server where no web address reaches it.
- **Use a web-size copy** of anything that goes on the site, since visitors can save what they can see. Keep the full-size original out of `pack.ts`.
- **No stock art in `logo/`, and none for the tab icon.** Shutterstock doesn't allow its images in a logo or trademark.
- **Credit everything in `art/`,** in `pack.ts` if the site uses it or in `CREDITS.md` if not. `ship.sh` stops if a credit is missing.
- **Video and audio:** short clips only. Host long videos elsewhere.
- **Names:** letters, digits, `-` and `_`, with no spaces, such as `banners/longship_wide.webp`.

In `pack.ts`, a file is written with its folders:

```ts
logo: { file: 'art/logo/raven.svg', alt: 'A raven', madeBy: 'Name', source: 'Commissioned', license: 'Full rights', humanMade: true, test: false },
```

If a file is missing, the site shows its plain look instead. `ship.sh` stops and names it, so a deploy from a computer without your private art can't blank it by accident. `--trial` ships anyway.
