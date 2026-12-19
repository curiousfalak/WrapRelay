import { createHash } from 'node:crypto';
import { z } from 'zod';

export const ITEM_TYPES = ['BLANKET', 'JACKET'] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export const CLAIM_STATUSES = ['RESERVED', 'IN_TRANSIT', 'DELIVERED', 'RELEASED', 'REROUTE_REQUIRED'] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export const LEASE_SECONDS = 30 * 60;
export const LEDGER_HUB_ID = 'META#LEDGER';

export const ALLOWED_TRANSITIONS: Record<ClaimStatus, readonly ClaimStatus[]> = {
  RESERVED: ['IN_TRANSIT', 'RELEASED'],
  IN_TRANSIT: ['DELIVERED', 'REROUTE_REQUIRED'],
  // RELEASED covers returning the whole quantity to the hub; a partial return goes back to IN_TRANSIT.
  REROUTE_REQUIRED: ['IN_TRANSIT', 'RELEASED'],
  DELIVERED: [],
  RELEASED: [],
};

export interface Hub {
  hubId: string;
  itemType: ItemType;
  hubName: string;
  lat: number;
  lng: number;
  availableQty: number;
  reservedQty: number;
  version: number;
  updatedAt: number;
}

export interface LedgerItem {
  hubId: typeof LEDGER_HUB_ID;
  itemType: ItemType;
  expectedTotal: number;
  updatedAt: number;
}

export interface Shelter {
  shelterId: string;
  itemType: ItemType;
  shelterName: string;
  cityId: string;
  cityItemPk: string;
  lat: number;
  lng: number;
  requestedQty: number;
  allocatedQty: number;
  deliveredQty: number;
  urgency: number;
  version: number;
  updatedAt: number;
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
  parentClaimId?: string;
  itemTypeStatus: string;
  version: number;
  updatedAt: number;
  ttl?: number;
}

export const unmetQty = (s: Pick<Shelter, 'requestedQty' | 'allocatedQty' | 'deliveredQty'>): number =>
  s.requestedQty - s.allocatedQty - s.deliveredQty;

const itemType = z.enum(ITEM_TYPES);
const qty = z.number().int().positive().max(1000);
const nonNegQty = z.number().int().min(0).max(1000);
const version = z.number().int().min(0);

export const claimRequestSchema = z.strictObject({
  hubId: z.string().min(1),
  shelterId: z.string().min(1),
  itemType,
  volunteerId: z.string().min(1),
  qty,
  expectedHubVersion: version,
  expectedShelterVersion: version,
});

export const statusRequestSchema = z.strictObject({
  volunteerId: z.string().min(1),
  nextStatus: z.enum(['IN_TRANSIT', 'DELIVERED', 'RELEASED', 'RETURN_EXCESS']),
  expectedClaimVersion: version.optional(),
});

export const needRequestSchema = z.strictObject({
  itemType,
  newRequestedQty: z.number().int().min(0).max(100000),
  expectedShelterVersion: version,
});

export const rerouteRequestSchema = z.strictObject({
  volunteerId: z.string().min(1),
  targetShelterId: z.string().min(1),
  rerouteQty: qty.optional(),
});

export const intakeRequestSchema = z.strictObject({
  itemType,
  qty,
  action: z.enum(['ADD', 'REMOVE']).default('ADD'),
});

export const createHubRequestSchema = z.strictObject({
  hubName: z.string().trim().min(2).max(60),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  blankets: nonNegQty,
  jackets: nonNegQty,
});

export const createShelterRequestSchema = z.strictObject({
  shelterName: z.string().trim().min(2).max(60),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  urgency: z.number().int().min(1).max(5),
  blankets: nonNegQty,
  jackets: nonNegQty,
});

export type ClaimRequest = z.infer<typeof claimRequestSchema>;
export type StatusRequest = z.infer<typeof statusRequestSchema>;
export type NeedRequest = z.infer<typeof needRequestSchema>;
export type RerouteRequest = z.infer<typeof rerouteRequestSchema>;
export type IntakeRequest = z.infer<typeof intakeRequestSchema>;
export type CreateHubRequest = z.infer<typeof createHubRequestSchema>;
export type CreateShelterRequest = z.infer<typeof createShelterRequestSchema>;

export function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = canonicalize(v);
    }
    return out;
  }
  return value;
}

export const hashPayload = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(canonicalize(value))).digest('hex');

type Level = 'info' | 'warn' | 'error';

function write(level: Level, message: string, fields: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ level, message, ts: new Date().toISOString(), ...fields }));
}

export const logger = {
  info: (message: string, fields?: Record<string, unknown>) => write('info', message, fields),
  warn: (message: string, fields?: Record<string, unknown>) => write('warn', message, fields),
  error: (message: string, fields?: Record<string, unknown>) => write('error', message, fields),
};
