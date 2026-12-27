import pack from '@site-pack';
import { defaultMessages, type MessageKey } from '../../../packs/messages.ts';

type Word = keyof typeof pack.words;
/** Finds a sentence and fills in the site's own words. */
export function t(key: MessageKey, values: Record<string, string | number> = {}): string {
  const template: string = pack.messages[key] ?? defaultMessages[key];
  return template.replace(/\{(\w+)(~?)\}/g, (_all, name: string, lower: string) => {
    const value = String(values[name] ?? pack.words[name as Word] ?? '');
    return lower ? value.toLowerCase() : value;
  });
}
export const words = pack.words;

const ago = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'narrow' });
export function when(iso: string): string {
  const seconds = (new Date(iso).getTime() - Date.now()) / 1000;
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [['minute', 60], ['hour', 3600], ['day', 86_400]];
  if (seconds > -60) return ago.format(0, 'second');
  if (seconds < -7 * 86_400) return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const [unit, size] = steps.findLast(([, s]) => -seconds >= s)!;
  return ago.format(Math.ceil(seconds / size), unit);
}
export const monthYear = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
