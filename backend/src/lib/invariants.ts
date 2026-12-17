import { ITEM_TYPES, type Claim, type Hub, type ItemType, type Shelter } from './schemas';

export interface Invariant {
  total: number;
  expectedTotal: number;
  available: number;
  reserved: number;
  inTransit: number;
  delivered: number;
  balanced: boolean;
  violations: string[];
}

const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);

export function computeInvariants(
  hubs: Hub[],
  shelters: Shelter[],
  claims: Claim[],
  expectedTotals: Record<ItemType, number>,
): Record<ItemType, Invariant> {
  const result = {} as Record<ItemType, Invariant>;

  for (const type of ITEM_TYPES) {
    const h = hubs.filter((x) => x.itemType === type);
    const s = shelters.filter((x) => x.itemType === type);
    const c = claims.filter((x) => x.itemType === type);
    const violations: string[] = [];

    const available = sum(h.map((x) => x.availableQty));
    const reserved = sum(c.filter((x) => x.status === 'RESERVED').map((x) => x.quantity));
    const inTransit = sum(
      c.filter((x) => x.status === 'IN_TRANSIT' || x.status === 'REROUTE_REQUIRED').map((x) => x.quantity),
    );
    const delivered = sum(s.map((x) => x.deliveredQty));
    const total = available + reserved + inTransit + delivered;
    const expectedTotal = expectedTotals[type];

    if (total !== expectedTotal) violations.push(`total ${total} != expected ${expectedTotal}`);

    const hubReserved = sum(h.map((x) => x.reservedQty));
    if (hubReserved !== reserved) violations.push(`sum(Hubs.reservedQty) ${hubReserved} != sum(RESERVED claims) ${reserved}`);

    for (const x of h) {
      if (x.availableQty < 0 || x.reservedQty < 0) violations.push(`negative stock at ${x.hubId}`);
    }
    for (const x of s) {
      if (x.allocatedQty < 0 || x.deliveredQty < 0 || x.requestedQty < 0) {
        violations.push(`negative field at ${x.shelterId}`);
      }
      const expectedAllocated = sum(
        c
          .filter((cl) => cl.shelterId === x.shelterId)
          .map((cl) => {
            if (cl.status === 'RESERVED' || cl.status === 'IN_TRANSIT') return cl.quantity;
            if (cl.status === 'REROUTE_REQUIRED') return cl.quantity - cl.excessQty;
            return 0;
          }),
      );
      if (expectedAllocated !== x.allocatedQty) {
        violations.push(`allocatedQty ${x.allocatedQty} != claims ${expectedAllocated} at ${x.shelterId}`);
      }
    }
    for (const x of c) {
      if (x.quantity < 0 || x.excessQty < 0) violations.push(`negative quantity on claim ${x.claimId}`);
    }

    result[type] = {
      total,
      expectedTotal,
      available,
      reserved,
      inTransit,
      delivered,
      balanced: violations.length === 0,
      violations,
    };
  }

  return result;
}
