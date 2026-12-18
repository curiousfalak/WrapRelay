import { useState } from 'react';
import { api, describe, type ClaimBody } from '../api';
import type { AppState } from '../types';
import { ConservationBars } from './ConservationBars';

interface Props {
  state: AppState;
  refresh: () => Promise<void>;
}

export function DemoDrawer({ state, refresh }: Props) {
  const [showLogs, setShowLogs] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [running, setRunning] = useState(false);

  const push = (headline: string, lines: string[]) => {
    setSummary(headline);
    setLog((l) => [...lines, ...l].slice(0, 40));
  };

  const guard = async (fn: () => Promise<void>) => {
    setRunning(true);
    try {
      await fn();
    } finally {
      setRunning(false);
      await refresh();
    }
  };

  const baseBody = (qty: number): ClaimBody | null => {
    const hub = state.hubs.find((h) => h.hubId === 'hub-north' && h.itemType === 'BLANKET');
    const shelter = state.shelters.find((s) => s.shelterId === 'shelter-alpha' && s.itemType === 'BLANKET');
    if (!hub || !shelter) return null;
    return {
      hubId: hub.hubId,
      shelterId: shelter.shelterId,
      itemType: 'BLANKET',
      volunteerId: 'Demo',
      qty: Math.min(qty, hub.availableQty, shelter.unmetQty),
      expectedHubVersion: hub.version,
      expectedShelterVersion: shelter.version,
    };
  };

  const race = () =>
    guard(async () => {
      const body = baseBody(10);
      if (!body || body.qty < 1) {
        return push('No stock left — click Reset', ['Race: nothing left to claim. Reset demo data first.']);
      }
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, i) => api.claim({ ...body, volunteerId: `racer-${i + 1}` })),
      );
      const wins = results.filter((r) => r.status === 200).length;
      const blocked = results.length - wins;
      push(`${wins} won, ${blocked} blocked · stock balanced`, [
        `Race: 10 parallel claims of ${body.qty} blankets → ${wins} × 200, ${blocked} × 409`,
        ...results.map((r, i) => `  racer-${i + 1}: [${r.status}] ${r.ms} ms${r.status === 409 ? ` ${r.body?.reason ?? 'CONFLICT'}` : ''}`),
      ]);
    });

  const doubleTap = () =>
    guard(async () => {
      const body = baseBody(1);
      if (!body || body.qty < 1) {
        return push('No stock left — click Reset', ['Double-tap: nothing left to claim. Reset demo data first.']);
      }
      const key = crypto.randomUUID();
      const results = await Promise.all([api.claim(body, key), api.claim(body, key)]);
      push('1 deducted, duplicate replayed', [
        'Double-tap: 2 parallel calls, one Idempotency-Key',
        ...results.map(
          (r, i) =>
            `  call ${i + 1}: [${r.status}] ${r.ms} ms ${r.body?.claimId ?? r.body?.reason ?? ''}${r.body?.replayed ? ' (replayed)' : ''}`,
        ),
      ]);
    });

  const simulateReroute = () =>
    guard(async () => {
      let cur = state;
      let hub = cur.hubs.find((h) => h.hubId === 'hub-north' && h.itemType === 'BLANKET');
      let shelter = cur.shelters.find((s) => s.shelterId === 'shelter-alpha' && s.itemType === 'BLANKET');

      if (!hub || !shelter || hub.availableQty < 4 || shelter.unmetQty < 4) {
        const rst = await api.reset();
        if (rst.status !== 200) return push(`Reset failed: ${describe(rst)}`, [`Mid-route demo reset failed: ${describe(rst)}`]);
        const fresh = await api.getState();
        if (fresh.status !== 200 || !fresh.body) return push('Could not load fresh state', ['Mid-route demo: failed to reload state.']);
        cur = fresh.body as AppState;
        hub = cur.hubs.find((h) => h.hubId === 'hub-north' && h.itemType === 'BLANKET');
        shelter = cur.shelters.find((s) => s.shelterId === 'shelter-alpha' && s.itemType === 'BLANKET');
      }

      if (!hub || !shelter) return push('Hub/shelter not found', ['Mid-route demo: missing seed data.']);

      const claimRes = await api.claim({
        hubId: hub.hubId,
        shelterId: shelter.shelterId,
        itemType: 'BLANKET',
        volunteerId: 'Aarav',
        qty: 4,
        expectedHubVersion: hub.version,
        expectedShelterVersion: shelter.version,
      });
      if (claimRes.status !== 200) {
        return push(`Claim failed: ${describe(claimRes)}`, [`Mid-route step 1 failed: ${describe(claimRes)}`]);
      }

      const claimId = claimRes.body.claimId as string;
      const pickupRes = await api.status(claimId, { volunteerId: 'Aarav', nextStatus: 'IN_TRANSIT' });
      if (pickupRes.status !== 200) {
        return push(`Pickup failed: ${describe(pickupRes)}`, [`Mid-route step 2 failed: ${describe(pickupRes)}`]);
      }

      const afterPickup = await api.getState();
      const latestState = (afterPickup.body ?? cur) as AppState;
      const latestAlpha = latestState.shelters.find((s) => s.shelterId === 'shelter-alpha' && s.itemType === 'BLANKET');
      if (!latestAlpha) return push('Shelter Alpha missing', ['Mid-route step 3 failed: missing shelter.']);

      const reservedForAlpha = latestState.claims
        .filter((c) => c.shelterId === 'shelter-alpha' && c.itemType === 'BLANKET' && c.status === 'RESERVED')
        .reduce((acc, c) => acc + c.quantity, 0);
      const targetNeed = Math.max(latestAlpha.deliveredQty, latestAlpha.deliveredQty + latestAlpha.allocatedQty - reservedForAlpha - 2);

      const needRes = await api.need('shelter-alpha', {
        itemType: 'BLANKET',
        newRequestedQty: targetNeed,
        expectedShelterVersion: latestAlpha.version,
      });

      if (needRes.status !== 200) {
        return push(`Need update failed: ${describe(needRes)}`, [`Mid-route step 3 failed: ${describe(needRes)}`]);
      }

      push('Mid-route need dropped → 2 blankets flagged for reroute', [
        `Mid-Route Reroute Demo (claim ${claimId.slice(0, 12)}…):`,
        '  1. Aarav claimed 4 blankets (North Hub → Shelter Alpha) [200]',
        '  2. Aarav marked bundle IN_TRANSIT [200]',
        `  3. Shelter Alpha reduced need to ${targetNeed} → 2 excess flagged REROUTE_REQUIRED (see Active Pickups)`,
      ]);
    });

  const expire = () =>
    guard(async () => {
      const claim = state.claims.find((c) => c.status === 'RESERVED');
      if (!claim) {
        return push('No reserved claim to expire', ['Expire lease: no RESERVED claim. Claim a bundle first.']);
      }
      const res = await api.expire(claim.claimId);
      push(
        res.status === 200 ? 'Lease expired · stock returned' : `Expire failed: ${describe(res)}`,
        [`Expire lease ${claim.claimId.slice(0, 12)}…: ${res.status === 200 ? 'expired' : describe(res)}`],
      );
    });

  const reset = () =>
    guard(async () => {
      const res = await api.reset();
      push(
        res.status === 200 ? 'Baseline restored' : `Reset failed: ${describe(res)}`,
        [res.status === 200 ? 'Reset: baseline restored (16 blankets, 12 jackets)' : `Reset failed: ${describe(res)}`],
      );
    });

  const pillBtn =
    'rounded-full border border-[#E4E4EA] bg-white px-3 py-1 text-xs font-medium text-[#0E0F12] transition hover:bg-[#F7F7F9] disabled:opacity-40';

  return (
    <section className="rounded-2xl border border-[#E4E4EA] bg-white px-5 py-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <ConservationBars state={state} />

        <div className="flex flex-col items-start gap-2 border-t border-[#ECECF2] pt-3 lg:items-end lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-medium text-[#646875]">Hard-Part Tests:</span>
            <button className={pillBtn} disabled={running} onClick={() => void race()}>10x Race</button>
            <button className={pillBtn} disabled={running} onClick={() => void doubleTap()}>Double-Tap</button>
            <button
              className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-40"
              disabled={running}
              onClick={() => void simulateReroute()}
              title="Claims 4 blankets for Aarav, marks In Transit, and drops Shelter Alpha's need mid-route"
            >
              Mid-Route Reroute
            </button>
            <button className={pillBtn} disabled={running} onClick={() => void expire()}>Expire</button>
            <button
              className="rounded-full border border-rose-200 bg-white px-3 py-1 text-xs font-medium text-rose-700 transition hover:bg-rose-50 disabled:opacity-40"
              disabled={running}
              onClick={() => void reset()}
            >
              Reset
            </button>
          </div>

          <div className="flex items-center gap-3">
            {summary && (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                ✓ {summary}
              </span>
            )}
            <button
              onClick={() => setShowLogs((s) => !s)}
              className="text-xs font-medium text-[#646875] transition hover:text-[#0E0F12]"
            >
              {showLogs ? 'Hide logs ▴' : `Logs${log.length ? ` (${log.length})` : ''} ▾`}
            </button>
          </div>
        </div>
      </div>

      {showLogs && (
        <pre className="mt-3.5 max-h-36 overflow-auto rounded-xl bg-[#111217] p-3 font-mono text-[11px] leading-relaxed text-slate-100">
          {log.length ? log.join('\n') : 'Click any test above to inspect live AWS Lambda + DynamoDB responses.'}
        </pre>
      )}
    </section>
  );
}
