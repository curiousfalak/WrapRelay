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

import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { handler as resetDemo } from '../src/handlers/resetDemo';
import { handler as updateStatus } from '../src/handlers/updateStatus';
import { ddb, TABLES } from '../src/lib/db';

export const patchStatus = (claimId: string, body: unknown, idempotencyKey?: string) =>
  invoke(updateStatus, {
    method: 'PATCH',
    routeKey: 'PATCH /claim/{id}/status',
    path: `/claim/${claimId}/status`,
    pathParameters: { id: claimId },
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
    body,
  });

export const expireClaim = (claimId: string) =>
  invoke(resetDemo, {
    method: 'POST',
    routeKey: 'POST /demo/expire-claim/{id}',
    path: `/demo/expire-claim/${claimId}`,
    pathParameters: { id: claimId },
  });

export async function reserve(qty: number, volunteerId = 'Aarav', over: Partial<ClaimRequest> = {}): Promise<any> {
  const res = await postClaim(await baseClaim({ qty, volunteerId, ...over }), crypto.randomUUID());
  if (res.status !== 200) throw new Error(`reserve failed: ${JSON.stringify(res.body)}`);
  return res.body.claim;
}

// Simulates what a shelter need drop does to an IN_TRANSIT claim until updateNeed exists.
export async function forceRerouteRequired(claim: any, excess: number): Promise<void> {
  await ddb.send(
    new UpdateCommand({
      TableName: TABLES.claims,
      Key: { claimId: claim.claimId },
      UpdateExpression: 'SET #status = :s, excessQty = :e, itemTypeStatus = :its',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: { ':s': 'REROUTE_REQUIRED', ':e': excess, ':its': `${claim.itemType}#REROUTE_REQUIRED#${claim.claimId}` },
    }),
  );
  await ddb.send(
    new UpdateCommand({
      TableName: TABLES.shelters,
      Key: { shelterId: claim.shelterId, itemType: claim.itemType },
      UpdateExpression: 'SET allocatedQty = allocatedQty - :e',
      ExpressionAttributeValues: { ':e': excess },
    }),
  );
}

import { handler as rerouteClaim } from '../src/handlers/rerouteClaim';
import { handler as updateNeed } from '../src/handlers/updateNeed';

export const patchNeed = (shelterId: string, body: unknown) =>
  invoke(updateNeed, {
    method: 'PATCH',
    routeKey: 'PATCH /shelter/{id}/need',
    path: `/shelter/${shelterId}/need`,
    pathParameters: { id: shelterId },
    body,
  });

export const postReroute = (claimId: string, body: unknown, idempotencyKey?: string) =>
  invoke(rerouteClaim, {
    method: 'POST',
    routeKey: 'POST /claim/{id}/reroute',
    path: `/claim/${claimId}/reroute`,
    pathParameters: { id: claimId },
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
    body,
  });

export async function setNeed(shelterId: string, itemType: string, newRequestedQty: number) {
  const state = await getStateBody();
  const s = state.shelters.find((x: any) => x.shelterId === shelterId && x.itemType === itemType);
  return patchNeed(shelterId, { itemType, newRequestedQty, expectedShelterVersion: s.version });
}
