import { BatchGetCommand, GetCommand, QueryCommand, TransactWriteCommand, type BatchGetCommandOutput } from '@aws-sdk/lib-dynamodb';
import { ddb, INDEXES, TABLES } from '../lib/db';
import { loadOpenNeeds, rank, toSuggestion } from '../lib/dispatch';
import { buildUpdate } from '../lib/expr';
import { cancellationCodes, HttpError, json, parseBody, pathParam, withErrors } from '../lib/http';
import type { TransactItem } from '../lib/idempotency';
import { planReduction } from '../lib/reconcile';
import { logger, needRequestSchema, unmetQty, type Claim, type NeedRequest, type Shelter } from '../lib/schemas';

const MAX_ATTEMPTS = 3;
const TERMINAL_TTL_SECONDS = 7 * 24 * 60 * 60;
const maxAffected = (): number => Number(process.env.MAX_AFFECTED_CLAIMS ?? 40);
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const shelterView = (s: Shelter) => ({
  shelterId: s.shelterId,
  itemType: s.itemType,
  requestedQty: s.requestedQty,
  allocatedQty: s.allocatedQty,
  deliveredQty: s.deliveredQty,
  unmetQty: unmetQty(s),
  version: s.version,
});

type Affected = { claimId: string; action: 'SHRUNK' | 'RELEASED' | 'REROUTE_REQUIRED'; qty: number };

// GSI_ByShelter is eventually consistent, so it only supplies candidate ids; the claims themselves are re-read with strong consistency.
async function claimsForShelter(shelterId: string, itemType: string): Promise<Claim[]> {
  const ids = new Set<string>();
  for (const status of ['RESERVED', 'IN_TRANSIT', 'REROUTE_REQUIRED']) {
    let startKey: Record<string, unknown> | undefined;
    do {
      const res = await ddb.send(
        new QueryCommand({
          TableName: TABLES.claims,
          IndexName: INDEXES.byShelter,
          KeyConditionExpression: 'shelterId = :s AND begins_with(itemTypeStatus, :p)',
          ExpressionAttributeValues: { ':s': shelterId, ':p': `${itemType}#${status}#` },
          ...(startKey ? { ExclusiveStartKey: startKey } : {}),
        }),
      );
      for (const item of res.Items ?? []) ids.add(item.claimId as string);
      startKey = res.LastEvaluatedKey;
    } while (startKey);
  }

  const claims: Claim[] = [];
  const all = [...ids];
  for (let i = 0; i < all.length; i += 100) {
    let keys: Record<string, unknown>[] | undefined = all.slice(i, i + 100).map((claimId) => ({ claimId }));
    while (keys && keys.length > 0) {
      const res: BatchGetCommandOutput = await ddb.send(
        new BatchGetCommand({ RequestItems: { [TABLES.claims]: { Keys: keys, ConsistentRead: true } } }),
      );
      claims.push(...((res.Responses?.[TABLES.claims] ?? []) as Claim[]));
      keys = res.UnprocessedKeys?.[TABLES.claims]?.Keys as Record<string, unknown>[] | undefined;
    }
  }
  return claims.filter(
    (c) =>
      c.shelterId === shelterId &&
      c.itemType === itemType &&
      (c.status === 'RESERVED' || c.status === 'IN_TRANSIT' || c.status === 'REROUTE_REQUIRED'),
  );
}

