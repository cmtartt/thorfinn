import pack from '@site-pack';
import themes from '@site-themes'; // empty in real builds
import { Platform, useColorScheme } from 'react-native';

export type Mode = 'auto' | 'light' | 'dark';
const canSwitch = themes.length > 0 && Platform.OS === 'web';
const read = (key: string) => { try { return canSwitch ? localStorage.getItem(key) : null; } catch { return null; } };

const chosen = themes.find((x) => x.id === read('test-theme'));
/** The look in use: the site's own, or the one picked in the test build. */
export const look = chosen?.look ?? pack.look;
const mode = (read('test-mode') ?? 'auto') as Mode;
export function useDark(): boolean {
  const device = useColorScheme() === 'dark';
  return mode === 'auto' ? device : mode === 'dark';
}

/** For the test build's switcher. Null when there is nothing to switch. */
export const switcher = canSwitch ? {
  themes: themes.map((x): [string, string] => [x.id, x.label]),
  theme: chosen?.id ?? themes.find((x) => x.look === pack.look)?.id ?? themes[0]!.id,
  mode,
  // Reloading is the simple way to be sure nothing keeps an old color.
  pick(key: 'theme' | 'mode', value: string) { localStorage.setItem(`test-${key}`, value); location.reload(); },
} : null;
