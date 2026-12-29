import { createServer } from 'node:http';
import { createApp } from './app.ts';
import { productionDeps, startProductionChecks } from './config.ts';
import { startLive } from './live.ts';

const deps = productionDeps();
const server = createServer(createApp(deps));
const stopLive = startLive(deps, server);
const stopChecks = startProductionChecks(deps);
const port = Number(process.env.PORT ?? 8080);

// Listens on this machine only. A proxy in front handles HTTPS and forwards here.
const host = process.env.HOST ?? '127.0.0.1';
// Longer than a load balancer's idle timeout, so it never reuses a connection we just closed.
server.keepAliveTimeout = 75_000;
server.listen(port, host, () => console.log(`${deps.pack.identity.name} listening on ${host}:${port}`));

// On a restart or deploy: take no new requests, finish the ones in progress, then stop.
let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    setTimeout(() => process.exit(1), 20_000).unref(); // don't hang forever on a stuck request
    const done = Promise.all([stopChecks(), stopLive()]); // live connections would otherwise hold up the close
    server.close(() => { void done.then(() => deps.db.end()).then(() => process.exit(0)); });
    server.closeIdleConnections();
  });
}
