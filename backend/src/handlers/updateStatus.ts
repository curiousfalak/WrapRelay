import { GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, TABLES } from '../lib/db';
import { cancellationCodes, header, HttpError, json, parseBody, pathParam, withErrors } from '../lib/http';
import { lookupRequest, recordRequest, requestKeyFor, resolvePrior, type TransactItem } from '../lib/idempotency';
import { hashPayload, logger, statusRequestSchema, type Claim, type ClaimStatus, type StatusRequest } from '../lib/schemas';

const ROUTE = 'PATCH /claim/{id}/status';
const TERMINAL_TTL_SECONDS = 7 * 24 * 60 * 60;

interface Plan {
  items: TransactItem[];
  updated: Claim;
}

interface Target {
  status: ClaimStatus;
  quantity?: number;
  excessQty?: number;
}

function claimUpdate(claim: Claim, to: Target, now: number, extraCondition?: string, extraValues: Record<string, unknown> = {}) {
  const terminal = to.status === 'DELIVERED' || to.status === 'RELEASED';
  const ttl = Math.floor(now / 1000) + TERMINAL_TTL_SECONDS;
  const updated: Claim = {
    ...claim,
    status: to.status,
    quantity: to.quantity ?? claim.quantity,
    excessQty: to.excessQty ?? 0,
    suggestedShelterId: null,
    suggestedDistanceKm: null,
    suggestedReason: null,
    itemTypeStatus: `${claim.itemType}#${to.status}#${claim.claimId}`,
    version: claim.version + 1,
    updatedAt: now,
    ...(terminal ? { ttl } : {}),
  };
  const item: TransactItem = {
    Update: {
      TableName: TABLES.claims,
      Key: { claimId: claim.claimId },
      UpdateExpression:
        'SET #status = :status, itemTypeStatus = :its, quantity = :quantity, excessQty = :excess, suggestedShelterId = :null, ' +
        'suggestedDistanceKm = :null, suggestedReason = :null, #version = :newv, updatedAt = :now' +
        (terminal ? ', #ttl = :ttl' : ''),
      ConditionExpression: `#status = :from AND #version = :v${extraCondition ? ` AND ${extraCondition}` : ''}`,
      ExpressionAttributeNames: { '#status': 'status', '#version': 'version', ...(terminal ? { '#ttl': 'ttl' } : {}) },
      ExpressionAttributeValues: {
        ':status': updated.status,
        ':its': updated.itemTypeStatus,
        ':quantity': updated.quantity,
        ':excess': updated.excessQty,
        ':null': null,
        ':newv': updated.version,
        ':now': now,
        ':from': claim.status,
        ':v': claim.version,
        ...(terminal ? { ':ttl': ttl } : {}),
        ...extraValues,
      },
    },
  };
  return { item, updated };
}

// DynamoDB rejects placeholders that the expressions do not use, so only the ones present are passed.
function placeholders(expression: string, condition: string, values: Record<string, unknown>, now: number) {
  const text = `${expression} ${condition}`;
  return {
    ExpressionAttributeNames: text.includes('#version') ? { '#version': 'version' } : undefined,
    ExpressionAttributeValues: { ':now': now, ...(text.includes(':one') ? { ':one': 1 } : {}), ...values },
  };
}

const hubUpdate = (claim: Claim, expression: string, condition: string, values: Record<string, unknown>, now: number): TransactItem => {
  const ConditionExpression = `attribute_exists(hubId) AND ${condition}`;
  return {
    Update: {
      TableName: TABLES.hubs,
      Key: { hubId: claim.hubId, itemType: claim.itemType },
      UpdateExpression: expression,
      ConditionExpression,
      ...placeholders(expression, ConditionExpression, values, now),
    },
  };
};

const shelterUpdate = (claim: Claim, expression: string, condition: string, values: Record<string, unknown>, now: number): TransactItem => {
  const ConditionExpression = `attribute_exists(shelterId) AND ${condition}`;
  return {
    Update: {
      TableName: TABLES.shelters,
      Key: { shelterId: claim.shelterId, itemType: claim.itemType },
      UpdateExpression: expression,
      ConditionExpression,
      ...placeholders(expression, ConditionExpression, values, now),
    },
  };
};

function requireOwner(claim: Claim, volunteerId: string): void {
  if (claim.volunteerId !== volunteerId) throw new HttpError(403, { error: 'NOT_OWNER' });
}

function requireStatus(claim: Claim, expected: ClaimStatus, next: StatusRequest['nextStatus']): void {
  if (claim.status === expected) return;
  if (claim.status === 'REROUTE_REQUIRED' && next === 'DELIVERED') {
    throw new HttpError(409, { error: 'REROUTE_REQUIRED', message: 'Reroute the claim or return the excess to the hub first.', claim });
  }
  throw new HttpError(409, { error: 'INVALID_TRANSITION', from: claim.status, to: next, claim });
}

