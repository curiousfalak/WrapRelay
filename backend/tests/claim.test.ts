import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { baseClaim, getStateBody, postClaim, resetDb } from './helpers';

describe('POST /claim', () => {
  beforeEach(resetDb);

  it('reserves stock, allocates the shelter and keeps the invariant balanced', async () => {
    const res = await postClaim(await baseClaim({ qty: 4 }), randomUUID());
    expect(res.status).toBe(200);
    expect(res.body.replayed).toBe(false);
    expect(res.body.claim).toMatchObject({ status: 'RESERVED', quantity: 4, volunteerId: 'Aarav' });

    const state = await getStateBody();
    const hub = state.hubs.find((h: any) => h.hubId === 'hub-north' && h.itemType === 'BLANKET');
    const shelter = state.shelters.find((s: any) => s.shelterId === 'shelter-alpha' && s.itemType === 'BLANKET');
    expect(hub).toMatchObject({ availableQty: 6, reservedQty: 4, version: 2 });
    expect(shelter).toMatchObject({ allocatedQty: 4, unmetQty: 6, version: 2 });
    expect(state.invariants.BLANKET).toMatchObject({ total: 16, reserved: 4, balanced: true });
    expect(state.invariants.JACKET.available).toBe(12);
  });

  it('requires an Idempotency-Key', async () => {
    const res = await postClaim(await baseClaim());
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('MISSING_IDEMPOTENCY_KEY');
  });

  it('replays the saved response for a duplicate key and creates one claim only', async () => {
    const key = randomUUID();
    const body = await baseClaim({ qty: 3 });
    const first = await postClaim(body, key);
    const second = await postClaim(body, key);
    expect(second.status).toBe(200);
    expect(second.body.replayed).toBe(true);
    expect(second.body.claimId).toBe(first.body.claimId);
    expect((await getStateBody()).claims).toHaveLength(1);
  });

  it('matches reordered JSON keys to the same canonical hash', async () => {
    const key = randomUUID();
    const body = await baseClaim({ qty: 3 });
    const first = await postClaim(body, key);
    const reordered = JSON.stringify(Object.fromEntries(Object.entries(body).reverse()));
    const second = await postClaim(reordered, key);
    expect(second.status).toBe(200);
    expect(second.body.claimId).toBe(first.body.claimId);
  });

  it('returns 422 when a key is reused with a different payload', async () => {
    const key = randomUUID();
    const body = await baseClaim({ qty: 3 });
    await postClaim(body, key);
    const res = await postClaim({ ...body, qty: 2 }, key);
    expect(res.status).toBe(422);
  });

  it('rejects a stale UI view with fresh versions in the 409 body', async () => {
    const stale = await baseClaim({ qty: 2 });
    await postClaim(await baseClaim({ qty: 2 }), randomUUID());
    const res = await postClaim(stale, randomUUID());
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ reason: 'STALE_HUB_VERSION', hub: { version: 2, availableQty: 8 } });
  });

  it('rejects a claim above the shelter unmet need and above hub stock', async () => {
    const over = await postClaim(await baseClaim({ hubId: 'hub-south', shelterId: 'shelter-alpha', qty: 7 }), randomUUID());
    expect(over.status).toBe(409);
    expect(over.body.reason).toBe('INSUFFICIENT_STOCK');

    await postClaim(await baseClaim({ qty: 10 }), randomUUID());
    const noNeed = await postClaim(await baseClaim({ hubId: 'hub-south', shelterId: 'shelter-alpha', qty: 1 }), randomUUID());
    expect(noNeed.status).toBe(409);
    expect(noNeed.body.reason).toBe('INSUFFICIENT_NEED');
  });

  it('keeps BLANKET and JACKET stock independent', async () => {
    const res = await postClaim(await baseClaim({ itemType: 'JACKET', qty: 6 }), randomUUID());
    expect(res.status).toBe(200);
    const state = await getStateBody();
    expect(state.invariants.JACKET).toMatchObject({ reserved: 6, available: 6, balanced: true });
    expect(state.invariants.BLANKET).toMatchObject({ reserved: 0, available: 16 });
  });

  it('returns 404 for an unknown hub', async () => {
    const body = { ...(await baseClaim()), hubId: 'hub-nowhere' };
    const res = await postClaim(body, randomUUID());
    expect(res.status).toBe(404);
  });
});
