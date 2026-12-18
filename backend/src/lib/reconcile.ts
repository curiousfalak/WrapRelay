import type { Claim } from './schemas';

export interface Take {
  claim: Claim;
  take: number;
}

export const allocationOf = (c: Claim): number => (c.status === 'REROUTE_REQUIRED' ? c.quantity - c.excessQty : c.quantity);

const newestFirst = (a: Claim, b: Claim): number => b.updatedAt - a.updatedAt || a.claimId.localeCompare(b.claimId);

// Reserved stock is cheapest to take back (nobody is driving yet), so it is reclaimed before anything already moving.
export function planReduction(claims: Claim[], overflow: number): Take[] {
  const reserved = claims.filter((c) => c.status === 'RESERVED').sort(newestFirst);
  const moving = claims.filter((c) => c.status === 'IN_TRANSIT' || c.status === 'REROUTE_REQUIRED').sort(newestFirst);
  const takes: Take[] = [];
  let left = overflow;
  for (const claim of [...reserved, ...moving]) {
    if (left <= 0) break;
    const alloc = allocationOf(claim);
    if (alloc <= 0) continue;
    const take = Math.min(alloc, left);
    takes.push({ claim, take });
    left -= take;
  }
  return takes;
}
