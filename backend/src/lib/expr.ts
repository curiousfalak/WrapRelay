import type { TransactItem } from './idempotency';

const NAMES: Record<string, string> = { '#status': 'status', '#version': 'version', '#ttl': 'ttl' };

// DynamoDB rejects unused or undefined placeholders, so names and values are derived from what the expressions reference.
export function buildUpdate(p: {
  table: string;
  key: Record<string, unknown>;
  update: string;
  condition: string;
  values: Record<string, unknown>;
}): TransactItem {
  const tokens = new Set(`${p.update} ${p.condition}`.match(/[#:][A-Za-z][A-Za-z0-9_]*/g) ?? []);
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = {};
  for (const token of tokens) {
    if (token.startsWith('#')) {
      const name = NAMES[token];
      if (!name) throw new Error(`unknown attribute alias ${token}`);
      names[token] = name;
    } else {
      if (!(token in p.values)) throw new Error(`missing value for ${token}`);
      values[token] = p.values[token];
    }
  }
  return {
    Update: {
      TableName: p.table,
      Key: p.key,
      UpdateExpression: p.update,
      ConditionExpression: p.condition,
      ...(Object.keys(names).length > 0 ? { ExpressionAttributeNames: names } : {}),
      ExpressionAttributeValues: values,
    },
  };
}
