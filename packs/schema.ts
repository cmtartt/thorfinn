// The shape of a site pack: everything that makes one community's site its own.
// Unknown keys are rejected, so a pack can't quietly "turn off" a safety feature.
import { z } from 'zod';
import { defaultMessages, type MessageKey } from './messages.ts';

const color = z.string().regex(/^#[0-9a-f]{6}$/i, 'use a six-digit hex color');
const word = z.string().trim().min(1).max(60);

// Plain text, or text with some of its words made into a link.
const guideline = z.string().min(1).max(500);
const linkedGuideline = z.strictObject({
  text: guideline,
  link: z.strictObject({ words: word, url: z.url({ protocol: /^https$/, error: 'use a full address that starts with https://' }) }),
}).refine((g) => g.text.includes(g.link.words), { path: ['link', 'words'], error: 'these words must appear in the text, exactly as written' });

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const palette = z.strictObject({
  background: color, surface: color, text: color, mutedText: color,
  primary: color, onPrimary: color, danger: color, onDanger: color, border: color,
  link: color,                              // links, and anything about groups
  circle: color,                            // anything about circles
  nav: color, onNav: color, navMuted: color, navActive: color, // the main menu
  input: color, inputBorder: color, focus: color,              // boxes to type in
}).superRefine((p, ctx) => {
  const pairs = [
    ['text', 'background'], ['text', 'surface'], ['mutedText', 'background'], ['mutedText', 'surface'],
    ['onPrimary', 'primary'], ['onDanger', 'danger'], ['danger', 'background'], ['danger', 'surface'],
    ['link', 'background'], ['link', 'surface'], ['circle', 'background'], ['circle', 'surface'],
    ['onNav', 'nav'], ['navMuted', 'nav'], ['onNav', 'navActive'], ['text', 'input'], ['mutedText', 'input'],
  ] as const;
  // Edges and shapes need less than text does, but they must still be findable.
  const shapes = [
    ['inputBorder', 'background'], ['inputBorder', 'surface'], ['inputBorder', 'input'], ['focus', 'background'], ['focus', 'surface'], ['primary', 'background'], ['primary', 'surface'],
  ] as const;
  for (const [least, list] of [[4.5, pairs], [3, shapes]] as const) {
    for (const [fg, bg] of list) {
      const ratio = contrast(p[fg], p[bg]);
      if (ratio < least) ctx.addIssue({ code: 'custom', path: [fg], message: `too faint on ${bg}: ${ratio.toFixed(1)}:1, needs ${least}:1` });
    }
  }
});

export const lookSchema = z.strictObject({
  light: palette,
  dark: palette,
  fonts: z.strictObject({ heading: word, body: word }),
  cornerRadius: z.number().min(0).max(32),
  spacingUnit: z.number().min(2).max(12),
  // Colors a circle's leaders can pick from. A fixed set keeps every page readable.
  accents: z.array(z.strictObject({ id: z.string().regex(/^[a-z_]{2,20}$/), label: word, light: color, dark: color })).min(1).max(12),
}).superRefine((look, ctx) => {
  look.accents.forEach((a, i) => {
    for (const mode of ['light', 'dark'] as const) {
      const ratio = contrast(a[mode], look[mode].surface);
      if (ratio < 4.5) ctx.addIssue({ code: 'custom', path: ['accents', i, mode], message: `too faint: ${ratio.toFixed(1)}:1, needs 4.5:1` });
    }
  });
});

/** A graphic made by a person, with its credit. Test art is allowed while building, never at launch. */
const art = z.strictObject({
  // In the pack's art/ folder, or art-private/ for licensed art that must stay out of a public repo.
  file: z.string().regex(/^art(-private)?\/(logo|banners|themes|toys|video|audio|misc)\/[\w-]+\.(svg|png|webp|jpe?g|ico)$/, 'use a path such as art/banners/name.webp'),
  alt: z.string().min(1).max(200),
  madeBy: z.string().min(1), source: z.string().min(1), license: z.string().min(1),
  humanMade: z.literal(true),
  test: z.boolean(),
}).nullable();

export const sitePackSchema = z.strictObject({
  identity: z.strictObject({
    name: word,
    shortName: z.string().trim().min(1).max(12),
    webOrigin: z.url().refine((u) => new URL(u).origin === u, 'origin only, with no path or trailing slash'),
    emailSender: z.email(),
  }),
  look: lookSchema,
  // Null until the real thing exists; the site's name is shown as text instead.
  art: z.strictObject({ logo: art, tabIcon: art }),
  // Code always says group, moderator, post. Only these labels reach a screen.
  words: z.strictObject({
    group: word, groups: word, member: word, members: word,
    groupOwner: word, groupModerator: word, circle: word, circles: word, circleOwner: word, circleModerator: word, siteModerator: word, siteAdmin: word,
    post: word, posts: word, comment: word, comments: word,
    friend: word, friends: word, follow: word, following: word, followers: word,
    block: word, mute: word, report: word, feed: word,
  }),
  // How members can react to posts and comments, in the order shown. An empty list turns reactions off.
  // Keep the id when renaming one: it's what is stored. Reactions that are taken out stop showing.
  reactions: z.array(z.strictObject({
    id: z.string().regex(/^[a-z_]{2,20}$/), label: word,
    icon: z.string().regex(/^[a-z0-9-]+$/).optional(), // a Material Icons name
    emoji: z.string().min(1).max(16).optional(),
  }).refine((r) => !r.icon !== !r.emoji, 'needs an icon or an emoji, not both')).max(8)
    .refine((list) => new Set(list.map((r) => r.id)).size === list.length, 'each id can be used once'),
  // Small extras behind a floating button, in the order shown. With none, there is no button. Each id must match a
  // screen in the pack's own toys/index.ts. A `wide` one gets more room on big screens.
  toys: z.array(z.strictObject({ id: z.string().regex(/^[a-z_]{2,20}$/), label: word, icon: z.string().regex(/^[a-z0-9-]+$/), wide: z.boolean().optional() })).max(8)
    .refine((list) => new Set(list.map((x) => x.id)).size === list.length, 'each id can be used once'),
  // Programs in the pack's bots/ folder that the server runs once a day, each as the bot account with that handle.
  // Nothing runs until an admin creates that account under Settings. With a flag, that must be on too.
  bots: z.array(z.strictObject({ handle: z.string().regex(/^[A-Za-z0-9_]{3,30}$/), script: z.string().regex(/^[\w-]+\.ts$/), flag: z.string().optional() })).max(10),
  // Feature flags: things an admin can switch on and off under Moderation. Every flag starts off. Keep the id when
  // renaming one: it's what is stored.
  flags: z.array(z.strictObject({ id: z.string().regex(/^[a-z_]{2,40}$/), label: word, about: z.string().min(1).max(300) })).max(50)
    .refine((list) => new Set(list.map((f) => f.id)).size === list.length, 'each id can be used once'),
  // Optional replacements for the app's standard sentences; see messages.ts.
  messages: z.partialRecord(z.enum(Object.keys(defaultMessages) as [MessageKey, ...MessageKey[]]), z.string().min(1).max(500)),
  content: z.strictObject({
    welcome: z.string().min(1).max(2000),
    guidelines: z.array(z.union([guideline, linkedGuideline])).min(1),
    reportReasons: z.array(z.strictObject({ id: z.string().regex(/^[a-z_]{2,40}$/), label: word })).min(1),
    privacyNote: z.string().min(1).max(10_000),
    officialAccountHandle: z.string().regex(/^[A-Za-z0-9_]{3,30}$/),
    appealContact: z.email(),
    starterGroups: z.array(z.strictObject({ name: word, description: z.string().max(2000) })),
  }),
  settings: z.strictObject({
    // The platform has no protections designed for minors, so packs can't go lower.
    minimumAge: z.int().min(18).max(99),
    // True: joining needs a single-use code from staff. False: anyone can join, and invites don't exist anywhere on the site.
    inviteOnly: z.boolean(),
    inviteValidDays: z.int().min(1).max(90),
    features: z.strictObject({ groups: z.boolean(), circles: z.boolean(), comments: z.boolean() }),
    limits: z.strictObject({
      bio: z.int().min(1).max(1000),
      post: z.int().min(1).max(5000),
      comment: z.int().min(1).max(2000),
      message: z.int().min(1).max(2000),
    }),
  }),
}).refine((p) => p.bots.every((b) => !b.flag || p.flags.some((f) => f.id === b.flag)), 'a bot names a flag that is not in flags');

export type SitePack = z.infer<typeof sitePackSchema>;

/** A swappable look: colors, fonts and corners. Spacing always comes from the site's default theme. */
export interface Theme { id: string; label: string; look: z.infer<typeof lookSchema> }
