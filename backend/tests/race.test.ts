import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { baseClaim, getStateBody, postClaim, resetDb } from './helpers';

const REASONS = ['INSUFFICIENT_STOCK', 'STALE_HUB_VERSION', 'STALE_SHELTER_VERSION', 'TRANSACTION_CONFLICT', 'CONCURRENT_UPDATE'];

describe('race: concurrent claims on the last bundle', () => {
  beforeEach(resetDb);

  it('200 parallel claims of 10 blankets produce exactly one winner and no oversell', async () => {
    const shared = await baseClaim({ qty: 10 });

    const results = await Promise.all(
      Array.from({ length: 200 }, (_, i) => postClaim({ ...shared, volunteerId: `volunteer-${i}` }, randomUUID())),
    );

    const ok = results.filter((r) => r.status === 200);
    const conflicts = results.filter((r) => r.status === 409);
    expect(results.filter((r) => r.status >= 500)).toHaveLength(0);
    expect(ok).toHaveLength(1);
    expect(conflicts).toHaveLength(199);
    for (const c of conflicts) {
      expect(REASONS).toContain(c.body.reason);
      expect(c.body.hub.availableQty).toBeGreaterThanOrEqual(0);
    }

    const state = await getStateBody();
    const hub = state.hubs.find((h: any) => h.hubId === 'hub-north' && h.itemType === 'BLANKET');
    expect(hub).toMatchObject({ availableQty: 0, reservedQty: 10 });
    expect(state.claims).toHaveLength(1);
    expect(state.invariants.BLANKET).toMatchObject({ total: 16, balanced: true });
  });
});
