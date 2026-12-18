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

import { haversineKm, rank, toSuggestion } from '../src/lib/dispatch';
import { buildUpdate } from '../src/lib/expr';
import { planReduction } from '../src/lib/reconcile';

describe('dispatch', () => {
  const { shelters } = buildSeed(0);
  const blanket = shelters.filter((s) => s.itemType === 'BLANKET');
  const alpha = blanket.find((s) => s.shelterId === 'shelter-alpha')!;

  it('haversine is symmetric and zero for the same point', () => {
    const beta = blanket.find((s) => s.shelterId === 'shelter-beta')!;
    expect(haversineKm(alpha, alpha)).toBe(0);
    expect(haversineKm(alpha, beta)).toBeCloseTo(haversineKm(beta, alpha), 9);
    expect(haversineKm(alpha, beta)).toBeGreaterThan(3);
  });
  it('ranks Beta first for a 6-unit excess from Alpha and excludes the origin', () => {
    const ranked = rank(blanket, alpha, 6, ['shelter-alpha']);
    expect(ranked.map((c) => c.shelterId)).toEqual(['shelter-beta', 'shelter-gamma']);
  });
  it('skips shelters with no open need and returns a null suggestion when none remain', () => {
    const full = blanket.map((s) => ({ ...s, allocatedQty: s.requestedQty }));
    const ranked = rank(full, alpha, 6, ['shelter-alpha']);
    expect(ranked).toEqual([]);
    expect(toSuggestion(ranked[0], 'BLANKET').suggestedShelterId).toBeNull();
  });
});

describe('planReduction', () => {
  it('reclaims reserved stock before moving stock, newest first, and never over-takes', () => {
    const plan = planReduction(
      [
        claim({ claimId: 'old', status: 'RESERVED', quantity: 3, updatedAt: 1 }),
        claim({ claimId: 'new', status: 'RESERVED', quantity: 3, updatedAt: 2 }),
        claim({ claimId: 'moving', status: 'IN_TRANSIT', quantity: 5, updatedAt: 9 }),
      ],
      8,
    );
    expect(plan.map((t) => [t.claim.claimId, t.take])).toEqual([['new', 3], ['old', 3], ['moving', 2]]);
  });
  it('counts only the non-excess part of a REROUTE_REQUIRED claim', () => {
    const plan = planReduction([claim({ status: 'REROUTE_REQUIRED', quantity: 6, excessQty: 4 })], 5);
    expect(plan[0]?.take).toBe(2);
  });
});

describe('buildUpdate', () => {
  it('declares exactly the placeholders it uses and rejects missing values', () => {
    const item = buildUpdate({ table: 'T', key: { id: 1 }, update: 'SET a = :a, #version = #version + :one', condition: '#version = :v', values: { ':a': 1, ':one': 1, ':v': 2, ':unused': 9 } });
    expect(Object.keys(item.Update!.ExpressionAttributeValues!).sort()).toEqual([':a', ':one', ':v']);
    expect(item.Update!.ExpressionAttributeNames).toEqual({ '#version': 'version' });
    expect(() => buildUpdate({ table: 'T', key: {}, update: 'SET a = :a', condition: 'x = :b', values: { ':a': 1 } })).toThrow();
  });
});
