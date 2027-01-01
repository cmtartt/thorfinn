// Keeps the numbers up to date while the app is open. The server says when to look (backend/src/live.ts), and this asks
// the usual way. While there is no connection it asks once a minute instead, before each new try.
import { AppState } from 'react-native';
import { openLive } from './api.ts';

const MINUTE = 60_000;
const LIVE_RECHECK = 5 * MINUTE; // for the few things nobody is signalled about, such as a comment being deleted
const SILENCE = 75_000;          // the server says something every 30 seconds
const SETTLED = 30_000;
const OUT = 4001;                // closed because of a ban, a deleted account or signing out

/** Tells an open notifications page that there is something new. */
const newsListeners = new Set<() => void>();
export const onNews = (listener: () => void) => { newsListeners.add(listener); return () => { newsListeners.delete(listener); }; };

/** Tells an open Messages page or conversation to look again. */
const chatListeners = new Set<() => void>();
export const onChat = (listener: () => void) => { chatListeners.add(listener); return () => { chatListeners.delete(listener); }; };
type Signal = 'news' | 'counts' | 'chat';

/** `refresh` asks who we are and what is waiting, and says whether that worked. Returns a way to stop. */
export function startLive(refresh: () => Promise<boolean>): () => void {
  let socket: WebSocket | null = null;
  let ready = 0;      // since when it has worked, or 0
  let heard = 0;
  let asked = Date.now();
  let tries = 0;
  let lastOut = 0;
  let nextTry = 0;    // when to try again, or 0 while connecting or connected
  const missed = new Set<Signal>(); // what came while nobody was looking
  let busy = false;
  let stopped = false;
  const looking = () => AppState.currentState === 'active';
  const ask = () => { asked = Date.now(); return refresh(); };

  const take = (...what: Signal[]) => {
    for (const w of what) missed.add(w);
    if (!looking()) return;
    void ask();
    if (missed.has('news')) newsListeners.forEach((f) => f());
    if (missed.has('chat')) chatListeners.forEach((f) => f());
    missed.clear();
  };
  const lost = (code?: number) => {
    const old = socket;
    socket = null;
    if (old) { old.onopen = old.onmessage = old.onclose = old.onerror = null; old.close(); }
    if (ready && Date.now() - ready > SETTLED) tries = 0;
    // Show it right away, but not over and over.
    const atOnce = code === OUT && Date.now() - lastOut > SETTLED;
    if (atOnce) lastOut = Date.now();
    ready = 0;
    // The random part keeps everyone from coming back in the same instant after a restart.
    nextTry = Date.now() + (atOnce ? 0 : 1) * Math.min(MINUTE, 1000 * 2 ** tries++) * (0.5 + Math.random() / 2);
    setTimeout(tick, nextTry - Date.now() + 1);
  };
  const connect = () => {
    nextTry = 0;
    heard = Date.now();
    try { socket = openLive(); } catch { lost(); return; }
    socket.onmessage = ({ data }) => {
      heard = Date.now();
      let type: unknown;
      try { type = JSON.parse(String(data)).type; } catch { return; }
      if (type === 'ready') { ready = Date.now(); take('news', 'chat'); } // something may have happened just before
      else if (type === 'news' || type === 'counts' || type === 'chat') take(type);
    };
    socket.onclose = ({ code }) => lost(code);
    socket.onerror = () => {}; // a close always follows
  };
  /** Does whatever is due. Nothing is asked while the app is in the background. */
  const tick = async () => {
    if (stopped || busy) return;
    if (socket && Date.now() - heard > (ready ? SILENCE : 15_000)) lost(); // the line went dead without saying so
    if (!looking()) return;
    if (missed.size) take();
    if (ready && Date.now() - asked > LIVE_RECHECK) void ask();
    if (socket || Date.now() < nextTry) return;
    // Asking first renews a sign-in that ran out, and finds out about a ban, which a refused connection can't tell us.
    busy = true;
    const ok = await ask();
    busy = false;
    if (stopped) return;
    if (ok) connect(); else lost();
  };
  const timer = setInterval(tick, 15_000);
  const watch = AppState.addEventListener('change', () => { void tick(); });
  connect(); // the page has only just loaded, so there is no need to ask first
  return () => { stopped = true; clearInterval(timer); watch.remove(); if (socket) { socket.onclose = null; socket.onmessage = null; socket.close(); } };
}
