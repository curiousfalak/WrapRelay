import { useState } from 'react';
import { api, describe, type ClaimBody } from '../api';
import type { AppState } from '../types';

interface Props {
  state: AppState;
  refresh: () => Promise<void>;
}

export function DemoDrawer({ state, refresh }: Props) {
  const [open, setOpen] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const push = (lines: string[]) => setLog((l) => [...lines, ...l].slice(0, 40));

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
      if (!body || body.qty < 1) return push(['Race: nothing left to claim. Reset demo data first.']);
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, i) => api.claim({ ...body, volunteerId: `racer-${i + 1}` })),
      );
      const wins = results.filter((r) => r.status === 200).length;
      push([
        `Race: 10 parallel claims of ${body.qty} blankets → ${wins} × 200, ${results.length - wins} × 409`,
        ...results.map((r, i) => `  racer-${i + 1}: [${r.status}] ${r.ms} ms${r.status === 409 ? ` ${r.body.reason}` : ''}`),
      ]);
    });

  const doubleTap = () =>
    guard(async () => {
      const body = baseBody(1);
      if (!body || body.qty < 1) return push(['Double-tap: nothing left to claim. Reset demo data first.']);
      const key = crypto.randomUUID();
      const results = await Promise.all([api.claim(body, key), api.claim(body, key)]);
      push([
        `Double-tap: 2 parallel calls, one Idempotency-Key`,
        ...results.map((r, i) => `  call ${i + 1}: [${r.status}] ${r.ms} ms ${r.body?.claimId ?? ''}${r.body?.replayed ? ' (replayed)' : ''}`),
      ]);
    });

  const expire = () =>
    guard(async () => {
      const claim = state.claims.find((c) => c.status === 'RESERVED');
      if (!claim) return push(['Expire lease: no RESERVED claim. Claim a bundle first.']);
      const res = await api.expire(claim.claimId);
      push([`Expire lease ${claim.claimId.slice(0, 12)}…: ${res.status === 200 ? 'expired' : describe(res)}`]);
    });

  const reset = () =>
    guard(async () => {
      const res = await api.reset();
      push([res.status === 200 ? 'Reset: baseline restored (16 blankets, 12 jackets)' : `Reset failed: ${describe(res)}`]);
    });

  const btn = 'rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-slate-100 disabled:opacity-40';

  return (
    <div className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-300 bg-white shadow-[0_-4px_12px_rgba(0,0,0,0.06)]">
      <button onClick={() => setOpen((o) => !o)} className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-2 text-sm font-semibold text-slate-700">
        <span>Demo Controls</span>
        <span>{open ? '▾' : '▴'}</span>
      </button>
      {open && (
        <div className="mx-auto max-w-6xl px-4 pb-4">
          <div className="flex flex-wrap gap-2">
            <button className={btn} disabled={running} onClick={() => void race()}>Simulate 10x Race</button>
            <button className={btn} disabled={running} onClick={() => void doubleTap()}>Test Double-Tap</button>
            <button className={btn} disabled={running} onClick={() => void expire()}>Expire Active Lease</button>
            <button className={`${btn} text-red-700`} disabled={running} onClick={() => void reset()}>Reset Demo Data</button>
          </div>
          <pre className="mt-3 max-h-48 overflow-auto rounded-md bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100">
            {log.length ? log.join('\n') : 'Results appear here.'}
          </pre>
        </div>
      )}
    </div>
  );
}
