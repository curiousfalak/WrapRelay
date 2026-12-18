import { randomUUID } from 'node:crypto';
import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  baseClaim,
  expireClaim,
  getStateBody,
  patchNeed,
  patchStatus,
  postClaim,
  postReroute,
  reserve,
  resetDb,
  setNeed,
} from './helpers';

const shelterOf = (state: any, id: string, type = 'BLANKET') => state.shelters.find((s: any) => s.shelterId === id && s.itemType === type);
const hubOf = (state: any, id = 'hub-north', type = 'BLANKET') => state.hubs.find((h: any) => h.hubId === id && h.itemType === type);

async function inTransit(qty: number, volunteerId = 'Aarav') {
  const claim = await reserve(qty, volunteerId);
  const res = await patchStatus(claim.claimId, { volunteerId, nextStatus: 'IN_TRANSIT' });
  expect(res.status).toBe(200);
  return claim;
}

describe('shelter need changes', () => {
  beforeEach(resetDb);
  afterEach(() => {
    delete process.env.MAX_AFFECTED_CLAIMS;
  });

  it('mid-route drop 10 -> 4 flags REROUTE_REQUIRED and suggests Beta', async () => {
    const claim = await inTransit(10);
    const res = await setNeed('shelter-alpha', 'BLANKET', 4);
    expect(res.status).toBe(200);
    expect(res.body.affected).toEqual([{ claimId: claim.claimId, action: 'REROUTE_REQUIRED', qty: 6 }]);

    const state = await getStateBody();
    const flagged = state.claims.find((c: any) => c.claimId === claim.claimId);
    expect(flagged).toMatchObject({ status: 'REROUTE_REQUIRED', quantity: 10, excessQty: 6, suggestedShelterId: 'shelter-beta' });
    expect(shelterOf(state, 'shelter-alpha')).toMatchObject({ requestedQty: 4, allocatedQty: 4, unmetQty: 0 });
    expect(state.invariants.BLANKET).toMatchObject({ inTransit: 10, balanced: true });
  });

  it('reroute splits atomically: 4 stay with Alpha, 6 go to Beta', async () => {
    const claim = await inTransit(10);
    await setNeed('shelter-alpha', 'BLANKET', 4);
    const res = await postReroute(claim.claimId, { volunteerId: 'Aarav', targetShelterId: 'shelter-beta' }, randomUUID());
    expect(res.status).toBe(200);
    expect(res.body.claim).toMatchObject({ status: 'IN_TRANSIT', quantity: 4, shelterId: 'shelter-alpha' });
    expect(res.body.child).toMatchObject({ status: 'IN_TRANSIT', quantity: 6, shelterId: 'shelter-beta', parentClaimId: claim.claimId });

    const state = await getStateBody();
    expect(shelterOf(state, 'shelter-beta')).toMatchObject({ allocatedQty: 6, unmetQty: 2 });
    expect(state.invariants.BLANKET).toMatchObject({ inTransit: 10, balanced: true });

    const deliver = await patchStatus(res.body.child.claimId, { volunteerId: 'Aarav', nextStatus: 'DELIVERED' });
    expect(deliver.status).toBe(200);
    expect((await getStateBody()).invariants.BLANKET.balanced).toBe(true);
  });

  it('reroute replays on the same Idempotency-Key and rejects a tampered payload', async () => {
    const claim = await inTransit(10);
    await setNeed('shelter-alpha', 'BLANKET', 4);
    const key = randomUUID();
    const body = { volunteerId: 'Aarav', targetShelterId: 'shelter-beta' };
    const first = await postReroute(claim.claimId, body, key);
    const second = await postReroute(claim.claimId, body, key);
    expect(second.body).toMatchObject({ replayed: true, child: { claimId: first.body.child.claimId } });
    expect(shelterOf(await getStateBody(), 'shelter-beta').allocatedQty).toBe(6);
    expect((await postReroute(claim.claimId, { ...body, targetShelterId: 'shelter-gamma' }, key)).status).toBe(422);
    expect((await postReroute(claim.claimId, body)).status).toBe(400);
  });

  it('reroute to a backup that filled up returns 409 with the next suggestion', async () => {
    const claim = await inTransit(10);
    await setNeed('shelter-alpha', 'BLANKET', 4);
    await reserve(6, 'Meera', { hubId: 'hub-south', shelterId: 'shelter-beta' });

    const res = await postReroute(claim.claimId, { volunteerId: 'Aarav', targetShelterId: 'shelter-beta' }, randomUUID());
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ reason: 'TARGET_FULL', nextSuggestedShelterId: 'shelter-gamma' });
    expect((await getStateBody()).invariants.BLANKET.balanced).toBe(true);
  });

  it('with no open need anywhere the suggestion is null and RETURN_EXCESS sends stock home', async () => {
    const claim = await inTransit(10);
    await setNeed('shelter-beta', 'BLANKET', 0);
    await setNeed('shelter-gamma', 'BLANKET', 0);
    await setNeed('shelter-alpha', 'BLANKET', 4);
    const flagged = (await getStateBody()).claims.find((c: any) => c.claimId === claim.claimId);
    expect(flagged.suggestedShelterId).toBeNull();

    const back = await patchStatus(claim.claimId, { volunteerId: 'Aarav', nextStatus: 'RETURN_EXCESS' });
    expect(back.status).toBe(200);
    const state = await getStateBody();
    expect(hubOf(state)).toMatchObject({ availableQty: 6 });
    expect(state.invariants.BLANKET.balanced).toBe(true);
  });

  it('shelter lowers need on a RESERVED claim: claim shrinks and stock returns to the hub', async () => {
    const claim = await reserve(10);
    const res = await setNeed('shelter-alpha', 'BLANKET', 4);
    expect(res.status).toBe(200);
    expect(res.body.affected).toEqual([{ claimId: claim.claimId, action: 'SHRUNK', qty: 6 }]);
    const state = await getStateBody();
    expect(hubOf(state)).toMatchObject({ availableQty: 6, reservedQty: 4 });
    expect(state.claims.find((c: any) => c.claimId === claim.claimId)).toMatchObject({ status: 'RESERVED', quantity: 4 });
    expect(state.invariants.BLANKET.balanced).toBe(true);
  });

  it('dropping to zero releases a reserved claim and aggregates returns per hub', async () => {
    const a = await reserve(4);
    const b = await reserve(3, 'Meera', { hubId: 'hub-south', shelterId: 'shelter-alpha' });
    const res = await setNeed('shelter-alpha', 'BLANKET', 0);
    expect(res.status).toBe(200);
    expect(res.body.affected).toHaveLength(2);
    const state = await getStateBody();
    expect(state.claims.filter((c: any) => c.status === 'RELEASED').map((c: any) => c.claimId).sort()).toEqual([a.claimId, b.claimId].sort());
    expect(hubOf(state)).toMatchObject({ availableQty: 10, reservedQty: 0 });
    expect(hubOf(state, 'hub-south')).toMatchObject({ availableQty: 6, reservedQty: 0 });
    expect(state.invariants.BLANKET.balanced).toBe(true);
  });

  it('rejects lowering the need below what was already delivered with 400', async () => {
    const claim = await inTransit(4);
    await patchStatus(claim.claimId, { volunteerId: 'Aarav', nextStatus: 'DELIVERED' });
    const res = await setNeed('shelter-alpha', 'BLANKET', 3);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('NEED_BELOW_DELIVERED');
  });

  it('raising the need just bumps the version; a stale version is rejected', async () => {
    const state = await getStateBody();
    const v = shelterOf(state, 'shelter-alpha').version;
    const up = await patchNeed('shelter-alpha', { itemType: 'BLANKET', newRequestedQty: 12, expectedShelterVersion: v });
    expect(up.status).toBe(200);
    expect(up.body.shelter).toMatchObject({ requestedQty: 12, unmetQty: 12, version: v + 1 });
    const stale = await patchNeed('shelter-alpha', { itemType: 'BLANKET', newRequestedQty: 5, expectedShelterVersion: v });
    expect(stale.status).toBe(409);
    expect(stale.body.reason).toBe('STALE_SHELTER_VERSION');
  });

  it('a claim and a need drop on the same shelter cannot both commit from the same version', async () => {
    await reserve(4);
    const state = await getStateBody();
    const shelter = shelterOf(state, 'shelter-alpha');
    const claimBody = await baseClaim({ qty: 2, hubId: 'hub-south', volunteerId: 'Meera' });
    const [claimRes, needRes] = await Promise.all([
      postClaim(claimBody, randomUUID()),
      patchNeed('shelter-alpha', { itemType: 'BLANKET', newRequestedQty: 3, expectedShelterVersion: shelter.version }),
    ]);
    expect([claimRes.status, needRes.status].filter((s) => s === 200).length).toBeLessThanOrEqual(1);
    expect([claimRes.status, needRes.status].filter((s) => s >= 500)).toHaveLength(0);
    expect((await getStateBody()).invariants.BLANKET.balanced).toBe(true);
  });

  it('guards the transaction size: too many affected claims returns 413', async () => {
    process.env.MAX_AFFECTED_CLAIMS = '2';
    for (let i = 0; i < 3; i++) await reserve(1, `v${i}`, { hubId: 'hub-south' });
    const res = await setNeed('shelter-alpha', 'BLANKET', 0);
    expect(res.status).toBe(413);
    expect(res.body.error).toBe('TOO_MANY_CLAIMS_AFFECTED');
    expect((await getStateBody()).invariants.BLANKET.balanced).toBe(true);
  });

  it('another volunteer cannot reroute someone else’s claim', async () => {
    const claim = await inTransit(10);
    await setNeed('shelter-alpha', 'BLANKET', 4);
    const res = await postReroute(claim.claimId, { volunteerId: 'Meera', targetShelterId: 'shelter-beta' }, randomUUID());
    expect(res.status).toBe(403);
  });
});

