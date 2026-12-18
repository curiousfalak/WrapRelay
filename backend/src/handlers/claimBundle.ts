import { randomUUID } from 'node:crypto';
import { GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, TABLES } from '../lib/db';
import { cancellationCodes, header, HttpError, json, parseBody, withErrors } from '../lib/http';
import { lookupRequest, recordRequest, requestKeyFor, resolvePrior } from '../lib/idempotency';
import {
  claimRequestSchema,
  hashPayload,
  LEASE_SECONDS,
  logger,
  unmetQty,
  type Claim,
  type ClaimRequest,
  type Hub,
  type Shelter,
} from '../lib/schemas';

const ROUTE = 'POST /claim';

const hubView = (h: Hub) => ({
  hubId: h.hubId,
  itemType: h.itemType,
  availableQty: h.availableQty,
  reservedQty: h.reservedQty,
  version: h.version,
});

const shelterView = (s: Shelter) => ({
  shelterId: s.shelterId,
  itemType: s.itemType,
  unmetQty: unmetQty(s),
  version: s.version,
});

async function load(req: ClaimRequest): Promise<{ hub: Hub | undefined; shelter: Shelter | undefined }> {
  const [hub, shelter] = await Promise.all([
    ddb.send(new GetCommand({ TableName: TABLES.hubs, Key: { hubId: req.hubId, itemType: req.itemType }, ConsistentRead: true })),
    ddb.send(new GetCommand({ TableName: TABLES.shelters, Key: { shelterId: req.shelterId, itemType: req.itemType }, ConsistentRead: true })),
  ]);
  return { hub: hub.Item as Hub | undefined, shelter: shelter.Item as Shelter | undefined };
}

function conflictReason(req: ClaimRequest, hub: Hub, shelter: Shelter): string | undefined {
  if (hub.version !== req.expectedHubVersion) return 'STALE_HUB_VERSION';
  if (shelter.version !== req.expectedShelterVersion) return 'STALE_SHELTER_VERSION';
  if (hub.availableQty < req.qty) return 'INSUFFICIENT_STOCK';
  if (unmetQty(shelter) < req.qty) return 'INSUFFICIENT_NEED';
  return undefined;
}

function conflict(reason: string, retryable: boolean, hub: Hub, shelter: Shelter) {
  return json(409, { error: 'CLAIM_CONFLICT', reason, retryable, hub: hubView(hub), shelter: shelterView(shelter) });
}

export const handler = withErrors(async (event) => {
  const idemKey = header(event, 'idempotency-key');
  if (!idemKey) throw new HttpError(400, { error: 'MISSING_IDEMPOTENCY_KEY' });

  const req = parseBody(event, claimRequestSchema);
  const requestKey = requestKeyFor(ROUTE, idemKey);
  const requestHash = hashPayload({ route: ROUTE, body: req });

  // Checked before the stock guards: a retry after a committed claim must replay, not fail on the now-changed stock.
  const replay = resolvePrior(await lookupRequest(requestKey, requestHash));
  if (replay) return replay;

  const { hub, shelter } = await load(req);
  if (!hub) throw new HttpError(404, { error: 'HUB_NOT_FOUND' });
  if (!shelter) throw new HttpError(404, { error: 'SHELTER_NOT_FOUND' });

  const early = conflictReason(req, hub, shelter);
  if (early) return conflict(early, false, hub, shelter);

  const now = Date.now();
  const nowSec = Math.floor(now / 1000);
  const claimId = `clm_${randomUUID()}`;

  const claim: Claim = {
    claimId,
    hubId: req.hubId,
    shelterId: req.shelterId,
    itemType: req.itemType,
    volunteerId: req.volunteerId,
    quantity: req.qty,
    status: 'RESERVED',
    claimExpiresAt: nowSec + LEASE_SECONDS,
    excessQty: 0,
    suggestedShelterId: null,
    suggestedDistanceKm: null,
    suggestedReason: null,
    itemTypeStatus: `${req.itemType}#RESERVED#${claimId}`,
    version: 1,
    updatedAt: now,
  };

  // Versions are pinned by the transaction conditions, so the post-commit state is known up front and can be stored for replay.
  const successBody = {
    claimId,
    claim,
    hub: { ...hubView(hub), availableQty: hub.availableQty - req.qty, reservedQty: hub.reservedQty + req.qty, version: hub.version + 1 },
    shelter: { ...shelterView(shelter), unmetQty: unmetQty(shelter) - req.qty, version: shelter.version + 1 },
  };

  try {
    await ddb.send(
      new TransactWriteCommand({
        TransactItems: [
          recordRequest(requestKey, requestHash, 200, successBody, nowSec),
          {
            Update: {
              TableName: TABLES.hubs,
              Key: { hubId: req.hubId, itemType: req.itemType },
              UpdateExpression: 'SET availableQty = availableQty - :q, reservedQty = reservedQty + :q, #version = #version + :one, updatedAt = :now',
              ConditionExpression: 'attribute_exists(hubId) AND availableQty >= :q AND #version = :ehv',
              ExpressionAttributeNames: { '#version': 'version' },
              ExpressionAttributeValues: { ':q': req.qty, ':one': 1, ':now': now, ':ehv': req.expectedHubVersion },
            },
          },
          {
            Update: {
              TableName: TABLES.shelters,
              Key: { shelterId: req.shelterId, itemType: req.itemType },
              UpdateExpression: 'SET allocatedQty = allocatedQty + :q, #version = #version + :one, updatedAt = :now',
              // DynamoDB conditions cannot do arithmetic, so unmet >= qty is checked on the version-pinned read above;
              // pinning the version makes any concurrent allocation or need change fail this write.
              ConditionExpression: 'attribute_exists(shelterId) AND #version = :esv',
              ExpressionAttributeNames: { '#version': 'version' },
              ExpressionAttributeValues: { ':q': req.qty, ':one': 1, ':now': now, ':esv': req.expectedShelterVersion },
            },
          },
          { Put: { TableName: TABLES.claims, Item: claim, ConditionExpression: 'attribute_not_exists(claimId)' } },
        ],
      }),
    );
  } catch (err) {
    const codes = cancellationCodes(err);
    if (!codes) throw err;

    if (codes[0] === 'ConditionalCheckFailed' || codes.includes('TransactionConflict')) {
      if (codes.includes('TransactionConflict')) {
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
      const replayed = resolvePrior(await lookupRequest(requestKey, requestHash));
      if (replayed) return replayed;
    }

    const retryable = codes.includes('TransactionConflict');
    const fresh = await load(req);
    if (!fresh.hub || !fresh.shelter) throw new HttpError(404, { error: 'NOT_FOUND' });
    const reason = retryable ? 'TRANSACTION_CONFLICT' : (conflictReason(req, fresh.hub, fresh.shelter) ?? 'CONCURRENT_UPDATE');
    logger.info('claim rejected', { reason, codes, volunteerId: req.volunteerId });
    return conflict(reason, retryable, fresh.hub, fresh.shelter);
  }

  logger.info('claim created', { claimId, hubId: req.hubId, shelterId: req.shelterId, qty: req.qty });
  return json(200, { ...successBody, replayed: false });
});
