// The live connection: one WebSocket per open app, from the server to the app only. It says "look again", never what
// happened, so there is nothing on it to leak and every visibility rule stays where it is. The signals come from the
// database (migrations/014_live.sql), so nothing that writes there has to remember this exists.
import { STATUS_CODES, type IncomingMessage, type Server } from 'node:http';
import type { Duplex } from 'node:stream';
import type pg from 'pg';
import { WebSocketServer, type WebSocket } from 'ws';
import { sessionKeys, standing, whoIs } from './auth.ts';
import { ApiError, notFound, type Deps } from './http.ts';

export const LIVE_PATH = '/v1/live';
/** Why a connection was closed. The app always does the same: ask who it is, then connect again if it may. After `out` it asks at once. */
export const CLOSED = { renew: 4000, out: 4001, restarting: 1012, unavailable: 1013, unexpected: 1008 } as const;
const BEARER = 'bearer.';

export interface LiveOptions {
  /** How often to look for dead connections, and for bans whose signal was missed. */
  sweepMs?: number;
  /** After a signal, the next one to the same person waits this long, so a busy post isn't a flood. */
  quietMs?: number;
  /** After this long the app must connect again, and so prove it is still signed in. */
  maxAgeMs?: number;
  perPerson?: number;
}
type Signal = 'news' | 'counts' | 'chat';
interface Connection { ws: WebSocket; user: string; keys: string[]; since: number; answered: boolean }

