import type { Claim, Role } from '../types';
import { isVolunteer } from '../types';

interface Props {
  claims: Claim[];
  shelterNames: Record<string, string>;
  hubNames: Record<string, string>;
  role: Role;
  nowSec: number;
  busy: boolean;
  onStatus: (claim: Claim, nextStatus: 'IN_TRANSIT' | 'DELIVERED' | 'RELEASED' | 'RETURN_EXCESS') => void;
  onReroute: (claim: Claim) => void;
}

const ACTIVE = new Set(['RESERVED', 'IN_TRANSIT', 'REROUTE_REQUIRED']);

const fmtMin = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}m left` : `${r}s left`;
};

const itemWord = (itemType: string, qty: number, cap = false) => {
  const base = itemType === 'BLANKET' ? (cap ? 'Blanket' : 'blanket') : cap ? 'Jacket' : 'jacket';
  return qty === 1 ? base : `${base}s`;
};

export function PickupsColumn({ claims, shelterNames, hubNames, role, nowSec, busy, onStatus, onReroute }: Props) {
  const active = claims.filter((c) => ACTIVE.has(c.status)).sort((a, b) => b.updatedAt - a.updatedAt);
  const reroutes = active.filter((c) => c.status === 'REROUTE_REQUIRED');
  const routine = active.filter((c) => c.status !== 'REROUTE_REQUIRED');

  return (
    <div className="space-y-3">
      <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#646875]">Active Pickups</h2>

      {active.length === 0 && (
        <p className="rounded-2xl border border-dashed border-[#E4E4EA] bg-white/70 p-6 text-center text-xs text-[#646875]">
          No active pickups. Claim a bundle from a hub or run a test above.
        </p>
      )}

      {reroutes.map((c) => {
        const owner = c.volunteerId === role;
        const hubName = hubNames[c.hubId] ?? c.hubId;
        const shelterName = shelterNames[c.shelterId] ?? c.shelterId;
        const target = c.suggestedShelterId ? (shelterNames[c.suggestedShelterId] ?? c.suggestedShelterId) : null;

        return (
          <section key={c.claimId} className="rounded-2xl border border-amber-300 bg-amber-50/90 p-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-amber-950">
                ⚠ Reroute Needed · {c.excessQty} extra {itemWord(c.itemType, c.excessQty)}
              </h3>
              <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                {c.volunteerId}
              </span>
            </div>
            <p className="mt-1.5 text-xs font-medium text-[#0E0F12]">
              {hubName} → {shelterName}
              {target ? ` → ${target}` : ''}
              {c.suggestedDistanceKm != null ? ` · ${c.suggestedDistanceKm.toFixed(1)} km` : ''}
            </p>
            <p className="mt-1 text-xs text-amber-900">{shelterName}&apos;s need decreased mid-route.</p>
            <div className="mt-3.5 flex flex-wrap items-center gap-3">
              {target && (
                <button
                  disabled={!owner || busy}
                  onClick={() => onReroute(c)}
                  className="rounded-full bg-[#4F46E5] px-4 py-1.5 text-xs font-medium text-white transition enabled:hover:bg-indigo-700 disabled:opacity-40"
                >
                  Reroute to {target}
                </button>
              )}
              <button
                disabled={!owner || busy}
                onClick={() => onStatus(c, 'RETURN_EXCESS')}
                className="text-xs font-medium text-[#646875] transition enabled:hover:text-[#0E0F12] disabled:opacity-40"
              >
                Return to Hub
              </button>
            </div>
          </section>
        );
      })}

      {routine.length > 0 && (
        <section className="divide-y divide-[#ECECF2] rounded-2xl border border-[#E4E4EA] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
          {routine.map((c) => {
            const owner = c.volunteerId === role;
            const volunteer = isVolunteer(role);
            const left = c.claimExpiresAt - nowSec;
            const expired = c.status === 'RESERVED' && left <= 0;
            const route = `${hubNames[c.hubId] ?? c.hubId} → ${shelterNames[c.shelterId] ?? c.shelterId}`;

            const statusBadge =
              c.status === 'RESERVED'
                ? expired
                  ? { text: 'Expired', cls: 'bg-rose-50 text-rose-700' }
                  : { text: `Reserved · ${fmtMin(left)}`, cls: 'bg-amber-50 text-amber-800' }
                : { text: 'In Transit', cls: 'bg-sky-50 text-sky-700' };

            return (
              <div key={c.claimId} className="space-y-2.5 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#0E0F12]">
                    {c.quantity} {itemWord(c.itemType, c.quantity, true)}
                  </h3>
                  <span className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium tabular-nums ${statusBadge.cls}`}>
                    {statusBadge.text}
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-[#646875]">
                  {route} · <span className="font-medium text-[#0E0F12]">{c.volunteerId}</span>
                </p>

                <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                  {c.status === 'RESERVED' && (
                    <>
                      <button
                        disabled={!owner || expired || busy}
                        onClick={() => onStatus(c, 'IN_TRANSIT')}
                        className="rounded-full border border-[#E4E4EA] bg-white px-3.5 py-1 text-xs font-medium text-[#0E0F12] transition enabled:hover:bg-[#F7F7F9] disabled:opacity-40"
                      >
                        Picked Up
                      </button>
                      <button
                        disabled={!volunteer || (!owner && !expired) || busy}
                        onClick={() => onStatus(c, 'RELEASED')}
                        className="text-xs font-medium text-[#646875] transition enabled:hover:text-[#0E0F12] disabled:opacity-40"
                      >
                        Release
                      </button>
                    </>
                  )}
                  {c.status === 'IN_TRANSIT' && (
                    <button
                      disabled={!owner || busy}
                      onClick={() => onStatus(c, 'DELIVERED')}
                      className="rounded-full border border-[#E4E4EA] bg-white px-3.5 py-1 text-xs font-medium text-[#0E0F12] transition enabled:hover:bg-[#F7F7F9] disabled:opacity-40"
                    >
                      Mark Delivered
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
