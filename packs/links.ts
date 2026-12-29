// Finds web addresses in what people write. Nothing is stored: older posts get links too.
export interface Piece { text: string; url?: string }

// Without http:// or www, an address only counts if it ends in one of these. Endings that are also file names or
// ordinary words (.md, .py, .so) are left out, so "notes.md" doesn't turn into a link to somebody's site.
const ENDINGS = new Set(`com net org edu gov int info biz io app dev blog shop store online site xyz social club live news art page wiki tech cloud
  world earth church museum events community academy press radio space studio video games tv me co us uk ca au nz ie is no se dk fi fo gl de at ch nl be fr es pt it eu
  pl cz sk hu ro bg gr hr si lt lv ee lu li mx br ar cl za in jp kr il`.split(/\s+/));
const LIMIT = 2000;
const SHOWN = 60;

// Stops at spaces, angle brackets, curly and straight quotes, and invisible characters that could disguise an address.
const CANDIDATE = /https?:\/\/[^\s<>"\u201c\u201d\p{Cc}\p{Cf}]+|(?<![\p{L}\p{N}_@.\/:-])(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+\p{L}{2,}(?![\p{L}\p{N}_@-])(?::\d{1,5})?(?:[\/?#][^\s<>"\u201c\u201d\p{Cc}\p{Cf}]*)?/giu;

/** Punctuation after an address belongs to the sentence. A closing bracket stays if it was opened inside. */
function trim(text: string): string {
  for (;;) {
    const last = text.at(-1)!;
    const open = { ')': '(', ']': '[', '}': '{' }[last];
    if (open ? text.split(last).length > text.split(open).length : /[.,;:!?'\u2019\u2026*_~|]/.test(last)) text = text.slice(0, -1);
    else return text;
  }
}

function address(text: string): string | null {
  if (text.length > LIMIT) return null;
  const full = /^https?:\/\//i.test(text);
  try {
    const url = new URL(full ? text : `https://${text}`);
    // https://bank.com@elsewhere.com goes to elsewhere.com, so it stays plain text.
    if (url.username || url.password || !url.hostname.includes('.')) return null;
    const typed = text.replace(/^https?:\/\//i, '').split(/[\/?#:]/)[0]!;
    // Letters from other alphabets can pass for Latin ones. Accented Latin, such as \u00fe and \u00f6, is fine.
    if (/[^\x21-\x7e\u00c0-\u024f]/.test(typed)) return null;
    if (!full && !/^www\./i.test(typed) && !ENDINGS.has(typed.split('.').at(-1)!)) return null;
    return url.href;
  } catch { return null; }
}

export function findLinks(text: string): Piece[] {
  const pieces: Piece[] = [];
  let done = 0;
  for (const match of text.matchAll(CANDIDATE)) {
    const found = trim(match[0]);
    const url = address(found);
    if (!url) continue;
    if (match.index > done) pieces.push({ text: text.slice(done, match.index) });
    pieces.push({ text: found, url });
    done = match.index + found.length;
  }
  if (done < text.length) pieces.push({ text: text.slice(done) });
  return pieces;
}

/** Shortens a long address for the screen, but never hides any of the site's name. */
export function shortAddress(text: string): string {
  const host = /^(?:https?:\/\/)?[^\/?#]*/i.exec(text)![0].length;
  const keep = Math.max(SHOWN, host);
  return text.length > keep + 1 ? `${text.slice(0, keep)}\u2026` : text;
}
