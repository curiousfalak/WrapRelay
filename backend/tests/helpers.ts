import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { makeEvent } from '../src/lib/event';
import type { Handler } from '../src/lib/http';
import { ensureTables } from '../src/lib/localTables';
import { resetAndSeed } from '../src/lib/seedData';

export async function resetDb(): Promise<void> {
  await ensureTables();
  await resetAndSeed();
}

export interface Call {
  method: string;
  routeKey: string;
  path: string;
  pathParameters?: Record<string, string>;
  headers?: Record<string, string>;
  body?: unknown;
}

export async function invoke(handler: Handler, call: Call): Promise<{ status: number; body: any }> {
  const res: APIGatewayProxyStructuredResultV2 = await handler(makeEvent(call));
  return { status: res.statusCode ?? 0, body: res.body ? JSON.parse(res.body) : undefined };
}

import { handler as claimBundle } from '../src/handlers/claimBundle';
import { handler as getState } from '../src/handlers/getState';
import type { ClaimRequest } from '../src/lib/schemas';

export const getStateBody = async (): Promise<any> =>
  (await invoke(getState, { method: 'GET', routeKey: 'GET /state', path: '/state' })).body;

export const postClaim = (body: unknown, idempotencyKey?: string) =>
  invoke(claimBundle, {
    method: 'POST',
    routeKey: 'POST /claim',
    path: '/claim',
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
    body,
  });

export async function baseClaim(over: Partial<ClaimRequest> = {}): Promise<ClaimRequest> {
  const state = await getStateBody();
  const hubId = over.hubId ?? 'hub-north';
  const shelterId = over.shelterId ?? 'shelter-alpha';
  const itemType = over.itemType ?? 'BLANKET';
  const hub = state.hubs.find((h: any) => h.hubId === hubId && h.itemType === itemType);
  const shelter = state.shelters.find((s: any) => s.shelterId === shelterId && s.itemType === itemType);
  return {
    hubId,
    shelterId,
    itemType,
    volunteerId: 'Aarav',
    qty: 4,
    expectedHubVersion: hub.version,
    expectedShelterVersion: shelter.version,
    ...over,
  };
}
