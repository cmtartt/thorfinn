// Which art files a site really uses. Only these are ever given a web address: owning a license to show a picture
// is not a license to hand out everything in the folder.
import type { SitePack } from './schema.ts';

export const usedArt = (pack: Pick<SitePack, 'art'>): string[] =>
  [...new Set(Object.values(pack.art).flatMap((piece) => piece ? [piece.file] : []))];
