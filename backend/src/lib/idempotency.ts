import { GetCommand, type TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { ddb, TABLES } from './db';
import { HttpError, json } from './http';

export type TransactItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number];

export type Prior =
  | { kind: 'none' }
  | { kind: 'replay'; statusCode: number; body: Record<string, unknown> }
  | { kind: 'mismatch' };

const REQUEST_TTL_SECONDS = 24 * 60 * 60;

export const requestKeyFor = (route: string, key: string): string => `${route}#${key}`;

export async function lookupRequest(requestKey: string, requestHash: string): Promise<Prior> {
  const res = await ddb.send(new GetCommand({ TableName: TABLES.requests, Key: { requestKey }, ConsistentRead: true }));
  const item = res.Item;
  if (!item) return { kind: 'none' };
  if (item.requestHash !== requestHash) return { kind: 'mismatch' };
  return { kind: 'replay', statusCode: item.statusCode as number, body: JSON.parse(item.responseBody as string) };
}

// Must be transaction index 0: if this key already committed, the whole transaction cancels at index 0.
export function recordRequest(
  requestKey: string,
  requestHash: string,
  statusCode: number,
  body: Record<string, unknown>,
  nowSec: number,
): TransactItem {
  return {
    Put: {
      TableName: TABLES.requests,
      Item: { requestKey, requestHash, statusCode, responseBody: JSON.stringify(body), ttl: nowSec + REQUEST_TTL_SECONDS },
      ConditionExpression: 'attribute_not_exists(requestKey)',
    },
  };
}

export function resolvePrior(prior: Prior): APIGatewayProxyStructuredResultV2 | undefined {
  if (prior.kind === 'replay') return json(prior.statusCode, { ...prior.body, replayed: true });
  if (prior.kind === 'mismatch') throw new HttpError(422, { error: 'IDEMPOTENCY_KEY_REUSED' });
  return undefined;
}
