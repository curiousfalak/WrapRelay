import { QueryCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, INDEXES, TABLES } from './db';
import { unmetQty, type ItemType, type Shelter } from './schemas';

export interface Candidate {
  shelterId: string;
  shelterName: string;
  distanceKm: number;
  unmetQty: number;
  urgency: number;
  score: number;
}

export interface Suggestion {
  suggestedShelterId: string | null;
  suggestedDistanceKm: number | null;
  suggestedReason: string | null;
}

const EARTH_RADIUS_KM = 6371;
const rad = (deg: number): number => (deg * Math.PI) / 180;

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

// Single-city GSI_OpenNeeds query: fine for a few hundred shelters; geohash/S2 cells are the multi-city step (ADR 003).
export async function loadOpenNeeds(cityId: string, itemType: ItemType): Promise<Shelter[]> {
  const items: Shelter[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const res = await ddb.send(
      new QueryCommand({
        TableName: TABLES.shelters,
        IndexName: INDEXES.openNeeds,
        KeyConditionExpression: 'cityItemPk = :pk',
        ExpressionAttributeValues: { ':pk': `${cityId}#${itemType}` },
        ...(startKey ? { ExclusiveStartKey: startKey } : {}),
      }),
    );
    items.push(...((res.Items ?? []) as Shelter[]));
    startKey = res.LastEvaluatedKey;
  } while (startKey);
  return items;
}

export function rank(
  shelters: Shelter[],
  origin: { lat: number; lng: number },
  excessQty: number,
  exclude: string[],
): Candidate[] {
  return shelters
    .filter((s) => !exclude.includes(s.shelterId) && unmetQty(s) > 0)
    .map((s) => {
      const unmet = unmetQty(s);
      const distanceKm = haversineKm(origin, s);
      const score = (s.urgency * (unmet >= excessQty ? 1.5 : 1.0)) / Math.max(distanceKm, 0.25);
      return { shelterId: s.shelterId, shelterName: s.shelterName, distanceKm, unmetQty: unmet, urgency: s.urgency, score };
    })
    .sort((a, b) => b.score - a.score || a.shelterId.localeCompare(b.shelterId));
}

export function toSuggestion(best: Candidate | undefined, itemType: ItemType): Suggestion {
  if (!best) return { suggestedShelterId: null, suggestedDistanceKm: null, suggestedReason: null };
  return {
    suggestedShelterId: best.shelterId,
    suggestedDistanceKm: Math.round(best.distanceKm * 10) / 10,
    suggestedReason: `${best.shelterName} still needs ${best.unmetQty} ${itemType.toLowerCase()}s (urgency ${best.urgency}/5, ${best.distanceKm.toFixed(1)} km away)`,
  };
}
