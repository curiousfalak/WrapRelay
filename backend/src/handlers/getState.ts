import { scanAll, TABLES } from '../lib/db';
import { json, withErrors } from '../lib/http';
import { computeInvariants } from '../lib/invariants';
import { unmetQty, type Claim, type Hub, type Shelter } from '../lib/schemas';
import { SEED_TOTALS } from '../lib/seedData';

export const handler = withErrors(async () => {
  // Eventually consistent scans are intentional: this is the cheap read side of the CQRS-lite split.
  const [hubs, shelters, claims] = await Promise.all([
    scanAll<Hub>(TABLES.hubs),
    scanAll<Shelter>(TABLES.shelters),
    scanAll<Claim>(TABLES.claims),
  ]);

  hubs.sort((a, b) => a.hubId.localeCompare(b.hubId) || a.itemType.localeCompare(b.itemType));
  shelters.sort((a, b) => a.shelterId.localeCompare(b.shelterId) || a.itemType.localeCompare(b.itemType));
  claims.sort((a, b) => a.updatedAt - b.updatedAt);

  return json(200, {
    hubs,
    shelters: shelters.map((s) => ({ ...s, unmetQty: unmetQty(s) })),
    claims,
    invariants: computeInvariants(hubs, shelters, claims, SEED_TOTALS),
    serverTime: Math.floor(Date.now() / 1000),
  });
});
