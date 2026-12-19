import type { ApiResult } from './api';
import type { ItemType } from './types';

const BASE = ((import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3001').replace(/\/+$/, '');

async function postJson(path: string, body: unknown): Promise<ApiResult> {
  const started = performance.now();
  try {
    const res = await fetch(`${BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = { message: text };
    }
    return { status: res.status, body: parsed, ms: Math.round(performance.now() - started) };
  } catch (err) {
    return {
      status: 0,
      body: { message: err instanceof Error ? err.message : 'Network error' },
      ms: Math.round(performance.now() - started),
    };
  }
}

export interface IntakeBody {
  itemType: ItemType;
  qty: number;
  action?: 'ADD' | 'REMOVE';
}

export interface CreateHubBody {
  hubName: string;
  lat: number;
  lng: number;
  blankets: number;
  jackets: number;
}

export interface CreateShelterBody {
  shelterName: string;
  lat: number;
  lng: number;
  urgency: number;
  blankets: number;
  jackets: number;
}

export const coordinatorApi = {
  intake: (hubId: string, body: IntakeBody) => postJson(`/hubs/${encodeURIComponent(hubId)}/intake`, body),
  createHub: (body: CreateHubBody) => postJson('/hubs', body),
  createShelter: (body: CreateShelterBody) => postJson('/shelters', body),
};
