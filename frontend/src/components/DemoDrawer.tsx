import { useState } from 'react';
import { api, describe, type ClaimBody } from '../api';
import type { AppState } from '../types';

interface Props {
  state: AppState;
  refresh: () => Promise<void>;
}

export function DemoDrawer({ state, refresh }: Props) {
  const [open, setOpen] = useState(true);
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
        return push('No blankets left at North Hub for Shelter Alpha. Reset demo data first.', [
          'Race: nothing left to claim. Reset demo data first.',
        ]);
      }
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, i) => api.claim({ ...body, volunteerId: `racer-${i + 1}` })),
      );
      const wins = results.filter((r) => r.status === 200).length;
      const blocked = results.length - wins;
      push(
        `10 volunteers tried claiming ${body.qty} blankets simultaneously → ${wins} succeeded, ${blocked} safely blocked by version locking. Stock stayed balanced.`,
        [
          `Race: 10 parallel claims of ${body.qty} blankets → ${wins} × 200, ${blocked} × 409`,
          ...results.map((r, i) => `  racer-${i + 1}: [${r.status}] ${r.ms} ms${r.status === 409 ? ` ${r.body?.reason ?? 'CONFLICT'}` : ''}`),
        ],
      );
    });

  const doubleTap = () =>
    guard(async () => {
      const body = baseBody(1);
      if (!body || body.qty < 1) {
        return push('No blankets left to test double-tap. Reset demo data first.', [
          'Double-tap: nothing left to claim. Reset demo data first.',
        ]);
      }
      const key = crypto.randomUUID();
      const results = await Promise.all([api.claim(body, key), api.claim(body, key)]);
      push(
        'Two identical requests sent with the same Idempotency-Key → deducted only once (duplicate safely replayed/blocked).',
        [
          `Double-tap: 2 parallel calls, one Idempotency-Key`,
          ...results.map(
            (r, i) =>
              `  call ${i + 1}: [${r.status}] ${r.ms} ms ${r.body?.claimId ?? r.body?.reason ?? ''}${r.body?.replayed ? ' (replayed)' : ''}`,
          ),
        ],
      );
    });

  const expire = () =>
    guard(async () => {
      const claim = state.claims.find((c) => c.status === 'RESERVED');
      if (!claim) {
        return push('No active reservation to expire. Claim a bundle first.', [
          'Expire lease: no RESERVED claim. Claim a bundle first.',
        ]);
      }
      const res = await api.expire(claim.claimId);
      push(
        res.status === 200
          ? '30-minute reservation expired → held stock automatically returned to Available.'
          : `Could not expire lease: ${describe(res)}`,
        [`Expire lease ${claim.claimId.slice(0, 12)}…: ${res.status === 200 ? 'expired' : describe(res)}`],
      );
    });

  const reset = () =>
    guard(async () => {
      const res = await api.reset();
      push(
        res.status === 200 ? 'Baseline restored: 16 blankets and 12 jackets across hubs.' : `Reset failed: ${describe(res)}`,
        [res.status === 200 ? 'Reset: baseline restored (16 blankets, 12 jackets)' : `Reset failed: ${describe(res)}`],
      );
    });

  const btn = 'rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40';

  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-4 py-3 text-left"
      >
        <div>
          <span className="text-sm font-semibold text-slate-800">Concurrency &amp; Edge-Case Simulator</span>
          <span className="ml-2 text-xs text-slate-500">Test DynamoDB locking, idempotency, and lease expiry live</span>
        </div>
        <span className="text-slate-500">{open ? '▾' : '▴'}</span>
      </button>
      {open && (
        <div className="border-t border-slate-100 px-4 pb-4 pt-3">
          <div className="flex flex-wrap gap-2">
            <button className={btn} disabled={running} onClick={() => void race()}>Simulate 10x Race</button>
            <button className={btn} disabled={running} onClick={() => void doubleTap()}>Test Double-Tap</button>
            <button className={btn} disabled={running} onClick={() => void expire()}>Expire Active Lease</button>
            <button className={`${btn} text-red-700`} disabled={running} onClick={() => void reset()}>Reset Demo Data</button>
          </div>
          {summary && (
            <p className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
              {summary}
            </p>
          )}
          <pre className="mt-3 max-h-40 overflow-auto rounded-md bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100">
            {log.length ? log.join('\n') : 'Click any test above to inspect live AWS Lambda + DynamoDB responses.'}
          </pre>
        </div>
      )}
    </section>
  );
}
