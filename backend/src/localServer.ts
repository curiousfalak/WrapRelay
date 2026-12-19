import './lib/localEnv';
import { createServer } from 'node:http';
import { makeEvent } from './lib/event';
import type { Handler } from './lib/http';
import { ensureTables } from './lib/localTables';
import { handler as claimBundle } from './handlers/claimBundle';
import { handler as manageOps } from './handlers/manageOps';
import { handler as rerouteClaim } from './handlers/rerouteClaim';
import { handler as updateNeed } from './handlers/updateNeed';
import { handler as updateStatus } from './handlers/updateStatus';
import { handler as getState } from './handlers/getState';
import { handler as resetDemo } from './handlers/resetDemo';

interface Route {
  method: string;
  pattern: string;
  handler: Handler;
}

const ROUTES: Route[] = [
  { method: 'GET', pattern: '/state', handler: getState },
  { method: 'POST', pattern: '/claim', handler: claimBundle },
  { method: 'PATCH', pattern: '/claim/{id}/status', handler: updateStatus },
  { method: 'PATCH', pattern: '/shelter/{id}/need', handler: updateNeed },
  { method: 'POST', pattern: '/claim/{id}/reroute', handler: rerouteClaim },
  { method: 'POST', pattern: '/hubs/{id}/intake', handler: manageOps },
  { method: 'POST', pattern: '/hubs', handler: manageOps },
  { method: 'POST', pattern: '/shelters', handler: manageOps },
  { method: 'POST', pattern: '/reset', handler: resetDemo },
  { method: 'POST', pattern: '/demo/expire-claim/{id}', handler: resetDemo },
];

const compiled = ROUTES.map((r) => ({
  ...r,
  regex: new RegExp(`^${r.pattern.replace(/\{(\w+)\}/g, '(?<$1>[^/]+)')}$`),
}));

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS',
  'access-control-allow-headers': 'content-type,idempotency-key',
};

const PORT = Number(process.env.PORT ?? 3001);

await ensureTables();

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const method = req.method ?? 'GET';

  if (method === 'OPTIONS') {
    res.writeHead(204, CORS).end();
    return;
  }

  for (const route of compiled) {
    if (route.method !== method) continue;
    const match = route.regex.exec(url.pathname);
    if (!match) continue;

    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks).toString('utf8');

    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers[k.toLowerCase()] = v;

    const result = await route.handler(
      makeEvent({
        method,
        routeKey: `${route.method} ${route.pattern}`,
        path: url.pathname,
        pathParameters: match.groups ? { ...match.groups } : undefined,
        headers,
        body: raw === '' ? undefined : raw,
      }),
    );
    res.writeHead(result.statusCode ?? 200, { ...CORS, ...(result.headers as Record<string, string>) });
    res.end(result.body ?? '');
    return;
  }

  res.writeHead(404, { ...CORS, 'content-type': 'application/json' }).end(JSON.stringify({ error: 'NOT_FOUND' }));
}).listen(PORT, () => console.log(`WrapRelay local API on http://localhost:${PORT}`));
