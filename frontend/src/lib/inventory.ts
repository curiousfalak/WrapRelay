import type { Hub, ItemType } from '../types';

export interface HubInventoryTotals {
  BLANKET: number;
  JACKET: number;
}

/**
 * Dynamically calculates global available hub inventory by summing across all hubs.
 * Serves as the single source of truth for navbar and dashboard inventory displays.
 */
export function computeHubInventoryTotals(hubs: Hub[]): HubInventoryTotals {
  let blankets = 0;
  let jackets = 0;
  for (const h of hubs) {
    const qty = Math.max(0, h.availableQty);
    if (h.itemType === 'BLANKET') blankets += qty;
    else if (h.itemType === 'JACKET') jackets += qty;
  }
  return { BLANKET: blankets, JACKET: jackets };
}

export function getHubStock(hubs: Hub[], hubId: string): { blankets: number; jackets: number } {
  const b = hubs.find((h) => h.hubId === hubId && h.itemType === 'BLANKET');
  const j = hubs.find((h) => h.hubId === hubId && h.itemType === 'JACKET');
  return {
    blankets: Math.max(0, b?.availableQty ?? 0),
    jackets: Math.max(0, j?.availableQty ?? 0),
  };
}

export function getHubAvailableQty(hubs: Hub[], hubId: string, itemType: ItemType): number {
  const row = hubs.find((h) => h.hubId === hubId && h.itemType === itemType);
  return Math.max(0, row?.availableQty ?? 0);
}
