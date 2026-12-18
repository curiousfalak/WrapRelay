import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { expireClaim, forceRerouteRequired, getStateBody, patchStatus, postClaim, baseClaim, reserve, resetDb } from './helpers';

const hubOf = (state: any, hubId = 'hub-north') => state.hubs.find((h: any) => h.hubId === hubId && h.itemType === 'BLANKET');
const alphaOf = (state: any) => state.shelters.find((s: any) => s.shelterId === 'shelter-alpha' && s.itemType === 'BLANKET');

describe('claim lifecycle, leases and idempotency', () => {
  beforeEach(resetDb);

  it('owner picks up a reserved claim: stock moves from reserved to in-transit', async () => {
    const claim = await reserve(4);
    const res = await patchStatus(claim.claimId, { volunteerId: 'Aarav', nextStatus: 'IN_TRANSIT' });
    expect(res.status).toBe(200);
    expect(res.body.claim.status).toBe('IN_TRANSIT');
    const state = await getStateBody();
    expect(hubOf(state)).toMatchObject({ availableQty: 6, reservedQty: 0 });
    expect(state.invariants.BLANKET).toMatchObject({ reserved: 0, inTransit: 4, balanced: true });
  });

  it('blocks another volunteer from picking up or releasing an unexpired claim', async () => {
    const claim = await reserve(4);
    expect((await patchStatus(claim.claimId, { volunteerId: 'Meera', nextStatus: 'IN_TRANSIT' })).status).toBe(403);
    expect((await patchStatus(claim.claimId, { volunteerId: 'Meera', nextStatus: 'RELEASED' })).status).toBe(403);
    expect((await getStateBody()).invariants.BLANKET).toMatchObject({ reserved: 4, balanced: true });
  });

  it('owner can release anytime and stock returns to the hub and shelter need', async () => {
    const claim = await reserve(4);
    const res = await patchStatus(claim.claimId, { volunteerId: 'Aarav', nextStatus: 'RELEASED' });
    expect(res.status).toBe(200);
    const state = await getStateBody();
    expect(hubOf(state)).toMatchObject({ availableQty: 10, reservedQty: 0 });
    expect(alphaOf(state)).toMatchObject({ allocatedQty: 0, unmetQty: 10 });
    expect(state.invariants.BLANKET.balanced).toBe(true);
  });

  it('expired lease blocks pickup (409) and lets another volunteer release (200)', async () => {
    const claim = await reserve(4);
    expect((await expireClaim(claim.claimId)).status).toBe(200);

    const pickup = await patchStatus(claim.claimId, { volunteerId: 'Aarav', nextStatus: 'IN_TRANSIT' });
    expect(pickup.status).toBe(409);
    expect(pickup.body.error).toBe('LEASE_EXPIRED');

    const release = await patchStatus(claim.claimId, { volunteerId: 'Meera', nextStatus: 'RELEASED' });
    expect(release.status).toBe(200);
    const state = await getStateBody();
    expect(hubOf(state)).toMatchObject({ availableQty: 10, reservedQty: 0 });
    expect(state.invariants.BLANKET.balanced).toBe(true);
  });

  it('delivers an in-transit claim: allocated becomes delivered', async () => {
    const claim = await reserve(4);
    await patchStatus(claim.claimId, { volunteerId: 'Aarav', nextStatus: 'IN_TRANSIT' });
    expect((await patchStatus(claim.claimId, { volunteerId: 'Meera', nextStatus: 'DELIVERED' })).status).toBe(403);
    const res = await patchStatus(claim.claimId, { volunteerId: 'Aarav', nextStatus: 'DELIVERED' });
    expect(res.status).toBe(200);
    const state = await getStateBody();
    expect(alphaOf(state)).toMatchObject({ allocatedQty: 0, deliveredQty: 4, unmetQty: 6 });
    expect(state.invariants.BLANKET).toMatchObject({ delivered: 4, inTransit: 0, available: 12, balanced: true });
  });

  it('rejects illegal transitions with 409', async () => {
    const claim = await reserve(4);
    const early = await patchStatus(claim.claimId, { volunteerId: 'Aarav', nextStatus: 'DELIVERED' });
    expect(early.status).toBe(409);
    expect(early.body.error).toBe('INVALID_TRANSITION');
    await patchStatus(claim.claimId, { volunteerId: 'Aarav', nextStatus: 'RELEASED' });
    const again = await patchStatus(claim.claimId, { volunteerId: 'Aarav', nextStatus: 'IN_TRANSIT' });
    expect(again.status).toBe(409);
  });

  it('rejects a stale expectedClaimVersion', async () => {
    const claim = await reserve(4);
    const res = await patchStatus(claim.claimId, { volunteerId: 'Aarav', nextStatus: 'IN_TRANSIT', expectedClaimVersion: 99 });
    expect(res.status).toBe(409);
    expect(res.body.reason).toBe('STALE_CLAIM_VERSION');
  });

  it('REROUTE_REQUIRED -> DELIVERED is blocked with 409', async () => {
    const claim = await reserve(4);
    await patchStatus(claim.claimId, { volunteerId: 'Aarav', nextStatus: 'IN_TRANSIT' });
    await forceRerouteRequired(claim, 3);
    const res = await patchStatus(claim.claimId, { volunteerId: 'Aarav', nextStatus: 'DELIVERED' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('REROUTE_REQUIRED');
    expect(alphaOf(await getStateBody()).deliveredQty).toBe(0);
  });

  it('RETURN_EXCESS sends the surplus to the hub and keeps the rest in transit', async () => {
    const claim = await reserve(4);
    await patchStatus(claim.claimId, { volunteerId: 'Aarav', nextStatus: 'IN_TRANSIT' });
    await forceRerouteRequired(claim, 3);
    const res = await patchStatus(claim.claimId, { volunteerId: 'Aarav', nextStatus: 'RETURN_EXCESS' });
    expect(res.status).toBe(200);
    expect(res.body.claim).toMatchObject({ status: 'IN_TRANSIT', quantity: 1, excessQty: 0 });
    const state = await getStateBody();
    expect(hubOf(state)).toMatchObject({ availableQty: 9 });
    expect(state.invariants.BLANKET).toMatchObject({ inTransit: 1, balanced: true });
  });

  it('RETURN_EXCESS of the whole quantity releases the claim', async () => {
    const claim = await reserve(4);
    await patchStatus(claim.claimId, { volunteerId: 'Aarav', nextStatus: 'IN_TRANSIT' });
    await forceRerouteRequired(claim, 4);
    const res = await patchStatus(claim.claimId, { volunteerId: 'Aarav', nextStatus: 'RETURN_EXCESS' });
    expect(res.body.claim.status).toBe('RELEASED');
    const state = await getStateBody();
    expect(hubOf(state)).toMatchObject({ availableQty: 10 });
    expect(state.invariants.BLANKET.balanced).toBe(true);
  });

  it('PATCH with an Idempotency-Key replays instead of applying twice', async () => {
    const claim = await reserve(4);
    const key = randomUUID();
    const body = { volunteerId: 'Aarav', nextStatus: 'RELEASED' };
    const first = await patchStatus(claim.claimId, body, key);
    const second = await patchStatus(claim.claimId, body, key);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.replayed).toBe(true);
    expect(hubOf(await getStateBody())).toMatchObject({ availableQty: 10 });
    expect((await patchStatus(claim.claimId, { ...body, volunteerId: 'Meera' }, key)).status).toBe(422);
  });

  it('POST /claim duplicate key replays the same claimId, reordered keys match, tampering is 422', async () => {
    const key = randomUUID();
    const body = await baseClaim({ qty: 3 });
    const first = await postClaim(body, key);
    const reordered = await postClaim(JSON.stringify(Object.fromEntries(Object.entries(body).reverse())), key);
    expect(reordered.body).toMatchObject({ replayed: true, claimId: first.body.claimId });
    expect((await postClaim({ ...body, qty: 2 }, key)).status).toBe(422);
  });
});
