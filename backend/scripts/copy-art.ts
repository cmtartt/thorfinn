// node backend/scripts/copy-art.ts <web folder>. ship.sh runs it to add the art the pack names to the built site.
import { cp } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { usedArt } from '../../packs/art.ts';
import { loadPack } from '../../packs/index.ts';

/** Returns the files that aren't there. The app shows its plain look in their place. */
export async function copyArt(pack: Parameters<typeof usedArt>[0], packFolder: URL, webFolder: URL): Promise<string[]> {
  const missing: string[] = [];
  for (const file of usedArt(pack)) {
    await cp(new URL(file, packFolder), new URL(file, webFolder)).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'ENOENT') throw e;
      missing.push(file);
    });
  }
  return missing;
}

if (process.argv[1]?.endsWith('copy-art.ts')) {
  if (!process.argv[2]) throw new Error('Say which folder: node backend/scripts/copy-art.ts <web folder>');
  const missing = await copyArt(loadPack(), new URL(`../../packs/${process.env.SITE_PACK}/`, import.meta.url), pathToFileURL(`${process.argv[2]}/`));
  for (const file of missing) console.log(`Not in this copy, so the site goes without it: ${file}`);
}
