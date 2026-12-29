import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, ApiFailure, forgetPictures, listenForSessionChange, setTestToken, type Me } from './api.ts';

export type Session =
  | { state: 'loading' | 'needs_account' | 'offline' | 'privacy' }
  | { state: 'signed_out'; deleted?: boolean }
  | { state: 'banned'; reason: string; appealTo: string }
  | { state: 'ready'; me: Me };
interface Value { session: Session; refresh: () => Promise<void>; quietRefresh: () => Promise<boolean>; signOut: () => Promise<void> }

const Context = createContext<Value | null>(null);
export function useSession(): Value { return useContext(Context)!; }
/** For screens that only exist once someone is signed in. */
export function useMe(): Me {
  const { session } = useSession();
  if (session.state !== 'ready') throw new Error('not signed in');
  return session.me;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>({ state: 'loading' });
  const apply = useCallback((e: ApiFailure) => {
    if (e.code === 'banned') setSession({ state: 'banned', reason: String(e.details.reason), appealTo: String(e.details.appealTo) });
    else if (e.code === 'privacy_unconfirmed') setSession({ state: 'privacy' });
    else if (e.code === 'no_account') setSession({ state: 'needs_account' });
    else { setTestToken(null); setSession({ state: 'signed_out', deleted: e.code === 'account_deleted' }); }
  }, []);
  const refresh = useCallback(async () => {
    try { setSession({ state: 'ready', me: await api<Me>('GET', '/me') }); }
    catch (e) { if (e instanceof ApiFailure && ['offline', 'server_error', 'generic'].includes(e.code)) setSession({ state: 'offline' }); }
  }, []);
  const signOut = useCallback(async () => {
    await api('DELETE', '/session').catch(() => {});
    setTestToken(null);
    forgetPictures();
    setSession({ state: 'signed_out' });
  }, []);
  // Updates the counts of what's waiting. A hiccup here isn't worth interrupting anyone for. Says whether it worked.
  const quietRefresh = useCallback(() => api<Me>('GET', '/me').then((me) => { setSession((s) => (s.state === 'ready' ? { state: 'ready', me } : s)); return true; }, () => false), []);
  useEffect(() => { listenForSessionChange(apply); void refresh(); }, [apply, refresh]);
  return <Context value={{ session, refresh, quietRefresh, signOut }}>{children}</Context>;
}
