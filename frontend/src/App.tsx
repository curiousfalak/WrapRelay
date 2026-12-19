import { useMemo, useState } from 'react';
import { api, API_MISCONFIGURED, describe, type ApiResult, type ClaimBody } from './api';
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

export default function App() {
  const { state, error, refresh, nowSec } = useWrapRelay();
  const [role, setRole] = useState<Role>('Aarav');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);

  const names = useMemo(() => {
    const shelters: Record<string, string> = {};
    const hubs: Record<string, string> = {};
    state?.shelters.forEach((s) => (shelters[s.shelterId] = s.shelterName));
    state?.hubs.forEach((h) => (hubs[h.hubId] = h.hubName));
    return { shelters, hubs };
  }, [state]);

  const run = async (success: string | ((res: ApiResult) => string), call: () => Promise<ApiResult>) => {
    setBusy(true);
    const res = await call();
    setNotice(
      res.status >= 200 && res.status < 300
        ? { ok: true, text: typeof success === 'function' ? success(res) : success }
        : { ok: false, text: describe(res) },
    );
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
    <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
      <Header role={role} onRole={setRole} online={!error} />
      <DemoDrawer state={state} refresh={refresh} />
      <DispatchMap state={state} />

      {notice && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-2.5 text-sm font-medium ${
            notice.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-3">
        <HubsColumn
          state={state}
          role={role}
          busy={busy}
          onClaim={(b: ClaimBody) => void run('Bundle reserved. Lease is 30 minutes.', () => api.claim(b))}
        />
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
      </div>
    </main>
  );
}
