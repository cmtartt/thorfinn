import { sitePackSchema, type SitePack } from './schema.ts';
import norse from './norse/pack.ts';
import placeholder from './placeholder/pack.ts';

// Adding a community: create its folder, then add one line here.
const packs: Record<string, SitePack> = { norse, placeholder };

export const packNames = Object.keys(packs);

/** Loads and validates a pack. A bad pack stops the site from starting. */
export function loadPack(name = process.env.SITE_PACK): SitePack {
  if (!name) throw new Error(`Set SITE_PACK to one of: ${packNames.join(', ')}`);
  if (!Object.hasOwn(packs, name)) throw new Error(`Unknown site pack "${name}". Known: ${packNames.join(', ')}`);
  return sitePackSchema.parse(packs[name]);
}
export type { SitePack };