async function attempt(shelterId: string, req: NeedRequest, last: boolean) {
  const read = async (): Promise<Shelter | undefined> =>
    (await ddb.send(new GetCommand({ TableName: TABLES.shelters, Key: { shelterId, itemType: req.itemType }, ConsistentRead: true })))
      .Item as Shelter | undefined;

  const shelter = await read();
  if (!shelter) throw new HttpError(404, { error: 'SHELTER_NOT_FOUND' });
  if (shelter.version !== req.expectedShelterVersion) {
    return json(409, { error: 'NEED_CONFLICT', reason: 'STALE_SHELTER_VERSION', retryable: false, shelter: shelterView(shelter) });
  }
  if (req.newRequestedQty < shelter.deliveredQty) {
    throw new HttpError(400, {
      error: 'NEED_BELOW_DELIVERED',
      message: `${shelter.deliveredQty} already delivered; the request cannot drop below that.`,
      shelter: shelterView(shelter),
    });
  }
  if (req.newRequestedQty === shelter.requestedQty) return json(200, { shelter: shelterView(shelter), affected: [] });

  const now = Date.now();
  const overflow = Math.max(0, shelter.allocatedQty - (req.newRequestedQty - shelter.deliveredQty));
  const items: TransactItem[] = [];
  const affected: Affected[] = [];

  if (overflow > 0) {
    const claims = await claimsForShelter(shelterId, req.itemType);
    const allocated = claims.reduce((n, c) => n + (c.status === 'REROUTE_REQUIRED' ? c.quantity - c.excessQty : c.quantity), 0);
    if (allocated !== shelter.allocatedQty) {
      // A committed claim not yet visible in the index (or a concurrent change): retry rather than reconcile a partial picture.
      if (!last) return 'RETRY' as const;
      return json(409, { error: 'NEED_CONFLICT', reason: 'INDEX_LAG', retryable: true, shelter: shelterView(shelter) });
    }

    const takes = planReduction(claims, overflow);
    if (takes.length > maxAffected()) {
      return json(413, {
        error: 'TOO_MANY_CLAIMS_AFFECTED',
        message: `This change touches ${takes.length} claims; the synchronous limit is ${maxAffected()}.`,
        affected: takes.length,
        max: maxAffected(),
      });
    }

    const open = takes.some((t) => t.claim.status !== 'RESERVED') ? await loadOpenNeeds(shelter.cityId, req.itemType) : [];
    const hubReturns = new Map<string, number>();

    for (const { claim, take } of takes) {
      if (claim.status === 'RESERVED') {
        hubReturns.set(claim.hubId, (hubReturns.get(claim.hubId) ?? 0) + take);
        const whole = take === claim.quantity;
        items.push(
          buildUpdate({
            table: TABLES.claims,
            key: { claimId: claim.claimId },
            update: whole
              ? 'SET #status = :released, itemTypeStatus = :its, #version = #version + :one, updatedAt = :now, #ttl = :ttl'
              : 'SET quantity = :nq, #version = #version + :one, updatedAt = :now',
            condition: '#status = :reserved AND #version = :v',
            values: {
              ':released': 'RELEASED',
              ':reserved': 'RESERVED',
              ':its': `${claim.itemType}#RELEASED#${claim.claimId}`,
              ':nq': claim.quantity - take,
              ':ttl': Math.floor(now / 1000) + TERMINAL_TTL_SECONDS,
              ':one': 1,
              ':now': now,
              ':v': claim.version,
            },
          }),
        );
        affected.push({ claimId: claim.claimId, action: whole ? 'RELEASED' : 'SHRUNK', qty: take });
      } else {
        const excess = (claim.status === 'REROUTE_REQUIRED' ? claim.excessQty : 0) + take;
        const best = rank(open, shelter, excess, [shelter.shelterId])[0];
        const s = toSuggestion(best, claim.itemType);
        items.push(
          buildUpdate({
            table: TABLES.claims,
            key: { claimId: claim.claimId },
            update:
              'SET #status = :rr, itemTypeStatus = :its, excessQty = :ne, suggestedShelterId = :ss, suggestedDistanceKm = :sd, ' +
              'suggestedReason = :sr, #version = #version + :one, updatedAt = :now',
            condition: '#status = :from AND #version = :v',
            values: {
              ':rr': 'REROUTE_REQUIRED',
              ':from': claim.status,
              ':its': `${claim.itemType}#REROUTE_REQUIRED#${claim.claimId}`,
              ':ne': excess,
              ':ss': s.suggestedShelterId,
              ':sd': s.suggestedDistanceKm,
              ':sr': s.suggestedReason,
              ':one': 1,
              ':now': now,
              ':v': claim.version,
            },
          }),
        );
        affected.push({ claimId: claim.claimId, action: 'REROUTE_REQUIRED', qty: take });
      }
    }

    // Returns are aggregated per hub: DynamoDB rejects two operations on the same key in one transaction.
    for (const [hubId, qty] of hubReturns) {
      items.push(
        buildUpdate({
          table: TABLES.hubs,
          key: { hubId, itemType: req.itemType },
          update: 'SET availableQty = availableQty + :q, reservedQty = reservedQty - :q, #version = #version + :one, updatedAt = :now',
          condition: 'attribute_exists(hubId) AND reservedQty >= :q',
          values: { ':q': qty, ':one': 1, ':now': now },
        }),
      );
    }
  }

  items.unshift(
    buildUpdate({
      table: TABLES.shelters,
      key: { shelterId, itemType: req.itemType },
      update:
        overflow > 0
          ? 'SET requestedQty = :r, allocatedQty = allocatedQty - :o, #version = #version + :one, updatedAt = :now'
          : 'SET requestedQty = :r, #version = #version + :one, updatedAt = :now',
      condition: 'attribute_exists(shelterId) AND #version = :ev AND allocatedQty = :a',
      values: { ':r': req.newRequestedQty, ':o': overflow, ':one': 1, ':now': now, ':ev': shelter.version, ':a': shelter.allocatedQty },
    }),
  );

  try {
    await ddb.send(new TransactWriteCommand({ TransactItems: items }));
  } catch (err) {
    const codes = cancellationCodes(err);
    if (!codes) throw err;
    const fresh = (await read()) ?? shelter;
    const reason = codes.includes('TransactionConflict') ? 'TRANSACTION_CONFLICT' : 'CONCURRENT_UPDATE';
    logger.info('need change rejected', { shelterId, reason, codes });
    return json(409, { error: 'NEED_CONFLICT', reason, retryable: true, shelter: shelterView(fresh) });
  }

  logger.info('need changed', { shelterId, itemType: req.itemType, from: shelter.requestedQty, to: req.newRequestedQty, affected: affected.length });
  return json(200, {
    shelter: {
      ...shelterView(shelter),
      requestedQty: req.newRequestedQty,
      allocatedQty: shelter.allocatedQty - overflow,
      unmetQty: req.newRequestedQty - (shelter.allocatedQty - overflow) - shelter.deliveredQty,
      version: shelter.version + 1,
    },
    affected,
  });
}

export const handler = withErrors(async (event) => {
  const shelterId = pathParam(event, 'id');
  const req = parseBody(event, needRequestSchema);
  for (let n = 1; ; n++) {
    const out = await attempt(shelterId, req, n === MAX_ATTEMPTS);
    if (out !== 'RETRY') return out;
    await sleep(120 * n);
  }
});
