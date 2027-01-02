// Tries the picture check on the plain drawings in a site pack's check.ts. Nothing here comes from a member.
import sharp from 'sharp';
import { drawingSvg, rank, type PictureRules } from '../../packs/check.ts';
import { CannotAnswer } from './check.ts';
import type { PictureChecker } from './picture-check.ts';

/** `tooLow` and `tooHigh` are counts. Of those too high, `hidden` would have been taken down until a moderator looked. */
export interface Score { right: number; tooLow: number; tooHigh: number; hidden: number; total: number; wrong: string[] }

export async function scoreDrawings(checker: PictureChecker, { samples, concerns }: PictureRules): Promise<Score> {
  const score: Score = { right: 0, tooLow: 0, tooHigh: 0, hidden: 0, total: samples.length, wrong: [] };
  for (const sample of samples) {
    const { name, concern, from, to } = sample;
    const wanted = from === to ? from : `${from} to ${to}`;
    const look = await checker.look(await sharp(Buffer.from(drawingSvg(sample))).webp().toBuffer()).catch((error: unknown) => {
      if (error instanceof CannotAnswer) return null;
      throw error;
    });
    const got = look?.found.find((f) => f.id === concern);
    if (look && !look.child && got && rank(got.level) >= rank(from) && rank(got.level) <= rank(to)) { score.right++; continue; }
    // On the live site, one it can't answer goes to a moderator and stays up. Called a child, it's hidden.
    if (look?.child) { score.tooHigh++; score.hidden++; }
    else if (got && rank(got.level) < rank(from)) score.tooLow++;
    else if (got) { score.tooHigh++; if (rank(got.level) >= rank(concerns.find((c) => c.id === concern)!.hideAt)) score.hidden++; }
    score.wrong.push([
      `WRONG    ${name}: ${!look ? 'no answer' : look.child ? 'called it a child' : got?.level}, expected ${wanted}`,
      ...(look?.marks ? [`         it saw: ${look.marks.slice(0, 250)}`] : []), ...(got?.saw ? [`         it said: ${got.saw}`] : []),
    ].join('\n'));
  }
  return score;
}
