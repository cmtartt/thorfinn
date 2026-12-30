// npm run launch-check. Finds what must not reach real members: test art, uncredited art and placeholder text.
import { readdir, readFile, stat } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { loadCheck, type CheckRules } from '../../packs/check.ts';
import { loadPack } from '../../packs/index.ts';

export async function launchProblems(pack: ReturnType<typeof loadPack>, packFolder: URL, check: Pick<CheckRules, 'reviewed'> | null = null, credits = ''): Promise<string[]> {
  const problems: string[] = [];
  const credited = new Set<string>();
  for (const [name, piece] of Object.entries(pack.art)) {
    if (!piece) continue;
    credited.add(piece.file);
    if (piece.test) problems.push(`art.${name} is test art`);
    if (!await stat(new URL(piece.file, packFolder)).then((s) => s.isFile(), () => false)) problems.push(`art.${name} points to ${piece.file}, which isn't there`);
  }
  // Everything in art/ is public with the repo, so it needs a credit even if the site doesn't use it. art-private/ isn't.
  const files = (await readdir(new URL('art/', packFolder), { recursive: true, withFileTypes: true }).catch(() => []))
    .filter((f) => f.isFile() && !f.name.startsWith('.') && f.name !== 'README.md')
    .map((f) => pathToFileURL(`${f.parentPath}/${f.name}`).href.slice(packFolder.href.length)).map(decodeURIComponent).sort();
  for (const file of files) if (!credited.has(file) && !credits.includes(file)) problems.push(`${file} has no credit in the pack or CREDITS.md`);
  const texts: [string, string][] = [
    ['identity.name', pack.identity.name], ['identity.webOrigin', pack.identity.webOrigin], ['identity.emailSender', pack.identity.emailSender],
    ['content.appealContact', pack.content.appealContact], ['content.privacyNote', pack.content.privacyNote], ['content.welcome', pack.content.welcome],
  ];
  for (const [where, text] of texts) {
    if (/\bexample\.(com|org|net)\b/i.test(text)) problems.push(`${where} still uses an example address`);
    if (/\b(DRAFT|placeholder|working title|TODO)\b/i.test(text)) problems.push(`${where} still says it's a draft`);
  }
  // The note has to be true, and nobody should be judged by rules no person has approved.
  if (check) {
    if (!/\bautomat(ic|ed|ically)\b/i.test(pack.content.privacyNote)) problems.push("content.privacyNote doesn't mention the automatic check, which is on");
    else if (!/\b(picture|photo|image)s?\b/i.test(pack.content.privacyNote)) problems.push("content.privacyNote doesn't say that the automatic check looks at pictures too");
    if (!check.reviewed) problems.push('check.ts has not been approved: read it, edit it, then set reviewed to true');
  }
  return problems;
}

if (process.argv[1]?.endsWith('launch-check.ts')) {
  const problems = await launchProblems(loadPack(), new URL(`../../packs/${process.env.SITE_PACK}/`, import.meta.url), process.env.AI_CHECK === 'on' ? loadCheck() : null,
    await readFile(new URL('../../CREDITS.md', import.meta.url), 'utf8'));
  if (problems.length) {
    console.log(`Not ready for real members:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    process.exitCode = 1;
  } else console.log('Ready: no test art, every graphic is credited, and no placeholder text.');
}
