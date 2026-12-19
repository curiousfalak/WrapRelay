import { useMemo, useState } from 'react';
import { api, API_MISCONFIGURED, describe, type ApiResult, type ClaimBody } from './api';
import { ConservationBars } from './components/ConservationBars';
import { DemoDrawer } from './components/DemoDrawer';
import { DispatchMap } from './components/DispatchMap';
import { Header } from './components/Header';
import { HubsColumn } from './components/HubsColumn';
import { PickupsColumn } from './components/PickupsColumn';
import { SheltersColumn } from './components/SheltersColumn';
import { useWrapRelay } from './hooks';
import type { Claim, ItemType, Role } from './types';

interface Notice {
  ok: boolean;
  text: string;
}

type DrawerTab = 'dispatch' | 'shelters' | 'pickups';

const ACTIVE_STATUSES = new Set(['RESERVED', 'IN_TRANSIT', 'REROUTE_REQUIRED']);

export default function App() {
  const { state, error, refresh, nowSec } = useWrapRelay();
  const [role, setRole] = useState<Role>('Aarav');
  const [tab, setTab] = useState<DrawerTab>('dispatch');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);

  const names = useMemo(() => {
    const shelters: Record<string, string> = {};
    const hubs: Record<string, string> = {};
    state?.shelters.forEach((s) => (shelters[s.shelterId] = s.shelterName));
    state?.hubs.forEach((h) => (hubs[h.hubId] = h.hubName));
    return { shelters, hubs };
  }, [state]);

  const { activeCount, rerouteCount } = useMemo(() => {
    const active = state?.claims.filter((c) => ACTIVE_STATUSES.has(c.status)) ?? [];
    return {
      activeCount: active.length,
      rerouteCount: active.filter((c) => c.status === 'REROUTE_REQUIRED').length,
    };
  }, [state]);

  const handleRoleChange = (nextRole: Role) => {
    setRole(nextRole);
    if (nextRole === 'Shelter Alpha') setTab('shelters');
  };

  const run = async (success: string | ((res: ApiResult) => string), call: () => Promise<ApiResult>, nextTab?: DrawerTab) => {
    setBusy(true);
    const res = await call();
    const ok = res.status >= 200 && res.status < 300;
    setNotice(
      ok
        ? { ok: true, text: typeof success === 'function' ? success(res) : success }
        : { ok: false, text: describe(res) },
    );
    if (ok && nextTab) setTab(nextTab);
    await refresh();
    setBusy(false);
    setTimeout(() => setNotice(null), 5000);
  };

  if (!state) {
    if (API_MISCONFIGURED) {
      return (
        <main className="grid min-h-screen place-items-center px-4 text-center text-slate-600">
          <div className="max-w-md space-y-2">
            <p className="font-semibold text-red-700">API URL is not configured</p>
            <p className="text-sm">
              This build has no <code>VITE_API_URL</code>. Set it to the backend ApiUrl in the Amplify environment variables and redeploy.
            </p>
          </div>
        </main>
      );
    }
    return <main className="grid min-h-screen place-items-center text-slate-500">{error ? `Cannot reach the API: ${error}` : 'Loading…'}</main>;
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#F4F5F7] lg:h-screen lg:flex-row lg:overflow-hidden">
      {/* Left Vertical Rail: Identity, Role, Inventory Balance, Hard-Part Tests */}
      <aside className="flex w-full shrink-0 flex-col border-b border-[#E4E4EA] bg-white lg:h-full lg:w-[276px] lg:overflow-y-auto lg:border-b-0 lg:border-r">
        <Header role={role} onRole={handleRoleChange} online={!error} />
        <ConservationBars state={state} />
        <DemoDrawer state={state} refresh={refresh} onActivity={() => setTab('pickups')} />
      </aside>

      {/* Center Stage: Full-Height Interactive Dispatch Map */}
      <main className="relative flex-1 bg-slate-100 lg:min-w-0">
        <DispatchMap state={state} />

        {notice && (
          <div
            role="status"
            className={`pointer-events-none absolute left-1/2 top-4 z-[500] -translate-x-1/2 rounded-xl border px-4 py-2 text-xs font-semibold shadow-md backdrop-blur-md ${
              notice.ok
                ? 'border-emerald-200 bg-emerald-50/95 text-emerald-800'
                : 'border-rose-200 bg-rose-50/95 text-rose-800'
            }`}
          >
            {notice.text}
          </div>
        )}
      </main>

      {/* Right Vertical Operations Drawer: Dispatch / Shelters / Pickups */}
      <aside className="flex w-full shrink-0 flex-col border-t border-[#E4E4EA] bg-[#FAFAFC] lg:h-full lg:w-[392px] lg:border-l lg:border-t-0">
        <nav className="grid grid-cols-3 gap-1 border-b border-[#E4E4EA] bg-white p-2" role="tablist" aria-label="Operations">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'dispatch'}
            onClick={() => setTab('dispatch')}
            className={`rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
              tab === 'dispatch' ? 'bg-[#111217] text-white shadow-xs' : 'text-[#646875] hover:bg-[#F7F7F9] hover:text-[#0E0F12]'
            }`}
          >
            Dispatch
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'shelters'}
            onClick={() => setTab('shelters')}
            className={`rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
              tab === 'shelters' ? 'bg-[#111217] text-white shadow-xs' : 'text-[#646875] hover:bg-[#F7F7F9] hover:text-[#0E0F12]'
            }`}
          >
            Shelters
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'pickups'}
            onClick={() => setTab('pickups')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
              tab === 'pickups' ? 'bg-[#111217] text-white shadow-xs' : 'text-[#646875] hover:bg-[#F7F7F9] hover:text-[#0E0F12]'
            }`}
          >
            <span>Pickups</span>
            {rerouteCount > 0 ? (
              <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold leading-none text-amber-950">
                ! {rerouteCount}
              </span>
            ) : activeCount > 0 ? (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums ${
                  tab === 'pickups' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                }`}
              >
                {activeCount}
              </span>
            ) : null}
          </button>
        </nav>

        <div className="flex-1 overflow-y-auto p-4">
          {tab === 'dispatch' && (
            <HubsColumn
              state={state}
              role={role}
              busy={busy}
              onClaim={(b: ClaimBody) => void run('Bundle reserved. Lease is 30 minutes.', () => api.claim(b), 'pickups')}
            />
          )}

          {tab === 'shelters' && (
            <SheltersColumn
              state={state}
              role={role}
              busy={busy}
              onNeed={(id, itemType: ItemType, qty, version) =>
                void run(
                  (res) => {
                    const a: Array<{ action: string }> = res.body?.affected ?? [];
                    const flagged = a.filter((x) => x.action === 'REROUTE_REQUIRED').length;
                    const returned = a.length - flagged;
                    return [
                      'Shelter need updated.',
                      returned ? `${returned} reserved claim(s) shrunk and stock returned to the hub.` : '',
                      flagged ? `${flagged} in-transit claim(s) now need a reroute.` : '',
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
            <PickupsColumn
              claims={state.claims}
              shelterNames={names.shelters}
              hubNames={names.hubs}
              role={role}
              nowSec={nowSec}
              busy={busy}
              onStatus={(c: Claim, next) =>
                void run(
                  {
                    IN_TRANSIT: 'Picked up. Safe travels!',
                    DELIVERED: 'Delivered.',
                    RELEASED: 'Released back to the hub.',
                    RETURN_EXCESS: 'Excess returned to the hub.',
                  }[next],
                  () => api.status(c.claimId, { volunteerId: role, nextStatus: next }),
                )
              }
              onReroute={(c: Claim) =>
                void run('Rerouted. The new leg is in transit.', () =>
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
      </aside>
    </div>
  );
}
