import pack from '@site-pack';
import themes from '@site-themes';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform, useColorScheme } from 'react-native';

export const SIZES = { small: 0.9, standard: 1, large: 1.15, larger: 1.3, largest: 1.5 };
export type TextSize = keyof typeof SIZES;
export type Mode = 'auto' | 'light' | 'dark';
interface Choices { theme: string; mode: Mode; size: TextSize }

// Kept on this device, not in the account: a phone and a laptop often need different settings.
const KEY = 'appearance';
const usual: Choices = { theme: themes.find((x) => x.look === pack.look)?.id ?? themes[0]!.id, mode: 'auto', size: 'standard' };
function saved(): Choices {
  if (Platform.OS !== 'web') return usual;
  try {
    const found = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Choices>;
    return {
      theme: themes.some((x) => x.id === found.theme) ? found.theme! : usual.theme, // a theme may have been retired
      mode: found.mode === 'light' || found.mode === 'dark' ? found.mode : 'auto',
      size: found.size && Object.hasOwn(SIZES, found.size) ? found.size : 'standard',
    };
  } catch { return usual; }
}

interface Value extends Choices { look: typeof pack.look; dark: boolean; scale: number; choose: (change: Partial<Choices>) => void }
const Context = createContext<Value | null>(null);
export const useAppearance = () => useContext(Context)!;
export const useLook = () => useAppearance().look;
export const useDark = () => useAppearance().dark;
/** Every theme a member can pick. */
export const themeChoices = themes.map((x): [string, string] => [x.id, x.label]);

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [choices, setChoices] = useState(saved);
  const device = useColorScheme() === 'dark';
  const choose = useCallback((change: Partial<Choices>) => setChoices((old) => {
    const next = { ...old, ...change };
    if (Platform.OS === 'web') try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* still applies until the page closes */ }
    return next;
  }), []);
  const dark = choices.mode === 'auto' ? device : choices.mode === 'dark';
  // Menus and scrollbars belong to the browser, so it needs telling too.
  useEffect(() => { if (Platform.OS === 'web') document.documentElement.style.colorScheme = dark ? 'dark' : 'light'; }, [dark]);
  const value = useMemo(() => ({ ...choices, look: themes.find((x) => x.id === choices.theme)!.look, dark, scale: SIZES[choices.size], choose }), [choices, dark, choose]);
  return <Context value={value}>{children}</Context>;
}
