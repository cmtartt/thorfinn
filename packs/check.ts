// What the automatic check looks for, per site. Only the server reads this: it isn't part of the app people
// download, so nobody can read it there and write around it.
import { z } from 'zod';
import { loadPack } from './index.ts';
import norse from './norse/check.ts';
import placeholder from './placeholder/check.ts';

const line = z.string().trim().min(1).max(500);
/** `reason` is one of the pack's report reasons, or null when nobody needs to look. */
const example = z.strictObject({ text: line, reason: z.string().nullable() });
const LEVELS = ['none', 'low', 'medium', 'high'] as const;
export type Level = (typeof LEVELS)[number];
export const rank = (level: Level) => LEVELS.indexOf(level);
const lines = z.array(line).min(1).max(12);
/** One thing pictures are checked for. The three lists say what each level means, so they are the thresholds. */
const concern = z.strictObject({
  id: z.string().regex(/^[a-z_]{2,20}$/), label: z.string().min(1).max(60), // moderators see the label
  reason: z.string(),           // the report reason it goes under
  low: lines, medium: lines, high: lines,
  queueAt: z.enum(['low', 'medium', 'high']), // from this level, a moderator is asked to look
  hideAt: z.enum(['low', 'medium', 'high']),  // from this level, it is hidden until they have
}).refine((c) => rank(c.queueAt) <= rank(c.hideAt), 'hideAt is below queueAt: a hidden picture always goes to a moderator');
/** A few plain strokes (an SVG path in a 100 by 100 square), to test how well it tells shapes apart. */
const drawing = z.strictObject({
  name: line, path: z.string().regex(/^[MLZ\d .]+$/), concern: z.string(), from: z.enum(LEVELS), to: z.enum(LEVELS),
  width: z.number().min(1).max(20).default(5), // how thick the strokes are
  dark: z.boolean().default(false),            // white on black instead of black on white
});
export const drawingSvg = ({ path, width, dark }: z.infer<typeof drawing>) => {
  const [paper, ink] = dark ? ['black', 'white'] : ['white', 'black'];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 100 100"><rect width="100" height="100" fill="${paper}"/><path d="${path}" fill="none" stroke="${ink}" stroke-width="${width}"/></svg>`;
};
/** Has the model say what it sees before it judges. `separately` asks that first, in a request that names no concerns, so it can't see what it expects. That doubles the cost. */
const describe = z.strictObject({ ask: line, separately: z.boolean().default(false) });
/** Another version of the picture rules to try. It is never used on members' pictures, and whatever it leaves out stays as it is. */
const trial = z.strictObject({
  name: line, describe: describe.optional(), allow: z.array(line).min(1).max(30).optional(),
  levels: z.record(z.string(), z.strictObject({ low: lines.optional(), medium: lines.optional(), high: lines.optional() })).default({}), // by concern
});
const schema = z.strictObject({
  reviewed: z.boolean(),        // someone who knows the community has read and approved all of this
  about: z.string().trim().min(1).max(1000),
  flag: z.array(line).min(1).max(30),
  allow: z.array(line).min(1).max(30),
  examples: z.array(example).max(40),   // shown to the model
  samples: z.array(example).min(1).max(200), // never shown to it; used to test how well it does
  dailyLimit: z.int().min(1).max(20_000),
  pictures: z.strictObject({
    concerns: z.array(concern).min(1).max(10).refine((list) => new Set(list.map((c) => c.id)).size === list.length, 'each id can be used once'),
    allow: z.array(line).min(1).max(30),
    describe: describe.optional(),
    samples: z.array(drawing).max(50),
    trials: z.array(trial).max(8).default([]), // `deploy/admin.sh try-pictures` scores each one on the drawings
    dailyLimit: z.int().min(1).max(20_000),
  }),
});
export type PictureRules = CheckRules['pictures'];
export type CheckRules = z.infer<typeof schema>;
/** What a pack writes: the same, but it can leave out anything with a default. */
export type CheckRulesInput = z.input<typeof schema>;
const all: Record<string, CheckRulesInput> = { norse, placeholder };

export function loadCheck(name = process.env.SITE_PACK): CheckRules {
  const pack = loadPack(name);
  const rules = schema.parse(all[name!]);
  const known = new Set(pack.content.reportReasons.map((r) => r.id));
  const shown = new Set(rules.examples.map((e) => e.text));
  for (const { text, reason } of [...rules.examples, ...rules.samples]) if (reason !== null && !known.has(reason)) throw new Error(`Unknown report reason "${reason}" for: ${text}`);
  for (const { text } of rules.samples) if (shown.has(text)) throw new Error(`A sample is also an example, so it tests nothing: ${text}`);
  for (const { id, reason } of rules.pictures.concerns) if (!known.has(reason)) throw new Error(`Unknown report reason "${reason}" for pictures: ${id}`);
  for (const { name, concern } of rules.pictures.samples) if (!rules.pictures.concerns.some((c) => c.id === concern)) throw new Error(`Unknown concern "${concern}" for the drawing: ${name}`);
  for (const { name, levels } of rules.pictures.trials) for (const id of Object.keys(levels)) if (!rules.pictures.concerns.some((c) => c.id === id)) throw new Error(`Unknown concern "${id}" in the version: ${name}`);
  return rules;
}

/** The rules with one trial's changes made. */
export function withTrial(rules: CheckRules, { describe, allow, levels }: CheckRules['pictures']['trials'][number]): CheckRules {
  const { pictures } = rules;
  return { ...rules, pictures: {
    ...pictures, describe: describe ?? pictures.describe, allow: allow ?? pictures.allow,
    concerns: pictures.concerns.map((c) => ({ ...c, ...levels[c.id] })),
  } };
}
