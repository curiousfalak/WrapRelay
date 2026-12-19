import { randomUUID } from 'node:crypto';
import { GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, TABLES } from '../lib/db';
import { loadOpenNeeds, rank, toSuggestion } from '../lib/dispatch';
import { buildUpdate } from '../lib/expr';
import { cancellationCodes, header, HttpError, json, parseBody, pathParam, withErrors } from '../lib/http';
import { lookupRequest, recordRequest, requestKeyFor, resolvePrior, type TransactItem } from '../lib/idempotency';
import { hashPayload, logger, rerouteRequestSchema, unmetQty, type Claim, type Shelter } from '../lib/schemas';

const ROUTE = 'POST /claim/{id}/reroute';

const view = (s: Shelter) => ({ shelterId: s.shelterId, itemType: s.itemType, unmetQty: unmetQty(s), version: s.version });

export const handler = withErrors(async (event) => {
  const claimId = pathParam(event, 'id');
  const idemKey = header(event, 'idempotency-key');
  if (!idemKey) throw new HttpError(400, { error: 'MISSING_IDEMPOTENCY_KEY' });
  const req = parseBody(event, rerouteRequestSchema);

  const requestKey = requestKeyFor(ROUTE, idemKey);
  const requestHash = hashPayload({ route: ROUTE, claimId, body: req });
  const replay = resolvePrior(await lookupRequest(requestKey, requestHash));
  if (replay) return replay;

  const getClaim = async (): Promise<Claim | undefined> =>
    (await ddb.send(new GetCommand({ TableName: TABLES.claims, Key: { claimId }, ConsistentRead: true }))).Item as Claim | undefined;
  const getShelter = async (shelterId: string, itemType: string): Promise<Shelter | undefined> =>
    (await ddb.send(new GetCommand({ TableName: TABLES.shelters, Key: { shelterId, itemType }, ConsistentRead: true }))).Item as
      | Shelter
      | undefined;

  const claim = await getClaim();
  if (!claim) throw new HttpError(404, { error: 'CLAIM_NOT_FOUND' });
  if (claim.volunteerId !== req.volunteerId) throw new HttpError(403, { error: 'NOT_OWNER' });
  if (claim.status !== 'REROUTE_REQUIRED') throw new HttpError(409, { error: 'INVALID_TRANSITION', from: claim.status, to: 'IN_TRANSIT', claim });
  if (req.targetShelterId === claim.shelterId) throw new HttpError(400, { error: 'TARGET_IS_CURRENT_SHELTER' });

  const rerouteQty = req.rerouteQty ?? claim.excessQty;
  if (rerouteQty < 1 || rerouteQty > claim.excessQty) {
    throw new HttpError(400, { error: 'INVALID_REROUTE_QTY', message: `Reroutable quantity is 1 to ${claim.excessQty}.`, claim });
  }

  const [origin, target] = await Promise.all([getShelter(claim.shelterId, claim.itemType), getShelter(req.targetShelterId, claim.itemType)]);
  if (!origin) throw new HttpError(404, { error: 'ORIGIN_SHELTER_NOT_FOUND' });
  if (!target) throw new HttpError(404, { error: 'TARGET_SHELTER_NOT_FOUND' });

  const nextAfter = async (exclude: string[], excess: number) => {
    const best = rank(await loadOpenNeeds(origin.cityId, claim.itemType), origin, excess, exclude)[0];
    return { nextSuggestedShelterId: best?.shelterId ?? null, nextSuggestedDistanceKm: best ? Math.round(best.distanceKm * 10) / 10 : null };
  };
  const conflict = async (reason: string, retryable: boolean, current: Claim, tgt: Shelter) =>
    json(409, {
      error: 'REROUTE_CONFLICT',
      reason,
      retryable,
      claim: current,
      target: view(tgt),
      ...(await nextAfter([claim.shelterId, tgt.shelterId], rerouteQty)),
    });

  if (unmetQty(target) < rerouteQty) return conflict('TARGET_FULL', false, claim, target);

  const now = Date.now();
  const nowSec = Math.floor(now / 1000);
  const newQuantity = claim.quantity - rerouteQty;
  const newExcess = claim.excessQty - rerouteQty;
  const inPlace = newQuantity === 0;
  const stillFlagged = newExcess > 0;

  const open = stillFlagged ? await loadOpenNeeds(origin.cityId, claim.itemType) : [];
  const suggestion = toSuggestion(stillFlagged ? rank(open, origin, newExcess, [claim.shelterId, target.shelterId])[0] : undefined, claim.itemType);

  const parentStatus = inPlace ? 'IN_TRANSIT' : stillFlagged ? 'REROUTE_REQUIRED' : 'IN_TRANSIT';
  const parent: Claim = inPlace
    ? { ...claim, shelterId: target.shelterId, status: 'IN_TRANSIT', excessQty: 0, suggestedShelterId: null, suggestedDistanceKm: null, suggestedReason: null }
    : { ...claim, quantity: newQuantity, excessQty: newExcess, status: parentStatus, ...suggestion };
  parent.itemTypeStatus = `${claim.itemType}#${parent.status}#${claim.claimId}`;
  parent.version = claim.version + 1;
  parent.updatedAt = now;

  const child: Claim | undefined = inPlace
    ? undefined
    : {
        claimId: `clm_${randomUUID()}`,
        hubId: claim.hubId,
        shelterId: target.shelterId,
        itemType: claim.itemType,
        volunteerId: claim.volunteerId,
        quantity: rerouteQty,
        status: 'IN_TRANSIT',
        claimExpiresAt: claim.claimExpiresAt,
        excessQty: 0,
        suggestedShelterId: null,
        suggestedDistanceKm: null,
        suggestedReason: null,
        parentClaimId: claim.claimId,
        itemTypeStatus: `${claim.itemType}#IN_TRANSIT#`,
        version: 1,
        updatedAt: now,
      };
  if (child) child.itemTypeStatus = `${claim.itemType}#IN_TRANSIT#${child.claimId}`;

  const body = {
    claim: parent,
    ...(child ? { child } : {}),
    target: { ...view(target), unmetQty: unmetQty(target) - rerouteQty, version: target.version + 1 },
  };

  const items: TransactItem[] = [
    recordRequest(requestKey, requestHash, 200, body, nowSec),
    buildUpdate({
      table: TABLES.claims,
      key: { claimId: claim.claimId },
      update:
        'SET shelterId = :shelter, quantity = :q, excessQty = :ne, #status = :ns, itemTypeStatus = :its, suggestedShelterId = :ss, ' +
        'suggestedDistanceKm = :sd, suggestedReason = :sr, #version = :newv, updatedAt = :now',
      condition: '#status = :from AND #version = :v AND excessQty = :e',
      values: {
        ':shelter': parent.shelterId,
        ':q': parent.quantity,
        ':ne': parent.excessQty,
        ':ns': parent.status,
        ':its': parent.itemTypeStatus,
        ':ss': parent.suggestedShelterId,
        ':sd': parent.suggestedDistanceKm,
        ':sr': parent.suggestedReason,
        ':newv': parent.version,
        ':now': now,
        ':from': 'REROUTE_REQUIRED',
        ':v': claim.version,
        ':e': claim.excessQty,
      },
    }),
    // Pinning the target version makes "unmet need >= qty" (checked above) hold at commit time; arithmetic is not allowed in conditions.
    buildUpdate({
      table: TABLES.shelters,
      key: { shelterId: target.shelterId, itemType: claim.itemType },
      update: 'SET allocatedQty = allocatedQty + :q, #version = #version + :one, updatedAt = :now',
      condition: 'attribute_exists(shelterId) AND #version = :tv',
      values: { ':q': rerouteQty, ':one': 1, ':now': now, ':tv': target.version },
    }),
  ];
  if (child) items.push({ Put: { TableName: TABLES.claims, Item: child, ConditionExpression: 'attribute_not_exists(claimId)' } });

  try {
    await ddb.send(new TransactWriteCommand({ TransactItems: items }));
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
    const [freshClaim, freshTarget] = await Promise.all([getClaim(), getShelter(target.shelterId, claim.itemType)]);
    const reason = retryable ? 'TRANSACTION_CONFLICT' : freshClaim?.status !== 'REROUTE_REQUIRED' ? 'CLAIM_CHANGED' : 'TARGET_CHANGED';
    logger.info('reroute rejected', { claimId, reason, codes });
    return conflict(reason, retryable, freshClaim ?? claim, freshTarget ?? target);
  }

  logger.info('claim rerouted', { claimId, from: claim.shelterId, to: target.shelterId, qty: rerouteQty, inPlace });
  return json(200, { ...body, replayed: false });
});