/** Starts taking live connections. Returns a way to close them all and stop. */
export function startLive(deps: Deps, server: Server, { sweepMs = 30_000, quietMs = 1_000, maxAgeMs = 3_600_000, perPerson = 20 }: LiveOptions = {}): () => Promise<void> {
  const { db } = deps;
  const check = standing(deps);
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024, handleProtocols: (offered) => (offered.has('live') ? 'live' : false) });
  const people = new Map<string, Set<Connection>>();
  const everyone = () => [...people.values()].flatMap((all) => [...all]);
  const quiet = new Map<string, Set<Signal>>(); // what came while someone had just been signalled
  // Connections still being let in, each with what ended meanwhile, so a ban at that very moment isn't missed.
  const arriving = new Set<Set<string>>();
  let listening = false;
  let stopping = false;
  let wake = () => {};

  const forget = (c: Connection) => {
    const all = people.get(c.user);
    if (all?.delete(c) && !all.size) people.delete(c.user);
  };
  const close = (c: Connection, code: number) => {
    forget(c); // from here on it hears nothing, even if it never answers the goodbye
    c.ws.close(code);
    setTimeout(() => c.ws.terminate(), 1_000).unref();
  };
  const signal = (user: string, what: Signal) => {
    if (!people.has(user)) return;
    const held = quiet.get(user);
    if (held) { held.add(what); return; }
    tell(user, [what]);
  };
  const tell = (user: string, signals: Signal[]) => {
    for (const c of people.get(user) ?? []) for (const type of signals) c.ws.send(JSON.stringify({ type }));
    quiet.set(user, new Set());
    setTimeout(() => {
      const waiting = quiet.get(user)!;
      quiet.delete(user);
      // The other two already make the app ask for its numbers.
      if (waiting.size > 1) waiting.delete('counts');
      if (waiting.size) tell(user, [...waiting]);
    }, quietMs).unref();
  };
  const hear = ({ payload = '' }: pg.Notification) => {
    const [what, id = ''] = payload.split(' ');
    if (what === 'news' || what === 'counts' || what === 'chat') return signal(id, what);
    for (const missed of arriving) missed.add(id);
    if (what === 'out') for (const c of [...people.get(id) ?? []]) close(c, CLOSED.out);
    if (what === 'bye') for (const c of everyone()) if (c.keys.includes(id)) close(c, CLOSED.out);
  };

  const sweep = async (q: pg.PoolClient) => {
    for (const c of everyone()) {
      if (!c.answered) { forget(c); c.ws.terminate(); continue; }
      if (Date.now() - c.since > maxAgeMs) { close(c, CLOSED.renew); continue; }
      c.answered = false;
      c.ws.ping();
      c.ws.send('{"type":"still"}'); // a page can't see the ping, so this is how the app knows the line isn't dead
    }
    // Also proves that the connection to the database still works.
    const asked = [...people.keys()];
    const { rows } = await q.query<{ id: string }>('select id from users where id = any($1::uuid[]) and is_active(id)', [asked]);
    const good = new Set(rows.map((r) => r.id));
    for (const id of asked) if (!good.has(id)) for (const c of [...people.get(id) ?? []]) close(c, CLOSED.out);
  };

  // Keeps one database connection for listening. While that is down, signals would be missed without anyone knowing,
  // so everyone is disconnected and their app goes back to asking once a minute.
  const listen = async () => {
    let told = false;
    while (!stopping) {
      let q: pg.PoolClient | undefined;
      try {
        q = await db.connect();
        const lost = new Promise<never>((_, fail) => { q!.on('error', fail); q!.on('end', () => fail(new Error('connection closed'))); });
        lost.catch(() => {});
        q.on('notification', hear);
        await q.query('listen live');
        listening = true;
        told = false;
        while (!stopping) {
          await Promise.race([lost, pause(sweepMs)]);
          if (!stopping) await Promise.race([lost, sweep(q), pause(10_000, true)]);
        }
      } catch (error) {
        if (!told) console.warn('live connections are off until the database answers:', error instanceof Error ? error.message : error);
        told = true;
      }
      listening = false;
      for (const c of everyone()) close(c, stopping ? CLOSED.restarting : CLOSED.unavailable);
      q?.release(true);
      if (!stopping) await pause(5_000);
    }
  };
  const pause = (ms: number, tooLong = false) => new Promise<void>((done, fail) => {
    const timer = setTimeout(() => (tooLong ? fail(new Error('no answer')) : done()), ms);
    timer.unref();
    if (!tooLong) wake = () => { clearTimeout(timer); done(); };
  });

  const letIn = async (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (req.url?.split('?')[0] !== LIVE_PATH) throw notFound();
    // A page can't add headers here, so an app without cookies offers its sign-in token as a second protocol.
    const offered = (req.headers['sec-websocket-protocol'] ?? '').split(',').map((p) => p.trim()).find((p) => p.startsWith(BEARER));
    if (offered) req.headers.authorization = `Bearer ${offered.slice(BEARER.length)}`;
    const missed = new Set<string>();
    arriving.add(missed);
    try {
      const { providerId } = await whoIs(deps, req, true);
      const user = (await check(providerId)).id;
      const keys = sessionKeys(req);
      if (!listening || stopping) throw new ApiError(503, 'unavailable');
      if ([user, ...keys].some((id) => missed.has(id))) throw new ApiError(401, 'sign_in_required');
      if ((people.get(user)?.size ?? 0) >= perPerson) throw new ApiError(429, 'too_many_requests');
      // Runs straight through, so nothing can happen between the checks above and being on the list.
      sockets.handleUpgrade(req, socket, head, (ws) => {
        const c: Connection = { ws, user, keys, since: Date.now(), answered: true };
        people.set(user, (people.get(user) ?? new Set()).add(c));
        ws.on('pong', () => { c.answered = true; });
        ws.on('message', () => close(c, CLOSED.unexpected)); // apps have nothing to say here; they use the API
        ws.on('close', () => forget(c));
        ws.on('error', () => forget(c));
        ws.send('{"type":"ready"}');
      });
    } finally { arriving.delete(missed); }
  };
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    letIn(req, socket, head).catch((error: unknown) => {
      if (!(error instanceof ApiError)) console.error(error);
      const { status, code } = error instanceof ApiError ? error : { status: 500, code: 'server_error' };
      const body = JSON.stringify({ error: code });
      socket.end(`HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\n\r\n${body}`);
    });
  });

  const loop = listen();
  return () => { stopping = true; wake(); return loop; };
}
