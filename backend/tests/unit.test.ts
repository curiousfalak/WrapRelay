import { describe, expect, it } from 'vitest';
import { makeEvent } from '../src/lib/event';
import { header } from '../src/lib/http';
import { computeInvariants } from '../src/lib/invariants';
import { canonicalize, claimRequestSchema, hashPayload, type Claim } from '../src/lib/schemas';
import { buildSeed, SEED_TOTALS } from '../src/lib/seedData';

const claim = (over: Partial<Claim>): Claim => ({
  claimId: 'c1',
  hubId: 'hub-north',
  shelterId: 'shelter-alpha',
  itemType: 'BLANKET',
  volunteerId: 'Aarav',
  quantity: 10,
  status: 'RESERVED',
  claimExpiresAt: 0,
  excessQty: 0,
  suggestedShelterId: null,
  suggestedDistanceKm: null,
  suggestedReason: null,
  itemTypeStatus: 'BLANKET#RESERVED#c1',
  version: 1,
  updatedAt: 0,
  ...over,
});

describe('canonical hashing', () => {
  it('ignores key order and undefined values', () => {
    expect(hashPayload({ a: 1, b: { c: 2, d: 3 } })).toBe(hashPayload({ b: { d: 3, c: 2 }, a: 1, e: undefined }));
  });
  it('detects tampering', () => {
    expect(hashPayload({ qty: 10 })).not.toBe(hashPayload({ qty: 9 }));
  });
  it('sorts nested keys inside arrays', () => {
    expect(JSON.stringify(canonicalize([{ b: 1, a: 2 }]))).toBe('[{"a":2,"b":1}]');
  });
});

describe('request schemas', () => {
  const valid = {
    hubId: 'hub-north',
    shelterId: 'shelter-alpha',
    itemType: 'BLANKET',
    volunteerId: 'Aarav',
    qty: 10,
    expectedHubVersion: 1,
    expectedShelterVersion: 1,
  };
  it('accepts a valid claim', () => expect(claimRequestSchema.safeParse(valid).success).toBe(true));
  it('rejects unknown fields, zero qty and bad item types', () => {
    expect(claimRequestSchema.safeParse({ ...valid, extra: 1 }).success).toBe(false);
    expect(claimRequestSchema.safeParse({ ...valid, qty: 0 }).success).toBe(false);
    expect(claimRequestSchema.safeParse({ ...valid, itemType: 'SOCK' }).success).toBe(false);
  });
});

describe('http helpers', () => {
  it('reads headers case-insensitively', () => {
    const event = makeEvent({ method: 'POST', routeKey: 'POST /claim', path: '/claim', headers: { 'Idempotency-Key': 'k1' } });
    expect(header(event, 'idempotency-key')).toBe('k1');
    expect(header(event, 'IDEMPOTENCY-KEY')).toBe('k1');
    expect(header(event, 'missing')).toBeUndefined();
  });
});

describe('seed and invariants', () => {
  const { hubs, shelters } = buildSeed(0);
  it('seed totals are 16 blankets and 12 jackets and balanced', () => {
    const inv = computeInvariants(hubs, shelters, [], SEED_TOTALS);
    expect(inv.BLANKET.total).toBe(16);
    expect(inv.JACKET.total).toBe(12);
    expect(inv.BLANKET.balanced && inv.JACKET.balanced).toBe(true);
  });
  it('demand exceeds supply', () => {
    const demand = (t: string) => shelters.filter((s) => s.itemType === t).reduce((a, s) => a + s.requestedQty, 0);
    expect(demand('BLANKET')).toBe(24);
    expect(demand('JACKET')).toBe(15);
  });
  it('a consistent reservation stays balanced', () => {
    const h = structuredClone(hubs);
    const s = structuredClone(shelters);
    h.find((x) => x.hubId === 'hub-north' && x.itemType === 'BLANKET')!.availableQty = 0;
    h.find((x) => x.hubId === 'hub-north' && x.itemType === 'BLANKET')!.reservedQty = 10;
    s.find((x) => x.shelterId === 'shelter-alpha' && x.itemType === 'BLANKET')!.allocatedQty = 10;
    expect(computeInvariants(h, s, [claim({})], SEED_TOTALS).BLANKET.balanced).toBe(true);
  });
  it('flags a leaked unit and a mismatched hub reservation', () => {
    const h = structuredClone(hubs);
    h.find((x) => x.hubId === 'hub-north' && x.itemType === 'BLANKET')!.availableQty = -1;
    const inv = computeInvariants(h, shelters, [], SEED_TOTALS).BLANKET;
    expect(inv.balanced).toBe(false);
    expect(inv.violations.join()).toContain('negative stock');
  });
  it('a REROUTE_REQUIRED claim keeps only its non-excess quantity allocated', () => {
    const h = structuredClone(hubs);
    const s = structuredClone(shelters);
    h.find((x) => x.hubId === 'hub-north' && x.itemType === 'BLANKET')!.availableQty = 0;
    s.find((x) => x.shelterId === 'shelter-alpha' && x.itemType === 'BLANKET')!.allocatedQty = 4;
    const c = claim({ status: 'REROUTE_REQUIRED', excessQty: 6 });
    expect(computeInvariants(h, s, [c], SEED_TOTALS).BLANKET.balanced).toBe(true);
  });
});