function buildPlan(req: StatusRequest, claim: Claim, now: number): Plan {
  const nowSec = Math.floor(now / 1000);
  const q = claim.quantity;

  switch (req.nextStatus) {
    case 'IN_TRANSIT': {
      requireOwner(claim, req.volunteerId);
      requireStatus(claim, 'RESERVED', req.nextStatus);
      if (claim.claimExpiresAt <= nowSec) throw new HttpError(409, { error: 'LEASE_EXPIRED', claim });
      const { item, updated } = claimUpdate(claim, { status: 'IN_TRANSIT' }, now, 'claimExpiresAt > :nowSec', { ':nowSec': nowSec });
      const hub = hubUpdate(claim, 'SET reservedQty = reservedQty - :q, updatedAt = :now', 'reservedQty >= :q', { ':q': q }, now);
      return { items: [item, hub], updated };
    }

    case 'RELEASED': {
      requireStatus(claim, 'RESERVED', req.nextStatus);
      const owner = claim.volunteerId === req.volunteerId;
      if (!owner && claim.claimExpiresAt > nowSec) throw new HttpError(403, { error: 'NOT_OWNER', message: 'Lease is still active.' });
      // Inline lease check: lazy DynamoDB TTL is never relied on for correctness.
      const { item, updated } = owner
        ? claimUpdate(claim, { status: 'RELEASED' }, now)
        : claimUpdate(claim, { status: 'RELEASED' }, now, 'claimExpiresAt <= :nowSec', { ':nowSec': nowSec });
      const hub = hubUpdate(
        claim,
        'SET availableQty = availableQty + :q, reservedQty = reservedQty - :q, #version = #version + :one, updatedAt = :now',
        'reservedQty >= :q',
        { ':q': q },
        now,
      );
      const shelter = shelterUpdate(
        claim,
        'SET allocatedQty = allocatedQty - :q, #version = #version + :one, updatedAt = :now',
        'allocatedQty >= :q',
        { ':q': q },
        now,
      );
      return { items: [item, hub, shelter], updated };
    }

    case 'DELIVERED': {
      requireOwner(claim, req.volunteerId);
      requireStatus(claim, 'IN_TRANSIT', req.nextStatus);
      const { item, updated } = claimUpdate(claim, { status: 'DELIVERED' }, now);
      // Bumping the shelter version makes a concurrent need change fail instead of racing the delivery.
      const shelter = shelterUpdate(
        claim,
        'SET allocatedQty = allocatedQty - :q, deliveredQty = deliveredQty + :q, #version = #version + :one, updatedAt = :now',
        'allocatedQty >= :q',
        { ':q': q },
        now,
      );
      return { items: [item, shelter], updated };
    }

    case 'RETURN_EXCESS': {
      requireOwner(claim, req.volunteerId);
      requireStatus(claim, 'REROUTE_REQUIRED', req.nextStatus);
      const excess = claim.excessQty;
      if (excess <= 0) throw new HttpError(409, { error: 'NO_EXCESS', claim });
      const remaining = q - excess;
      const { item, updated } =
        remaining === 0
          ? claimUpdate(claim, { status: 'RELEASED' }, now, 'excessQty = :excess0', { ':excess0': excess })
          : claimUpdate(claim, { status: 'IN_TRANSIT', quantity: remaining }, now, 'excessQty = :excess0', { ':excess0': excess });
      const hub = hubUpdate(
        claim,
        'SET availableQty = availableQty + :e, #version = #version + :one, updatedAt = :now',
        'availableQty >= :zero',
        { ':e': excess, ':zero': 0 },
        now,
      );
      return { items: [item, hub], updated };
    }
  }
}

export const handler = withErrors(async (event) => {
  const claimId = pathParam(event, 'id');
  const req = parseBody(event, statusRequestSchema);
  const idemKey = header(event, 'idempotency-key');
  const requestKey = idemKey ? requestKeyFor(ROUTE, idemKey) : undefined;
  const requestHash = hashPayload({ route: ROUTE, claimId, body: req });

  if (requestKey) {
    const replay = resolvePrior(await lookupRequest(requestKey, requestHash));
    if (replay) return replay;
  }

  const read = async (): Promise<Claim | undefined> =>
    (await ddb.send(new GetCommand({ TableName: TABLES.claims, Key: { claimId }, ConsistentRead: true }))).Item as Claim | undefined;

  const claim = await read();
  if (!claim) throw new HttpError(404, { error: 'CLAIM_NOT_FOUND' });
  if (req.expectedClaimVersion !== undefined && req.expectedClaimVersion !== claim.version) {
    return json(409, { error: 'STATUS_CONFLICT', reason: 'STALE_CLAIM_VERSION', retryable: false, claim });
  }

  const now = Date.now();
  const nowSec = Math.floor(now / 1000);
  const plan = buildPlan(req, claim, now);
  const items = requestKey ? [recordRequest(requestKey, requestHash, 200, { claim: plan.updated }, nowSec), ...plan.items] : plan.items;

  try {
    await ddb.send(new TransactWriteCommand({ TransactItems: items }));
  } catch (err) {
    const codes = cancellationCodes(err);
    if (!codes) throw err;

    if (requestKey && (codes[0] === 'ConditionalCheckFailed' || codes.includes('TransactionConflict'))) {
      if (codes.includes('TransactionConflict')) {
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
      const replayed = resolvePrior(await lookupRequest(requestKey, requestHash));
      if (replayed) return replayed;
    }

    const retryable = codes.includes('TransactionConflict');
    const fresh = (await read()) ?? claim;
    const reason = retryable
      ? 'TRANSACTION_CONFLICT'
      : fresh.status !== claim.status
        ? 'CLAIM_CHANGED'
        : fresh.claimExpiresAt <= nowSec && req.nextStatus === 'IN_TRANSIT'
          ? 'LEASE_EXPIRED'
          : 'CONCURRENT_UPDATE';
    logger.info('status change rejected', { claimId, reason, codes, nextStatus: req.nextStatus });
    return json(409, { error: 'STATUS_CONFLICT', reason, retryable, claim: fresh });
  }

  logger.info('status changed', { claimId, from: claim.status, to: plan.updated.status, volunteerId: req.volunteerId });
  return json(200, { claim: plan.updated, replayed: false });
});
