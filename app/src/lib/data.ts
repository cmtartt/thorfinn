import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { api, type Page } from './api.ts';

/** Loads one thing, and again whenever the screen comes back into view. */
export function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const result = await api<T>('GET', path);
      if (mine === latest.current) { setData(result); setError(null); }
    } catch (e) { if (mine === latest.current) { setError(e); setData(null); } }
  }, [path]);
  useFocusEffect(useCallback(() => { void reload(); return () => { latest.current++; }; }, [reload]));
  return { data, error, reload };
}

/** Loads a list a page at a time. */
export function useList<T extends { id: string }>(path: string) {
  const [items, setItems] = useState<T[] | null>(null);
  const [first, setFirst] = useState<Page<T> | null>(null); // the newest page as it came, for lists that say more than their items
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);
  const fetchPage = useCallback(async (cursor: string | null) => {
    const mine = ++latest.current;
    setBusy(true);
    try {
      const page = await api<Page<T>>('GET', cursor ? `${path}${path.includes('?') ? '&' : '?'}cursor=${encodeURIComponent(cursor)}` : path);
      if (mine !== latest.current) return;
      setItems((old) => cursor && old ? [...old, ...page.items.filter((n) => !old.some((o) => o.id === n.id))] : page.items);
      setNext(page.next);
      if (!cursor) setFirst(page);
      setError(null);
    } catch (e) { if (mine === latest.current) setError(e); }
    finally { if (mine === latest.current) setBusy(false); }
  }, [path]);
  const loading = useRef<Promise<void> | null>(null);
  const newest = useRef(0);
  const reload = useCallback(() => { newest.current++; return (loading.current = fetchPage(null)); }, [fetchPage]);
  /** Puts what's new on top, and keeps everything further down that was already loaded. */
  const freshen = useCallback(async () => {
    if (!first) return reload();
    const mine = ++newest.current;
    await loading.current;
    const page = await api<Page<T>>('GET', path).catch(() => null);
    if (!page || mine !== newest.current) return;
    setError(null);
    setItems((old) => [...page.items, ...(old ?? []).filter((o) => !page.items.some((n) => n.id === o.id))]);
    setFirst(page);
  }, [path, first, reload]);
  const more = useCallback(() => fetchPage(next), [fetchPage, next]);
  const drop = useCallback((id: string) => setItems((old) => old?.filter((i) => i.id !== id) ?? null), []);
  const add = useCallback((item: T) => setItems((old) => [...(old ?? []), item]), []);
  useFocusEffect(useCallback(() => { void reload(); return () => { latest.current++; newest.current++; }; }, [reload]));
  return { items, first, next, error, busy, reload, more, drop, add, freshen };
}

/** Goes back, or somewhere sensible when the page was opened directly. */
export function useBack(otherwise: Href) {
  const router = useRouter();
  return () => (router.canGoBack() ? router.back() : router.replace(otherwise));
}

/** Runs one action at a time, so a double click can't send twice. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const running = useRef(false);
  const run = useCallback(async (work: () => Promise<unknown>) => {
    if (running.current) return false;
    running.current = true;
    setBusy(true); setError(null);
    try { await work(); return true; } catch (e) { setError(e); return false; }
    finally { running.current = false; setBusy(false); }
  }, []);
  return { busy, error, run, clear: useCallback(() => setError(null), []) };
}

/** Tells the main page that someone chose it from the menu, which is different from coming back to it. */
const homeListeners = new Set<() => void>();
export const goHome = () => homeListeners.forEach((f) => f());
export const onHome = (listener: () => void) => { homeListeners.add(listener); return () => { homeListeners.delete(listener); }; };

/** Puts text into the main page's composer, after anything already typed there. */
let draft = '';
const draftListeners = new Set<() => void>();
export const startPost = (text: string) => { draft = text; draftListeners.forEach((f) => f()); };
export function onDraft(use: (text: string) => void) {
  const take = () => { if (draft) { const text = draft; draft = ''; use(text); } };
  take();
  draftListeners.add(take);
  return () => { draftListeners.delete(take); };
}
