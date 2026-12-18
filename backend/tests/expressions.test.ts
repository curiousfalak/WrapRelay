import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ddb } from '../src/lib/db';
import { expireClaim, forceRerouteRequired, patchStatus, reserve, resetDb } from './helpers';

interface Expr {
  UpdateExpression?: string;
  ConditionExpression?: string;
  ExpressionAttributeNames?: Record<string, string>;
  ExpressionAttributeValues?: Record<string, unknown>;
}

function problems(e: Expr): string[] {
  const text = `${e.UpdateExpression ?? ''} ${e.ConditionExpression ?? ''}`;
  const out: string[] = [];
  const used = (token: string) => new RegExp(`${token.replace(/[#:]/g, '\\$&')}(?![A-Za-z0-9_])`).test(text);
  for (const name of Object.keys(e.ExpressionAttributeNames ?? {})) if (!used(name)) out.push(`unused name ${name}`);
  for (const value of Object.keys(e.ExpressionAttributeValues ?? {})) if (!used(value)) out.push(`unused value ${value}`);
  for (const token of text.match(/[#:][A-Za-z][A-Za-z0-9_]*/g) ?? []) {
    const map = token.startsWith('#') ? e.ExpressionAttributeNames : e.ExpressionAttributeValues;
    if (!map || !(token in map)) out.push(`undefined ${token}`);
  }
  return out;
}

// Real DynamoDB rejects unused or undefined placeholders with a ValidationException; lenient mocks do not.
describe('DynamoDB expression hygiene', () => {
  const seen: string[] = [];
  beforeEach(async () => {
    await resetDb();
    seen.length = 0;
    const original = ddb.send.bind(ddb) as (cmd: any) => Promise<unknown>;
    vi.spyOn(ddb, 'send').mockImplementation(((cmd: any) => {
      const input = cmd.input ?? {};
      const exprs: Expr[] = [input, ...(input.TransactItems ?? []).map((i: any) => i.Update ?? i.Put ?? {})];
      for (const e of exprs) for (const p of problems(e)) seen.push(`${cmd.constructor.name}: ${p}`);
      return original(cmd);
    }) as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('every write path uses exactly the placeholders it declares', async () => {
    const a = await reserve(4);
    await patchStatus(a.claimId, { volunteerId: 'Aarav', nextStatus: 'IN_TRANSIT' }, randomUUID());
    await patchStatus(a.claimId, { volunteerId: 'Aarav', nextStatus: 'DELIVERED' });

    const b = await reserve(3);
    await patchStatus(b.claimId, { volunteerId: 'Aarav', nextStatus: 'RELEASED' });

    const c = await reserve(2);
    await expireClaim(c.claimId);
    await patchStatus(c.claimId, { volunteerId: 'Meera', nextStatus: 'RELEASED' });

    const d = await reserve(2);
    await patchStatus(d.claimId, { volunteerId: 'Aarav', nextStatus: 'IN_TRANSIT' });
    await forceRerouteRequired(d, 1);
    await patchStatus(d.claimId, { volunteerId: 'Aarav', nextStatus: 'RETURN_EXCESS' });

    expect(seen).toEqual([]);
  });
});