type Op =
  | { k: 'claim'; hub: number; shelter: number; item: number; qty: number }
  | { k: 'advance'; pick: number; action: number }
  | { k: 'need'; shelter: number; item: number; qty: number }
  | { k: 'reroute'; pick: number; target: number; partial: boolean };

const op: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ k: fc.constant('claim' as const), hub: fc.nat(1), shelter: fc.nat(2), item: fc.nat(1), qty: fc.integer({ min: 1, max: 6 }) }),
  fc.record({ k: fc.constant('advance' as const), pick: fc.nat(20), action: fc.nat(4) }),
  fc.record({ k: fc.constant('need' as const), shelter: fc.nat(2), item: fc.nat(1), qty: fc.integer({ min: 0, max: 12 }) }),
  fc.record({ k: fc.constant('reroute' as const), pick: fc.nat(20), target: fc.nat(2), partial: fc.boolean() }),
);

const HUBS = ['hub-north', 'hub-south'];
const SHELTERS = ['shelter-alpha', 'shelter-beta', 'shelter-gamma'];
const ITEMS = ['BLANKET', 'JACKET'];

async function apply(o: Op, snap: any): Promise<number> {
  const active = snap.claims.filter((c: any) => ['RESERVED', 'IN_TRANSIT', 'REROUTE_REQUIRED'].includes(c.status));
  switch (o.k) {
    case 'claim': {
      const hubId = HUBS[o.hub]!;
      const shelterId = SHELTERS[o.shelter]!;
      const itemType = ITEMS[o.item]!;
      const hub = hubOf(snap, hubId, itemType);
      const shelter = shelterOf(snap, shelterId, itemType);
      return (
        await postClaim(
          { hubId, shelterId, itemType, volunteerId: ['Aarav', 'Meera'][o.hub]!, qty: o.qty, expectedHubVersion: hub.version, expectedShelterVersion: shelter.version },
          randomUUID(),
        )
      ).status;
    }
    case 'advance': {
      const c = active[o.pick % Math.max(active.length, 1)];
      if (!c) return 200;
      if (o.action === 3) await expireClaim(c.claimId);
      const next = ['IN_TRANSIT', 'DELIVERED', 'RELEASED', 'RELEASED', 'RETURN_EXCESS'][o.action]!;
      const volunteerId = o.action === 3 ? 'Meera' : c.volunteerId;
      return (await patchStatus(c.claimId, { volunteerId, nextStatus: next })).status;
    }
    case 'need': {
      const shelterId = SHELTERS[o.shelter]!;
      const itemType = ITEMS[o.item]!;
      const s = shelterOf(snap, shelterId, itemType);
      return (await patchNeed(shelterId, { itemType, newRequestedQty: o.qty, expectedShelterVersion: s.version })).status;
    }
    case 'reroute': {
      const flagged = active.filter((c: any) => c.status === 'REROUTE_REQUIRED');
      const c = flagged[o.pick % Math.max(flagged.length, 1)];
      if (!c) return 200;
      const targetShelterId = c.suggestedShelterId ?? SHELTERS[o.target]!;
      const rerouteQty = o.partial ? Math.max(1, Math.floor(c.excessQty / 2)) : c.excessQty;
      return (await postReroute(c.claimId, { volunteerId: c.volunteerId, targetShelterId, rerouteQty }, randomUUID())).status;
    }
  }
}

describe('property: conservation under random and parallel operations', () => {
  beforeEach(resetDb);

  it('500 operations including parallel batches never drift or go negative', async () => {
    const maxBatch = Number(process.env.PROP_MAX_BATCH ?? 4);
    let executed = 0;
    await fc.assert(
      fc.asyncProperty(fc.array(fc.array(op, { minLength: 1, maxLength: maxBatch }), { minLength: 10, maxLength: 20 }), async (batches) => {
        await resetDb();
        for (const batch of batches) {
          const snap = await getStateBody();
          const statuses = await Promise.all(batch.map((o) => apply(o, snap)));
          executed += batch.length;
          expect(statuses.filter((s) => s >= 500)).toEqual([]);
          const after = await getStateBody();
          for (const t of ['BLANKET', 'JACKET'] as const) {
            expect(after.invariants[t].violations).toEqual([]);
            expect(after.invariants[t].total).toBe(t === 'BLANKET' ? 16 : 12);
          }
        }
      }),
      { numRuns: 10, endOnFailure: true },
    );
    expect(executed).toBeGreaterThanOrEqual(100);
  }, 240_000);
});
