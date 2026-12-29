// The owner's citation format, shared by the toy and the bot.
import { stanzas, type Stanza } from './stanzas.ts';

export const translations = { bellows: 'Bellows', bray: 'Bray' } as const;
export type Translation = keyof typeof translations;

/** Curly quotes. Apostrophes are the only single quotes in these texts, so 'gainst and 'neath come out right too. */
export const smartQuotes = (text: string) => text.replaceAll("'", '\u2019').replace(/^"|(?<![\p{L}\p{N}\u2019.,;:!?])"(?=["\u2019(\p{L}])/gu, '\u201c').replaceAll('"', '\u201d');

/** “Cattle die, …” - Havamal Stanza 77 (Bellows). The number is the verse's own, never its place in a list. */
export const cite = (stanza: Stanza, translation: Translation) =>
  smartQuotes(`"${stanza[translation]}" - Havamal Stanza ${stanza.verse} (${translations[translation]})`);

/** The verse a citation is for, or null if the text isn't one. */
export function citedVerse(text: string): number | null {
  const found = /- Havamal Stanza (\d{1,3}) \(\w+\)$/.exec(text);
  return found ? Number(found[1]) : null;
}
/** The verse after this one, starting over at the end. */
export const nextStanza = (verse: number | null): Stanza => stanzas.find((s) => s.verse === (verse ?? 0) + 1) ?? stanzas[0]!;
export { stanzas, type Stanza };
