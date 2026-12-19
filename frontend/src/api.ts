const CONFIGURED_URL = import.meta.env.VITE_API_URL as string | undefined;
const BASE = (CONFIGURED_URL || 'http://localhost:3001').replace(/\/+$/, '');

// Vite inlines VITE_API_URL at build time. A production build without it would silently call localhost,
// so the UI surfaces that instead of a generic "cannot reach the API".
export const API_MISCONFIGURED = import.meta.env.PROD && !CONFIGURED_URL;

export const API_HOST = (() => {
  try {
    return new URL(BASE).host;
  } catch {
    return BASE;
  }
})();

export interface ApiResult {
  status: number;
  body: any;
  ms: number;
}

async function call(method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<ApiResult> {
  const started = performance.now();
  try {
    const res = await fetch(`${BASE}${path}`, {
      method,
      cache: 'no-store',
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : undefined, ms: Math.round(performance.now() - started) };
  } catch {
    return { status: 0, body: { error: 'NETWORK_ERROR' }, ms: Math.round(performance.now() - started) };
  }
}

export interface ClaimBody {
  hubId: string;
  shelterId: string;
  itemType: string;
  volunteerId: string;
  qty: number;
  expectedHubVersion: number;
  expectedShelterVersion: number;
}

export const api = {
  getState: () => call('GET', '/state'),
  claim: (body: ClaimBody, key: string = crypto.randomUUID()) => call('POST', '/claim', body, key),
  status: (claimId: string, body: { volunteerId: string; nextStatus: string; expectedClaimVersion?: number }) =>
    call('PATCH', `/claim/${claimId}/status`, body),
  need: (shelterId: string, body: { itemType: string; newRequestedQty: number; expectedShelterVersion: number }) =>
    call('PATCH', `/shelter/${shelterId}/need`, body),
  reroute: (claimId: string, body: { volunteerId: string; targetShelterId: string; rerouteQty?: number }) =>
    call('POST', `/claim/${claimId}/reroute`, body, crypto.randomUUID()),
  reset: () => call('POST', '/reset'),
  expire: (claimId: string) => call('POST', `/demo/expire-claim/${claimId}`),
};

export function describe(res: ApiResult): string {
  const b = res.body ?? {};
  const parts = [b.error ?? `HTTP ${res.status}`, b.reason, b.message].filter(Boolean);
  return parts.join(' · ');
}
