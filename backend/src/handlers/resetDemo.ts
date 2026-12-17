import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, TABLES } from '../lib/db';
import { json, pathParam, withErrors } from '../lib/http';
import { logger } from '../lib/schemas';
import { resetAndSeed } from '../lib/seedData';

export const handler = withErrors(async (event) => {
  if (process.env.DEMO_MODE !== 'true') return json(404, { error: 'NOT_FOUND' });

  if (event.routeKey === 'POST /demo/expire-claim/{id}') {
    const claimId = pathParam(event, 'id');
    const claimExpiresAt = Math.floor(Date.now() / 1000) - 1;
    try {
      await ddb.send(
        new UpdateCommand({
          TableName: TABLES.claims,
          Key: { claimId },
          UpdateExpression: 'SET claimExpiresAt = :past, #version = #version + :one, updatedAt = :now',
          ConditionExpression: 'attribute_exists(claimId) AND #status = :reserved',
          ExpressionAttributeNames: { '#status': 'status', '#version': 'version' },
          ExpressionAttributeValues: { ':past': claimExpiresAt, ':one': 1, ':now': Date.now(), ':reserved': 'RESERVED' },
        }),
      );
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return json(409, { error: 'CLAIM_NOT_RESERVED_OR_MISSING' });
      throw err;
    }
    logger.info('demo lease expired', { claimId });
    return json(200, { claimId, claimExpiresAt });
  }

  await resetAndSeed();
  logger.info('demo reset');
  return json(200, { ok: true });
});
