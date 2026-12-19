import { BatchWriteCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, scanAll, TABLES } from './db';
import { ITEM_TYPES, LEDGER_HUB_ID, type Hub, type ItemType, type LedgerItem, type Shelter } from './schemas';

export const CITY_ID = 'gzb';

const HUBS = [
  { hubId: 'hub-north', hubName: 'North Hub', lat: 28.7041, lng: 77.4145, stock: { BLANKET: 10, JACKET: 8 } },
  { hubId: 'hub-south', hubName: 'South Hub', lat: 28.6405, lng: 77.3649, stock: { BLANKET: 6, JACKET: 4 } },
] as const;

const SHELTERS = [
  { shelterId: 'shelter-alpha', shelterName: 'Shelter Alpha', lat: 28.6692, lng: 77.4538, urgency: 5, need: { BLANKET: 10, JACKET: 6 } },
  { shelterId: 'shelter-beta', shelterName: 'Shelter Beta', lat: 28.6865, lng: 77.3921, urgency: 4, need: { BLANKET: 8, JACKET: 5 } },
  { shelterId: 'shelter-gamma', shelterName: 'Shelter Gamma', lat: 28.7196, lng: 77.391, urgency: 3, need: { BLANKET: 6, JACKET: 4 } },
] as const;

export const SEED_TOTALS: Record<ItemType, number> = { BLANKET: 16, JACKET: 12 };

export function buildLedger(now = Date.now()): LedgerItem[] {
  return ITEM_TYPES.map((type) => ({
    hubId: LEDGER_HUB_ID,
    itemType: type,
    expectedTotal: SEED_TOTALS[type],
    updatedAt: now,
  }));
}

export function buildSeed(now = Date.now()): { hubs: Hub[]; shelters: Shelter[] } {
  const hubs: Hub[] = [];
  const shelters: Shelter[] = [];

  for (const type of ITEM_TYPES) {
    for (const h of HUBS) {
      hubs.push({
        hubId: h.hubId,
        itemType: type,
        hubName: h.hubName,
        lat: h.lat,
        lng: h.lng,
        availableQty: h.stock[type],
        reservedQty: 0,
        version: 1,
        updatedAt: now,
      });
    }
    for (const s of SHELTERS) {
      shelters.push({
        shelterId: s.shelterId,
        itemType: type,
        shelterName: s.shelterName,
        cityId: CITY_ID,
        cityItemPk: `${CITY_ID}#${type}`,
        lat: s.lat,
        lng: s.lng,
        requestedQty: s.need[type],
        allocatedQty: 0,
        deliveredQty: 0,
        urgency: s.urgency,
        version: 1,
        updatedAt: now,
      });
    }
  }
  return { hubs, shelters };
}

const TABLE_KEYS: Array<{ table: string; keys: string[] }> = [
  { table: TABLES.hubs, keys: ['hubId', 'itemType'] },
  { table: TABLES.shelters, keys: ['shelterId', 'itemType'] },
  { table: TABLES.claims, keys: ['claimId'] },
  { table: TABLES.requests, keys: ['requestKey'] },
];

type Write = { PutRequest: { Item: Record<string, unknown> } } | { DeleteRequest: { Key: Record<string, unknown> } };

async function batchWrite(table: string, writes: Write[]): Promise<void> {
  for (let i = 0; i < writes.length; i += 25) {
    let pending: Write[] = writes.slice(i, i + 25);
    for (let attempt = 0; pending.length > 0 && attempt < 8; attempt++) {
      const res = await ddb.send(new BatchWriteCommand({ RequestItems: { [table]: pending } }));
      pending = (res.UnprocessedItems?.[table] ?? []) as Write[];
      if (pending.length > 0) await new Promise((r) => setTimeout(r, 50 * 2 ** attempt));
    }
    if (pending.length > 0) throw new Error(`batch write to ${table} left unprocessed items`);
  }
}

async function wipeTable(table: string, keys: string[]): Promise<void> {
  const items = await scanAll<Record<string, unknown>>(table);
  const writes: Write[] = items.map((item) => ({
    DeleteRequest: { Key: Object.fromEntries(keys.map((k) => [k, item[k]])) },
  }));
  await batchWrite(table, writes);
}

export async function resetAndSeed(now = Date.now()): Promise<void> {
  for (const { table, keys } of TABLE_KEYS) await wipeTable(table, keys);
  const { hubs, shelters } = buildSeed(now);
  const ledger = buildLedger(now);
  const put = (item: object): Write => ({ PutRequest: { Item: item as Record<string, unknown> } });
  await batchWrite(TABLES.hubs, [...hubs, ...ledger].map(put));
  await batchWrite(TABLES.shelters, shelters.map(put));
}
