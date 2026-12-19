import { randomBytes } from 'node:crypto';
import { GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, TABLES } from '../lib/db';
import { cancellationCodes, json, parseBody, pathParam, withErrors } from '../lib/http';
import {
  createHubRequestSchema,
  createShelterRequestSchema,
  intakeRequestSchema,
  LEDGER_HUB_ID,
  logger,
  type Hub,
  type Shelter,
} from '../lib/schemas';
import { CITY_ID, SEED_TOTALS } from '../lib/seedData';

function makeSlugId(prefix: 'hub' | 'shelter', name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  const suffix = randomBytes(3).toString('hex');
  return `${prefix}-${slug || 'site'}-${suffix}`;
}

export const handler = withErrors(async (event) => {
  const now = Date.now();

  if (event.routeKey === 'POST /hubs/{id}/intake') {
    const hubId = pathParam(event, 'id');
    if (hubId === LEDGER_HUB_ID) return json(400, { error: 'INVALID_HUB_ID' });

    const req = parseBody(event, intakeRequestSchema);
    const isRemove = req.action === 'REMOVE';

    try {
      if (isRemove) {
        await ddb.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Update: {
                  TableName: TABLES.hubs,
                  Key: { hubId, itemType: req.itemType },
                  UpdateExpression: 'SET availableQty = availableQty - :qty, #version = #version + :one, updatedAt = :now',
                  ConditionExpression: 'attribute_exists(hubId) AND availableQty >= :qty',
                  ExpressionAttributeNames: { '#version': 'version' },
                  ExpressionAttributeValues: { ':qty': req.qty, ':one': 1, ':now': now },
                },
              },
              {
                Update: {
                  TableName: TABLES.hubs,
                  Key: { hubId: LEDGER_HUB_ID, itemType: req.itemType },
                  UpdateExpression: 'SET expectedTotal = expectedTotal - :qty, updatedAt = :now',
                  ConditionExpression: 'attribute_exists(hubId) AND expectedTotal >= :qty',
                  ExpressionAttributeValues: { ':qty': req.qty, ':now': now },
                },
              },
            ],
          }),
        );
      } else {
        await ddb.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Update: {
                  TableName: TABLES.hubs,
                  Key: { hubId, itemType: req.itemType },
                  UpdateExpression: 'SET availableQty = availableQty + :qty, #version = #version + :one, updatedAt = :now',
                  ConditionExpression: 'attribute_exists(hubId)',
                  ExpressionAttributeNames: { '#version': 'version' },
                  ExpressionAttributeValues: { ':qty': req.qty, ':one': 1, ':now': now },
                },
              },
              {
                Update: {
                  TableName: TABLES.hubs,
                  Key: { hubId: LEDGER_HUB_ID, itemType: req.itemType },
                  UpdateExpression: 'SET expectedTotal = if_not_exists(expectedTotal, :seed) + :qty, updatedAt = :now',
                  ExpressionAttributeValues: {
                    ':seed': SEED_TOTALS[req.itemType],
                    ':qty': req.qty,
                    ':now': now,
                  },
                },
              },
            ],
          }),
        );
      }
    } catch (err) {
      const codes = cancellationCodes(err);
      if (codes?.[0] === 'ConditionalCheckFailed') {
        if (isRemove) {
          const existing = (
            await ddb.send(
              new GetCommand({
                TableName: TABLES.hubs,
                Key: { hubId, itemType: req.itemType },
                ConsistentRead: true,
              }),
            )
          ).Item as Hub | undefined;
          if (!existing) return json(404, { error: 'HUB_NOT_FOUND' });
          return json(409, {
            error: 'INSUFFICIENT_STOCK',
            message: `Only ${existing.availableQty} available at ${existing.hubName}; cannot remove ${req.qty}.`,
            availableQty: existing.availableQty,
          });
        }
        return json(404, { error: 'HUB_NOT_FOUND' });
      }
      if (isRemove && codes?.[1] === 'ConditionalCheckFailed') {
        return json(409, { error: 'INSUFFICIENT_STOCK', message: 'Ledger total cannot drop below zero.' });
      }
      throw err;
    }

    const delta = isRemove ? -req.qty : req.qty;
    logger.info('hub stock adjusted', { hubId, itemType: req.itemType, action: req.action, qty: req.qty, delta });
    return json(200, {
      ok: true,
      hubId,
      itemType: req.itemType,
      action: req.action,
      addedQty: isRemove ? 0 : req.qty,
      removedQty: isRemove ? req.qty : 0,
      delta,
    });
  }

  if (event.routeKey === 'POST /hubs') {
    const req = parseBody(event, createHubRequestSchema);
    const hubId = makeSlugId('hub', req.hubName);

    const blanketHub: Hub = {
      hubId,
      itemType: 'BLANKET',
      hubName: req.hubName,
      lat: req.lat,
      lng: req.lng,
      availableQty: req.blankets,
      reservedQty: 0,
      version: 1,
      updatedAt: now,
    };
    const jacketHub: Hub = {
      hubId,
      itemType: 'JACKET',
      hubName: req.hubName,
      lat: req.lat,
      lng: req.lng,
      availableQty: req.jackets,
      reservedQty: 0,
      version: 1,
      updatedAt: now,
    };

    await ddb.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: TABLES.hubs,
              Item: blanketHub,
              ConditionExpression: 'attribute_not_exists(hubId)',
            },
          },
          {
            Put: {
              TableName: TABLES.hubs,
              Item: jacketHub,
              ConditionExpression: 'attribute_not_exists(hubId)',
            },
          },
          {
            Update: {
              TableName: TABLES.hubs,
              Key: { hubId: LEDGER_HUB_ID, itemType: 'BLANKET' },
              UpdateExpression: 'SET expectedTotal = if_not_exists(expectedTotal, :seed) + :qty, updatedAt = :now',
              ExpressionAttributeValues: { ':seed': SEED_TOTALS.BLANKET, ':qty': req.blankets, ':now': now },
            },
          },
          {
            Update: {
              TableName: TABLES.hubs,
              Key: { hubId: LEDGER_HUB_ID, itemType: 'JACKET' },
              UpdateExpression: 'SET expectedTotal = if_not_exists(expectedTotal, :seed) + :qty, updatedAt = :now',
              ExpressionAttributeValues: { ':seed': SEED_TOTALS.JACKET, ':qty': req.jackets, ':now': now },
            },
          },
        ],
      }),
    );

    logger.info('hub registered', { hubId, hubName: req.hubName, blankets: req.blankets, jackets: req.jackets });
    return json(201, {
      hubId,
      hubName: req.hubName,
      lat: req.lat,
      lng: req.lng,
      blankets: req.blankets,
      jackets: req.jackets,
    });
  }

  if (event.routeKey === 'POST /shelters') {
    const req = parseBody(event, createShelterRequestSchema);
    const shelterId = makeSlugId('shelter', req.shelterName);

    const blanketShelter: Shelter = {
      shelterId,
      itemType: 'BLANKET',
      shelterName: req.shelterName,
      cityId: CITY_ID,
      cityItemPk: `${CITY_ID}#BLANKET`,
      lat: req.lat,
      lng: req.lng,
      requestedQty: req.blankets,
      allocatedQty: 0,
      deliveredQty: 0,
      urgency: req.urgency,
      version: 1,
      updatedAt: now,
    };
    const jacketShelter: Shelter = {
      shelterId,
      itemType: 'JACKET',
      shelterName: req.shelterName,
      cityId: CITY_ID,
      cityItemPk: `${CITY_ID}#JACKET`,
      lat: req.lat,
      lng: req.lng,
      requestedQty: req.jackets,
      allocatedQty: 0,
      deliveredQty: 0,
      urgency: req.urgency,
      version: 1,
      updatedAt: now,
    };

    await ddb.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: TABLES.shelters,
              Item: blanketShelter,
              ConditionExpression: 'attribute_not_exists(shelterId)',
            },
          },
          {
            Put: {
              TableName: TABLES.shelters,
              Item: jacketShelter,
              ConditionExpression: 'attribute_not_exists(shelterId)',
            },
          },
        ],
      }),
    );

    logger.info('shelter registered', {
      shelterId,
      shelterName: req.shelterName,
      urgency: req.urgency,
      blankets: req.blankets,
      jackets: req.jackets,
    });
    return json(201, {
      shelterId,
      shelterName: req.shelterName,
      lat: req.lat,
      lng: req.lng,
      urgency: req.urgency,
      blankets: req.blankets,
      jackets: req.jackets,
    });
  }

  return json(404, { error: 'NOT_FOUND' });
});
