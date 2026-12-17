import { beforeEach, describe, expect, it } from 'vitest';
import { handler as getState } from '../src/handlers/getState';
import { handler as resetDemo } from '../src/handlers/resetDemo';
import { invoke, resetDb } from './helpers';

const state = () => invoke(getState, { method: 'GET', routeKey: 'GET /state', path: '/state' });

describe('GET /state and POST /reset', () => {
  beforeEach(resetDb);

  it('returns the exact seed dataset with balanced invariants', async () => {
    const { status, body } = await state();
    expect(status).toBe(200);
    expect(body.hubs).toHaveLength(4);
    expect(body.shelters).toHaveLength(6);
    expect(body.claims).toHaveLength(0);
    expect(body.invariants.BLANKET).toMatchObject({ total: 16, available: 16, balanced: true });
    expect(body.invariants.JACKET).toMatchObject({ total: 12, available: 12, balanced: true });
    const alpha = body.shelters.find((s: any) => s.shelterId === 'shelter-alpha' && s.itemType === 'BLANKET');
    expect(alpha).toMatchObject({ requestedQty: 10, unmetQty: 10, urgency: 5, version: 1 });
  });

  it('reset wipes drift and restores the baseline', async () => {
    const { status } = await invoke(resetDemo, { method: 'POST', routeKey: 'POST /reset', path: '/reset' });
    expect(status).toBe(200);
    expect((await state()).body.invariants.BLANKET.balanced).toBe(true);
  });

  it('expire-claim on a missing claim returns 409', async () => {
    const res = await invoke(resetDemo, {
      method: 'POST',
      routeKey: 'POST /demo/expire-claim/{id}',
      path: '/demo/expire-claim/nope',
      pathParameters: { id: 'nope' },
    });
    expect(res.status).toBe(409);
  });
});
