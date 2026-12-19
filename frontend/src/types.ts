export type ItemType = 'BLANKET' | 'JACKET';
export const ITEM_TYPES: ItemType[] = ['BLANKET', 'JACKET'];

export type ClaimStatus = 'RESERVED' | 'IN_TRANSIT' | 'DELIVERED' | 'RELEASED' | 'REROUTE_REQUIRED';

export interface Hub {
  hubId: string;
  itemType: ItemType;
  hubName: string;
  lat?: number;
  lng?: number;
  availableQty: number;
  reservedQty: number;
  version: number;
}

export interface Shelter {
  shelterId: string;
  itemType: ItemType;
  shelterName: string;
  lat?: number;
  lng?: number;
  requestedQty: number;
  allocatedQty: number;
  deliveredQty: number;
  unmetQty: number;
  urgency: number;
  version: number;
}

export interface Claim {
  claimId: string;
  hubId: string;
  shelterId: string;
  itemType: ItemType;
  volunteerId: string;
  quantity: number;
  status: ClaimStatus;
  claimExpiresAt: number;
  excessQty: number;
  suggestedShelterId: string | null;
  suggestedDistanceKm: number | null;
  suggestedReason: string | null;
  version: number;
  updatedAt: number;
}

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

export interface AppState {
  hubs: Hub[];
  shelters: Shelter[];
  claims: Claim[];
  invariants: Record<ItemType, Invariant>;
  serverTime: number;
}

export const ROLES = ['Aarav', 'Meera', 'Shelter Alpha'] as const;
export type Role = (typeof ROLES)[number];
export const isVolunteer = (role: Role): boolean => role !== 'Shelter Alpha';

export type PanelTab = 'dispatch' | 'shelters' | 'pickups';

export interface ActivityEntry {
  id: string;
  time: string;
  title: string;
  status?: number;
  ms?: number;
  replayed?: boolean;
  detail?: string;
  tone: 'ok' | 'warn' | 'info' | 'err';
}
