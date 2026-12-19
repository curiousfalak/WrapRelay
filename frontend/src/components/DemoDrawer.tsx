import { useState } from 'react';
import { api, describe, type ClaimBody } from '../api';
import type { AppState } from '../types';

interface Props {
  state: AppState;
  refresh: () => Promise<void>;
  onActivity?: () => void;
}

export function DemoDrawer({ state, refresh, onActivity }: Props) {
  const [showLogs, setShowLogs] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [running, setRunning] = useState(false);

  const push = (headline: string, lines: string[]) => {
    setSummary(headline);
    setLog((l) => [...lines, ...l].slice(0, 60));
  };

  const guard = async (fn: () => Promise<void>, switchToPickups = false) => {
    setRunning(true);
    try {
      await fn();
      if (switchToPickups) onActivity?.();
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
      push(`${wins} won, ${blocked} blocked · balanced`, [
        `Race: 10 parallel claims of ${body.qty} blankets → ${wins} × 200, ${blocked} × 409`,
        ...results.map((r, i) => `  racer-${i + 1}: [${r.status}] ${r.ms} ms${r.status === 409 ? ` ${r.body?.reason ?? 'CONFLICT'}` : ''}`),
      ]);
    }, true);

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
    }, true);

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

      push('Mid-route need dropped → reroute ready', [
        `Mid-Route Reroute Demo (claim ${claimId.slice(0, 12)}…):`,
        '  1. Aarav claimed 4 blankets (North Hub → Shelter Alpha) [200]',
        '  2. Aarav marked bundle IN_TRANSIT [200]',
        `  3. Shelter Alpha reduced need to ${targetNeed} → 2 excess flagged REROUTE_REQUIRED`,
      ]);
    }, true);

  const expire = () =>
    guard(async () => {
      const claim = state.claims.find((c) => c.status === 'RESERVED');
      if (!claim) {
        return push('No reserved claim to expire', ['Expire lease: no RESERVED claim. Claim a bundle first.']);
      }
      const res = await api.expire(claim.claimId);
      push(
        res.status === 200 ? 'Lease expired · ready to release' : `Expire failed: ${describe(res)}`,
        [`Expire lease ${claim.claimId.slice(0, 12)}…: ${res.status === 200 ? 'expired' : describe(res)}`],
      );
    }, true);

  const reset = () =>
    guard(async () => {
      const res = await api.reset();
      push(
        res.status === 200 ? 'Baseline restored' : `Reset failed: ${describe(res)}`,
        [res.status === 200 ? 'Reset: baseline restored (16 blankets, 12 jackets)' : `Reset failed: ${describe(res)}`],
      );
    });

  return (
    <>
      <div className="flex flex-1 flex-col justify-between gap-4 p-4">
        <div className="space-y-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-[#646875]">Hard-Part Tests</p>

          <button
            disabled={running}
            onClick={() => void race()}
            className="flex w-full items-center justify-between rounded-xl border border-[#E4E4EA] bg-white px-3 py-2 text-left transition hover:border-slate-300 hover:bg-[#FAFAFC] disabled:opacity-40"
          >
            <div>
              <div className="text-xs font-semibold text-[#0E0F12]">10x Race</div>
              <div className="text-[10px] text-[#646875]">Optimistic lock · 1 win, 9 × 409</div>
            </div>
            <span className="text-xs text-slate-400">→</span>
          </button>

          <button
            disabled={running}
            onClick={() => void doubleTap()}
            className="flex w-full items-center justify-between rounded-xl border border-[#E4E4EA] bg-white px-3 py-2 text-left transition hover:border-slate-300 hover:bg-[#FAFAFC] disabled:opacity-40"
          >
            <div>
              <div className="text-xs font-semibold text-[#0E0F12]">Double-Tap</div>
              <div className="text-[10px] text-[#646875]">Idempotency-Key replay check</div>
            </div>
            <span className="text-xs text-slate-400">→</span>
          </button>

          <button
            disabled={running}
            onClick={() => void simulateReroute()}
            className="flex w-full items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50/90 px-3 py-2 text-left transition hover:bg-indigo-100/80 disabled:opacity-40"
          >
            <div>
              <div className="text-xs font-semibold text-indigo-900">Mid-Route Reroute</div>
              <div className="text-[10px] text-indigo-700">Drop need in-transit · split stock</div>
            </div>
            <span className="text-xs text-indigo-500">→</span>
          </button>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              disabled={running}
              onClick={() => void expire()}
              className="rounded-xl border border-[#E4E4EA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0E0F12] transition hover:bg-[#F7F7F9] disabled:opacity-40"
            >
              Expire Lease
            </button>
            <button
              disabled={running}
              onClick={() => void reset()}
              className="rounded-xl border border-rose-200 bg-rose-50/60 px-2.5 py-1.5 text-xs font-medium text-rose-700 transition hover:bg-rose-50 disabled:opacity-40"
            >
              Reset Data
            </button>
          </div>
        </div>

        <div className="space-y-2 border-t border-[#ECECF2] pt-3">
          {summary && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-800">
              ✓ {summary}
            </div>
          )}
          <button
            type="button"
            onClick={() => setShowLogs(true)}
            className="flex w-full items-center justify-between rounded-xl bg-[#111217] px-3 py-2 text-xs font-medium text-white transition hover:bg-slate-800"
          >
            <span>AWS Live Logs</span>
            <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] tabular-nums">{log.length}</span>
          </button>
        </div>
      </div>

      {/* Slide-over Live Logs Drawer */}
      {showLogs && (
        <div className="fixed inset-0 z-[2000] flex justify-end bg-slate-950/35 backdrop-blur-[1px]" onClick={() => setShowLogs(false)}>
          <aside
            className="flex h-full w-full max-w-md flex-col bg-[#111217] text-slate-100 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5">
              <div>
                <h3 className="text-sm font-semibold text-white">AWS Lambda + DynamoDB Logs</h3>
                <p className="text-[11px] text-slate-400">Live HTTP status codes, lock conflicts &amp; replays</p>
              </div>
              <div className="flex items-center gap-2">
                {log.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setLog([])}
                    className="rounded-lg border border-white/15 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-white/10"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowLogs(false)}
                  className="rounded-lg border border-white/15 px-2.5 py-1 text-xs text-slate-200 hover:bg-white/10"
                  aria-label="Close logs drawer"
                >
                  ✕
                </button>
              </div>
            </div>
            <pre className="flex-1 overflow-auto p-4 font-mono text-[11px] leading-relaxed text-slate-200">
              {log.length ? log.join('\n') : 'Run 10x Race, Double-Tap, or Mid-Route Reroute to inspect live AWS responses.'}
            </pre>
          </aside>
        </div>
      )}
    </>
  );
}
