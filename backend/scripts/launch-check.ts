// npm run launch-check. Finds what must not reach real members: test art, uncredited art and placeholder text.
import { readdir } from 'node:fs/promises';
import { loadPack } from '../../packs/index.ts';

export async function launchProblems(pack: ReturnType<typeof loadPack>, artFolder: URL): Promise<string[]> {
  const problems: string[] = [];
  const credited = new Set<string>();
  const files = (await readdir(artFolder).catch(() => [])).filter((f) => !f.startsWith('.'));
  for (const [name, piece] of Object.entries(pack.art)) {
    if (!piece) continue;
    credited.add(piece.file);
    if (piece.test) problems.push(`art.${name} is test art`);
    if (!files.includes(piece.file)) problems.push(`art.${name} points to ${piece.file}, which isn't in the art folder`);
  }
  for (const file of files) if (!credited.has(file)) problems.push(`art/${file} has no credit in the pack`);
  const texts: [string, string][] = [
    ['identity.name', pack.identity.name], ['identity.webOrigin', pack.identity.webOrigin], ['identity.emailSender', pack.identity.emailSender],
    ['content.appealContact', pack.content.appealContact], ['content.privacyNote', pack.content.privacyNote], ['content.welcome', pack.content.welcome],
  ];
  for (const [where, text] of texts) {
    if (/\bexample\.(com|org|net)\b/i.test(text)) problems.push(`${where} still uses an example address`);
    if (/\b(DRAFT|placeholder|working title|TODO)\b/i.test(text)) problems.push(`${where} still says it's a draft`);
  }
  return problems;
}

if (process.argv[1]?.endsWith('launch-check.ts')) {
  const problems = await launchProblems(loadPack(), new URL(`../../packs/${process.env.SITE_PACK}/art/`, import.meta.url));
  if (problems.length) {
    console.log(`Not ready for real members:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    process.exitCode = 1;
  } else console.log('Ready: no test art, every graphic is credited, and no placeholder text.');
}
