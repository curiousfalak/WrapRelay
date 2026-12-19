import { scanAll, TABLES } from '../lib/db';
import { json, withErrors } from '../lib/http';
import { computeInvariants } from '../lib/invariants';
import { LEDGER_HUB_ID, unmetQty, type Claim, type Hub, type ItemType, type LedgerItem, type Shelter } from '../lib/schemas';
import { SEED_TOTALS } from '../lib/seedData';

function isLedger(item: Hub | LedgerItem): item is LedgerItem {
  return item.hubId === LEDGER_HUB_ID;
}

export const handler = withErrors(async () => {
  // Eventually consistent scans are intentional: this is the cheap read side of the CQRS-lite split.
  const [hubRows, shelters, claims] = await Promise.all([
    scanAll<Hub | LedgerItem>(TABLES.hubs),
    scanAll<Shelter>(TABLES.shelters),
    scanAll<Claim>(TABLES.claims),
  ]);

  const expectedTotals: Record<ItemType, number> = { ...SEED_TOTALS };
  const hubs: Hub[] = [];

  for (const row of hubRows) {
    if (isLedger(row)) {
      if (typeof row.expectedTotal === 'number') expectedTotals[row.itemType] = row.expectedTotal;
    } else {
      hubs.push(row);
    }
  }

  hubs.sort((a, b) => a.hubId.localeCompare(b.hubId) || a.itemType.localeCompare(b.itemType));
  shelters.sort((a, b) => a.shelterId.localeCompare(b.shelterId) || a.itemType.localeCompare(b.itemType));
  claims.sort((a, b) => a.updatedAt - b.updatedAt);

  return json(200, {
    hubs,
    shelters: shelters.map((s) => ({ ...s, unmetQty: unmetQty(s) })),
    claims,
    invariants: computeInvariants(hubs, shelters, claims, expectedTotals),
    serverTime: Math.floor(Date.now() / 1000),
  });
});
