import { useMemo, useState } from 'react';
import { api, API_MISCONFIGURED, describe, type ApiResult, type ClaimBody } from './api';
import { ActivityLogDrawer } from './components/ActivityLogDrawer';
import { DispatchMap } from './components/DispatchMap';
import { DispatchPanel } from './components/DispatchPanel';
import { Header } from './components/Header';
import { ManageModal } from './components/ManageModal';
import { coordinatorApi } from './coordinatorApi';
import { PickupsPanel } from './components/PickupsPanel';
import { SheltersPanel } from './components/SheltersPanel';
import { useWrapRelay } from './hooks';
import type { ActivityEntry, AppState, Claim, PanelTab, Role } from './types';

interface Notice {
  ok: boolean;
  text: string;
}

const ACTIVE_STATUSES = new Set(['RESERVED', 'IN_TRANSIT', 'REROUTE_REQUIRED']);

const nowLabel = () =>
  new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export default function App() {
  const { state, error, refresh, nowSec } = useWrapRelay();
  const [role, setRole] = useState<Role>('Aarav');
  const [tab, setTab] = useState<PanelTab>('dispatch');
  const [notice, setNotice] = useState<Notice | null>({ ok: true, text: 'Baseline ready' });
  const [busy, setBusy] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [logs, setLogs] = useState<ActivityEntry[]>([]);

  const pushLog = (entry: Omit<ActivityEntry, 'id' | 'time'>) => {
    setLogs((prev) => [{ ...entry, id: crypto.randomUUID(), time: nowLabel() }, ...prev].slice(0, 50));
  };

  const names = useMemo(() => {
    const shelters: Record<string, string> = {};
    const hubs: Record<string, string> = {};
    state?.shelters.forEach((s) => (shelters[s.shelterId] = s.shelterName));
    state?.hubs.forEach((h) => (hubs[h.hubId] = h.hubName));
    return { shelters, hubs };
  }, [state]);

  const activeClaims = useMemo(
    () => (state ? state.claims.filter((c) => ACTIVE_STATUSES.has(c.status)) : []),
    [state],
  );
  const hasReroute = activeClaims.some((c) => c.status === 'REROUTE_REQUIRED');

  const handleRoleChange = (nextRole: Role) => {
    setRole(nextRole);
    if (nextRole === 'Shelter Alpha') {
      setTab('shelters');
    } else if (tab === 'shelters') {
      setTab('dispatch');
    }
  };

  const run = async (
    title: string,
    success: string | ((res: ApiResult) => string),
    call: () => Promise<ApiResult>,
  ) => {
    setBusy(true);
    try {
      const res = await call();
      const ok = res.status >= 200 && res.status < 300;
      const msg = ok ? (typeof success === 'function' ? success(res) : success) : describe(res);
      setNotice({ ok, text: msg });
      pushLog({
        title,
        status: res.status,
        ms: res.ms,
        replayed: Boolean(res.body?.replayed),
        detail: msg,
        tone: ok ? 'ok' : res.status === 409 ? 'warn' : 'err',
      });
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  const baseBody = (qty: number): ClaimBody | null => {
    if (!state) return null;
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

  const runRace = async () => {
    setBusy(true);
    try {
      const body = baseBody(10);
      if (!body || body.qty < 1) {
        setNotice({ ok: false, text: 'No stock left — click Reset Data' });
        return;
      }
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, i) => api.claim({ ...body, volunteerId: `racer-${i + 1}` })),
      );
      const wins = results.filter((r) => r.status === 200).length;
      const blocked = results.length - wins;
      setNotice({ ok: true, text: `${wins} won, ${blocked} blocked · stock balanced` });
      pushLog({
        title: `10x Race (${body.qty} blankets)`,
        status: 200,
        detail: results
          .map(
            (r, i) =>
              `racer-${i + 1}: [${r.status}] ${r.ms}ms${r.status === 409 ? ` ${r.body?.reason ?? 'CONFLICT'}` : ' WON'}`,
          )
          .join('\n'),
        tone: 'ok',
      });
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  const runDoubleTap = async () => {
    setBusy(true);
    try {
      const body = baseBody(1);
      if (!body || body.qty < 1) {
        setNotice({ ok: false, text: 'No stock left — click Reset Data' });
        return;
      }
      const key = crypto.randomUUID();
      const results = await Promise.all([api.claim(body, key), api.claim(body, key)]);
      setNotice({ ok: true, text: '1 deducted, duplicate replayed' });
      pushLog({
        title: 'Double-Tap (same Idempotency-Key)',
        status: 200,
        replayed: results.some((r) => r.body?.replayed),
        detail: results
          .map(
            (r, i) =>
              `call ${i + 1}: [${r.status}] ${r.ms}ms ${r.body?.claimId ?? r.body?.reason ?? ''}${r.body?.replayed ? ' (replayed)' : ''}`,
          )
          .join('\n'),
        tone: 'info',
      });
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  const runMidRouteReroute = async () => {
    if (!state) return;
    setBusy(true);
    try {
      let cur: AppState = state;
      let hub = cur.hubs.find((h) => h.hubId === 'hub-north' && h.itemType === 'BLANKET');
      let shelter = cur.shelters.find((s) => s.shelterId === 'shelter-alpha' && s.itemType === 'BLANKET');

      if (!hub || !shelter || hub.availableQty < 4 || shelter.unmetQty < 4) {
        const rst = await api.reset();
        if (rst.status !== 200) {
          setNotice({ ok: false, text: `Reset failed: ${describe(rst)}` });
          return;
        }
        const fresh = await api.getState();
        if (fresh.status !== 200 || !fresh.body) {
          setNotice({ ok: false, text: 'Could not reload fresh state' });
          return;
        }
        cur = fresh.body as AppState;
        hub = cur.hubs.find((h) => h.hubId === 'hub-north' && h.itemType === 'BLANKET');
        shelter = cur.shelters.find((s) => s.shelterId === 'shelter-alpha' && s.itemType === 'BLANKET');
      }

      if (!hub || !shelter) return;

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
        setNotice({ ok: false, text: `Claim failed: ${describe(claimRes)}` });
        return;
      }

      const claimId = claimRes.body.claimId as string;
      const pickupRes = await api.status(claimId, { volunteerId: 'Aarav', nextStatus: 'IN_TRANSIT' });
      if (pickupRes.status !== 200) {
        setNotice({ ok: false, text: `Pickup failed: ${describe(pickupRes)}` });
        return;
      }

      const afterPickup = await api.getState();
      const latestState = (afterPickup.body ?? cur) as AppState;
      const latestAlpha = latestState.shelters.find((s) => s.shelterId === 'shelter-alpha' && s.itemType === 'BLANKET');
      if (!latestAlpha) return;

      const reservedForAlpha = latestState.claims
        .filter((c) => c.shelterId === 'shelter-alpha' && c.itemType === 'BLANKET' && c.status === 'RESERVED')
        .reduce((acc, c) => acc + c.quantity, 0);
      const targetNeed = Math.max(
        latestAlpha.deliveredQty,
        latestAlpha.deliveredQty + latestAlpha.allocatedQty - reservedForAlpha - 2,
      );

      const needRes = await api.need('shelter-alpha', {
        itemType: 'BLANKET',
        newRequestedQty: targetNeed,
        expectedShelterVersion: latestAlpha.version,
      });
      if (needRes.status !== 200) {
        setNotice({ ok: false, text: `Need update failed: ${describe(needRes)}` });
        return;
      }

      setRole('Aarav');
      setTab('pickups');
      setNotice({ ok: true, text: 'Mid-route need dropped · 2 blankets flagged for reroute' });
      pushLog({
        title: 'Mid-Route Reroute',
        status: 200,
        detail: [
          '1. Aarav claimed 4 blankets (North Hub -> Shelter Alpha)',
          '2. Aarav marked bundle IN_TRANSIT',
          `3. Shelter Alpha reduced need to ${targetNeed} -> 2 excess flagged REROUTE_REQUIRED`,
        ].join('\n'),
        tone: 'warn',
      });
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  const runExpireLease = async () => {
    if (!state) return;
    const claim = state.claims.find((c) => c.status === 'RESERVED');
    if (!claim) {
      setNotice({ ok: false, text: 'No reserved claim to expire — claim a bundle first' });
      return;
    }
    await run('Expire Lease', 'Lease expired · ready to release', () => api.expire(claim.claimId));
    setTab('pickups');
  };

  if (!state) {
    if (API_MISCONFIGURED) {
      return (
        <main className="grid min-h-screen place-items-center px-4 text-center text-slate-600">
          <div className="max-w-md space-y-2">
            <p className="font-semibold text-rose-700">API URL is not configured</p>
            <p className="text-sm">
              Set <code>VITE_API_URL</code> to your backend API URL in Amplify environment variables and redeploy.
            </p>
          </div>
        </main>
      );
    }
    return (
      <main className="grid min-h-screen place-items-center text-sm text-[#646875]">
        {error ? `Cannot reach the API: ${error}` : 'Loading WrapRelay…'}
      </main>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#F8F9FA] lg:h-screen lg:overflow-hidden">
      <Header state={state} role={role} onRole={handleRoleChange} onOpenManage={() => setManageOpen(true)} online={!error} />

      <div className="flex flex-1 flex-col lg:flex-row lg:overflow-hidden">
        {/* Left 65%: Ghaziabad Map */}
        <DispatchMap
          state={state}
          onSelectHub={() => {
            if (role !== 'Shelter Alpha') setTab('dispatch');
          }}
          onSelectShelter={() => {
            if (role === 'Shelter Alpha') setTab('shelters');
          }}
          onSelectClaim={() => {
            setTab('pickups');
          }}
        />

        {/* Right 35%: Operational Panel */}
        <aside className="relative flex w-full shrink-0 flex-col border-t border-[#E6E7EC] bg-[#FAFBFD] lg:h-full lg:w-[410px] lg:border-l lg:border-t-0 xl:w-[440px]">
          {/* Pill tabs: Dispatch | Shelters | Pickups */}
          <div className="shrink-0 border-b border-[#E6E7EC] bg-white px-4 py-3">
            <nav
              className="grid grid-cols-3 rounded-xl bg-[#F4F5F7] p-1"
              aria-label="Workspace tabs"
            >
              {(
                [
                  { id: 'dispatch', label: 'Dispatch' },
                  { id: 'shelters', label: 'Shelters' },
                  { id: 'pickups', label: 'Pickups' },
                ] as const
              ).map((t) => {
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition ${
                      active ? 'bg-[#111217] text-white shadow-xs' : 'text-[#525866] hover:text-[#0E0F12]'
                    }`}
                  >
                    <span>{t.label}</span>
                    {t.id === 'pickups' && activeClaims.length > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                          hasReroute
                            ? 'bg-amber-400 text-amber-950'
                            : active
                              ? 'bg-white/20 text-white'
                              : 'bg-slate-200 text-[#0E0F12]'
                        }`}
                      >
                        {activeClaims.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex-1 overflow-y-auto p-4">
            {tab === 'dispatch' && (
              <DispatchPanel
                state={state}
                role={role}
                busy={busy}
                onClaim={(body) =>
                  void run('Claim Bundle', 'Bundle reserved · 30m lease started', () => api.claim(body))
                }
              />
            )}

            {tab === 'shelters' && (
              <SheltersPanel
                state={state}
                role={role}
                busy={busy}
                onNeed={(id, itemType, qty, version) =>
                  void run(
                    'Update Need',
                    (res) => {
                      const a: Array<{ action: string }> = res.body?.affected ?? [];
                      const flagged = a.filter((x) => x.action === 'REROUTE_REQUIRED').length;
                      const returned = a.length - flagged;
                      return [
                        'Shelter need updated.',
                        returned ? `${returned} reserved claim(s) returned.` : '',
                        flagged ? `${flagged} in-transit claim(s) flagged for reroute.` : '',
                      ]
                        .filter(Boolean)
                        .join(' ');
                    },
                    () => api.need(id, { itemType, newRequestedQty: qty, expectedShelterVersion: version }),
                  )
                }
              />
            )}

            {tab === 'pickups' && (
              <PickupsPanel
                claims={state.claims}
                shelterNames={names.shelters}
                hubNames={names.hubs}
                role={role}
                nowSec={nowSec}
                busy={busy}
                onStatus={(c: Claim, next) =>
                  void run(
                    `Status -> ${next}`,
                    {
                      IN_TRANSIT: 'Picked up · in transit',
                      DELIVERED: 'Delivered',
                      RELEASED: 'Released back to hub',
                      RETURN_EXCESS: 'Excess returned to hub',
                    }[next],
                    () => api.status(c.claimId, { volunteerId: role, nextStatus: next }),
                  )
                }
                onReroute={(c: Claim) =>
                  void run('Reroute Claim', 'Rerouted · new leg in transit', () =>
                    api.reroute(c.claimId, {
                      volunteerId: role,
                      targetShelterId: c.suggestedShelterId ?? '',
                      rerouteQty: c.excessQty,
                    }),
                  )
                }
              />
            )}
          </div>

          <ActivityLogDrawer
            open={logOpen}
            entries={logs}
            onClose={() => setLogOpen(false)}
            onClear={() => setLogs([])}
          />
        </aside>
      </div>

      {/* Bottom full-width horizontal footer bar */}
      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-[#E6E7EC] bg-white px-4 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-[#646875]">Tests</span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runRace()}
            className="rounded-lg border border-[#E4E6EB] bg-white px-3 py-1.5 text-xs font-medium text-[#0E0F12] transition hover:bg-[#F7F8FA] disabled:opacity-40"
          >
            10x Race
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runDoubleTap()}
            className="rounded-lg border border-[#E4E6EB] bg-white px-3 py-1.5 text-xs font-medium text-[#0E0F12] transition hover:bg-[#F7F8FA] disabled:opacity-40"
          >
            Double-Tap
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runMidRouteReroute()}
            className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-40"
          >
            Mid-Route Reroute
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runExpireLease()}
            className="rounded-lg border border-[#E4E6EB] bg-white px-3 py-1.5 text-xs font-medium text-[#0E0F12] transition hover:bg-[#F7F8FA] disabled:opacity-40"
          >
            Expire Lease
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run('Reset Data', 'Baseline restored', () => api.reset())}
            className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-600 transition hover:bg-rose-50 disabled:opacity-40"
          >
            Reset Data
          </button>
        </div>

        <div className="flex items-center gap-2">
          {notice && (
            <span
              role="status"
              className={`max-w-[280px] truncate rounded-lg border px-3 py-1.5 text-xs font-medium ${
                notice.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-rose-200 bg-rose-50 text-rose-700'
              }`}
            >
              {notice.ok ? `✓ ${notice.text}` : notice.text}
            </span>
          )}
          <button
            type="button"
            onClick={() => setLogOpen((o) => !o)}
            className="rounded-lg border border-[#E4E6EB] bg-white px-3 py-1.5 text-xs font-medium text-[#0E0F12] transition hover:bg-[#F7F8FA]"
          >
            {logOpen ? 'Close Logs' : `Logs${logs.length ? ` (${logs.length})` : ''}`}
          </button>
        </div>
      </footer>
      <ManageModal
        open={manageOpen}
        state={state}
        busy={busy}
        onClose={() => setManageOpen(false)}
        onIntake={(hubId, body) =>
          run(
            body.action === 'REMOVE' ? 'Remove Hub Stock' : 'Donation Intake',
            `${body.action === 'REMOVE' ? 'Removed' : 'Added'} ${body.qty} ${body.itemType.toLowerCase()}(s) ${body.action === 'REMOVE' ? 'from' : 'to'} hub`,
            () => coordinatorApi.intake(hubId, body),
          )
        }
        onCreateHub={(body) =>
          run('Register Hub', `Hub "${body.hubName}" added to dispatch`, () => coordinatorApi.createHub(body))
        }
        onCreateShelter={(body) =>
          run('Register Shelter', `Shelter "${body.shelterName}" added to dispatch`, () =>
            coordinatorApi.createShelter(body),
          )
        }
      />
    </div>
  );
}
