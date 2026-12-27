// What the automatic check looks for, per site. Only the server reads this: it isn't part of the app people
// download, so nobody can read it there and write around it.
import { z } from 'zod';
import { loadPack } from './index.ts';
import norse from './norse/check.ts';
import placeholder from './placeholder/check.ts';

const line = z.string().trim().min(1).max(500);
/** `reason` is one of the pack's report reasons, or null when nobody needs to look. */
const example = z.strictObject({ text: line, reason: z.string().nullable() });
const schema = z.strictObject({
  reviewed: z.boolean(),        // someone who knows the community has read and approved all of this
  about: z.string().trim().min(1).max(1000),
  flag: z.array(line).min(1).max(30),
  allow: z.array(line).min(1).max(30),
  examples: z.array(example).max(40),   // shown to the model
  samples: z.array(example).min(1).max(200), // never shown to it; used to test how well it does
  dailyLimit: z.int().min(1).max(20_000),
});
export type CheckRules = z.infer<typeof schema>;
const all: Record<string, CheckRules> = { norse, placeholder };

export function loadCheck(name = process.env.SITE_PACK): CheckRules {
  const pack = loadPack(name);
  const rules = schema.parse(all[name!]);
  const known = new Set(pack.content.reportReasons.map((r) => r.id));
  const shown = new Set(rules.examples.map((e) => e.text));
  for (const { text, reason } of [...rules.examples, ...rules.samples]) if (reason !== null && !known.has(reason)) throw new Error(`Unknown report reason "${reason}" for: ${text}`);
  for (const { text } of rules.samples) if (shown.has(text)) throw new Error(`A sample is also an example, so it tests nothing: ${text}`);
  return rules;
}
