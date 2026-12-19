import { beforeEach, describe, expect, it } from 'vitest';
import { handler as manageOps } from '../src/handlers/manageOps';
import { baseClaim, getStateBody, invoke, patchStatus, postClaim, postReroute, resetDb, setNeed } from './helpers';

const postIntake = (hubId: string, body: unknown) =>
  invoke(manageOps, {
    method: 'POST',
    routeKey: 'POST /hubs/{id}/intake',
    path: `/hubs/${hubId}/intake`,
    pathParameters: { id: hubId },
    body,
  });

const postHub = (body: unknown) =>
  invoke(manageOps, {
    method: 'POST',
    routeKey: 'POST /hubs',
    path: '/hubs',
    body,
  });

const postShelter = (body: unknown) =>
  invoke(manageOps, {
    method: 'POST',
    routeKey: 'POST /shelters',
    path: '/shelters',
    body,
  });

describe('Coordinator operations (atomic intake & dynamic hub/shelter registration)', () => {
  beforeEach(resetDb);

  it('adds donated stock atomically and keeps conservation invariant balanced', async () => {
    const res = await postIntake('hub-north', { itemType: 'BLANKET', qty: 5 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, hubId: 'hub-north', itemType: 'BLANKET', addedQty: 5 });

    const state = await getStateBody();
    const north = state.hubs.find((h: any) => h.hubId === 'hub-north' && h.itemType === 'BLANKET');
    expect(north.availableQty).toBe(15);
    expect(north.version).toBe(2);
    expect(state.invariants.BLANKET).toMatchObject({ total: 21, expectedTotal: 21, available: 21, balanced: true });
    expect(state.invariants.JACKET).toMatchObject({ total: 12, expectedTotal: 12, balanced: true });
  });

  it('returns 404 on unknown hub intake without mutating the ledger', async () => {
    const res = await postIntake('hub-missing', { itemType: 'JACKET', qty: 4 });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('HUB_NOT_FOUND');

    const state = await getStateBody();
    expect(state.invariants.JACKET).toMatchObject({ total: 12, expectedTotal: 12, balanced: true });
  });

  it('registers a new hub, updates ledger atomically, and allows claiming from it', async () => {
    const created = await postHub({
      hubName: 'East Hub',
      lat: 28.69,
      lng: 77.44,
      blankets: 7,
      jackets: 3,
    });
    expect(created.status).toBe(201);
    const hubId = created.body.hubId as string;
    expect(hubId).toMatch(/^hub-east-hub-/);

    const beforeClaim = await getStateBody();
    expect(beforeClaim.hubs).toHaveLength(6);
    expect(beforeClaim.invariants.BLANKET).toMatchObject({ total: 23, expectedTotal: 23, balanced: true });
    expect(beforeClaim.invariants.JACKET).toMatchObject({ total: 15, expectedTotal: 15, balanced: true });

    const claimRes = await postClaim(await baseClaim({ hubId, qty: 3 }), crypto.randomUUID());
    expect(claimRes.status).toBe(200);

    const afterClaim = await getStateBody();
    expect(afterClaim.invariants.BLANKET).toMatchObject({
      total: 23,
      expectedTotal: 23,
      available: 20,
      reserved: 3,
      balanced: true,
    });
  });

  it('registers a new shelter immediately visible in state with unmet need', async () => {
    const created = await postShelter({
      shelterName: 'Shelter Delta',
      lat: 28.67,
      lng: 77.45,
      urgency: 5,
      blankets: 9,
      jackets: 4,
    });
    expect(created.status).toBe(201);
    const shelterId = created.body.shelterId as string;

    const state = await getStateBody();
    expect(state.shelters).toHaveLength(8);
    const deltaB = state.shelters.find((s: any) => s.shelterId === shelterId && s.itemType === 'BLANKET');
    expect(deltaB).toMatchObject({ shelterName: 'Shelter Delta', requestedQty: 9, unmetQty: 9, urgency: 5 });
  });

  it('ranks a newly registered nearby critical shelter as the mid-route reroute target', async () => {
    // Register Shelter Delta right next to Shelter Alpha (28.6692, 77.4538) with max urgency 5
    const created = await postShelter({
      shelterName: 'Shelter Delta',
      lat: 28.6701,
      lng: 77.4541,
      urgency: 5,
      blankets: 6,
      jackets: 2,
    });
    expect(created.status).toBe(201);
    const deltaId = created.body.shelterId as string;

    // Reserve 4 blankets for Shelter Alpha and move IN_TRANSIT
    const claimRes = await postClaim(await baseClaim({ qty: 4, volunteerId: 'Aarav' }), crypto.randomUUID());
    expect(claimRes.status).toBe(200);
    const claimId = claimRes.body.claim.claimId as string;

    const pickup = await patchStatus(claimId, { volunteerId: 'Aarav', nextStatus: 'IN_TRANSIT' }, crypto.randomUUID());
    expect(pickup.status).toBe(200);

    // Drop Shelter Alpha need to 2 -> 2 excess blankets flagged REROUTE_REQUIRED, suggesting nearby Shelter Delta
    const drop = await setNeed('shelter-alpha', 'BLANKET', 2);
    expect(drop.status).toBe(200);

    const midState = await getStateBody();
    const flagged = midState.claims.find((c: any) => c.claimId === claimId);
    expect(flagged.status).toBe('REROUTE_REQUIRED');
    expect(flagged.excessQty).toBe(2);
    expect(flagged.suggestedShelterId).toBe(deltaId);

    // Execute reroute to Shelter Delta and verify conservation
    const reroute = await postReroute(
      claimId,
      { volunteerId: 'Aarav', targetShelterId: deltaId, rerouteQty: 2 },
      crypto.randomUUID(),
    );
    expect(reroute.status).toBe(200);

    const finalState = await getStateBody();
    expect(finalState.invariants.BLANKET.balanced).toBe(true);
  });

  it('rejects invalid coordinator payloads with 400 validation errors', async () => {
    expect((await postIntake('hub-north', { itemType: 'BLANKET', qty: 0 })).status).toBe(400);
    expect((await postHub({ hubName: 'A', lat: 28.6, lng: 77.4, blankets: 1, jackets: 1 })).status).toBe(400);
    expect((await postShelter({ shelterName: 'Delta', lat: 28.6, lng: 77.4, urgency: 9, blankets: 1, jackets: 1 })).status).toBe(400);
  });

  it('removes stock from a hub atomically and updates global totals without drift', async () => {
    const res = await postIntake('hub-north', { itemType: 'BLANKET', qty: 3, action: 'REMOVE' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, hubId: 'hub-north', itemType: 'BLANKET', action: 'REMOVE', removedQty: 3, delta: -3 });

    const state = await getStateBody();
    const north = state.hubs.find((h: any) => h.hubId === 'hub-north' && h.itemType === 'BLANKET');
    expect(north.availableQty).toBe(7);
    expect(state.invariants.BLANKET).toMatchObject({ total: 13, expectedTotal: 13, available: 13, balanced: true });
  });

  it('prevents negative inventory when removing more stock than available', async () => {
    const res = await postIntake('hub-south', { itemType: 'JACKET', qty: 99, action: 'REMOVE' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('INSUFFICIENT_STOCK');

    const state = await getStateBody();
    const south = state.hubs.find((h: any) => h.hubId === 'hub-south' && h.itemType === 'JACKET');
    expect(south.availableQty).toBe(4);
    expect(state.invariants.JACKET).toMatchObject({ total: 12, expectedTotal: 12, available: 12, balanced: true });
  });
});
