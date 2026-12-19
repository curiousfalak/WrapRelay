import { useState } from 'react';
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
const HISTORY = new Set(['DELIVERED', 'RELEASED']);

const fmtMin = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}m left` : `${r}s left`;
};

const fmtTime = (epochSec: number) => {
  const ms = epochSec > 1e12 ? epochSec : epochSec * 1000;
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const itemWord = (itemType: string, qty: number, cap = false) => {
  const base = itemType === 'BLANKET' ? (cap ? 'Blanket' : 'blanket') : cap ? 'Jacket' : 'jacket';
  return qty === 1 ? base : `${base}s`;
};

export function PickupsPanel({ claims, shelterNames, hubNames, role, nowSec, busy, onStatus, onReroute }: Props) {
  const [showHistory, setShowHistory] = useState(false);

  const active = claims.filter((c) => ACTIVE.has(c.status)).sort((a, b) => b.updatedAt - a.updatedAt);
  const history = claims.filter((c) => HISTORY.has(c.status)).sort((a, b) => b.updatedAt - a.updatedAt);
  const reroutes = active.filter((c) => c.status === 'REROUTE_REQUIRED');
  const routine = active.filter((c) => c.status !== 'REROUTE_REQUIRED');

  return (
    <div className="space-y-3">
      {active.length === 0 && (
        <div className="rounded-2xl border border-dashed border-[#DFE1E7] bg-white px-5 py-10 text-center text-xs text-[#646875]">
          No active pickups. Claim a bundle from Dispatch or run a test below.
        </div>
      )}

      {reroutes.map((c) => {
        const owner = c.volunteerId === role;
        const hubName = hubNames[c.hubId] ?? c.hubId;
        const shelterName = shelterNames[c.shelterId] ?? c.shelterId;
        const target = c.suggestedShelterId ? (shelterNames[c.suggestedShelterId] ?? c.suggestedShelterId) : null;

        return (
          <section key={c.claimId} className="rounded-2xl border border-amber-300 bg-amber-50/90 p-4">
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
              {c.suggestedDistanceKm != null ? ` · ~${c.suggestedDistanceKm.toFixed(1)} km (straight-line)` : ''}
            </p>
            <p className="mt-1 text-xs text-amber-900">
              {c.suggestedReason
                ? `Why ${target ?? 'this shelter'}: ${c.suggestedReason}`
                : `${shelterName}'s need decreased mid-route.`}
            </p>
            <div className="mt-3.5 flex flex-wrap items-center gap-3">
              {target && (
                <button
                  type="button"
                  disabled={!owner || busy}
                  onClick={() => onReroute(c)}
                  className="rounded-full bg-[#4F46E5] px-4 py-1.5 text-xs font-medium text-white transition enabled:hover:bg-indigo-700 disabled:opacity-40"
                >
                  Reroute to {target}
                </button>
              )}
              <button
                type="button"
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
        <section className="divide-y divide-[#ECEEF2] rounded-2xl border border-[#E6E7EC] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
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

                <p className="text-xs text-[#646875]">
                  {route} · <span className="font-medium text-[#0E0F12]">{c.volunteerId}</span>
                </p>

                <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                  {c.status === 'RESERVED' && (
                    <>
                      <button
                        type="button"
                        disabled={!owner || expired || busy}
                        onClick={() => onStatus(c, 'IN_TRANSIT')}
                        className="rounded-full border border-[#E4E6EB] bg-white px-3.5 py-1 text-xs font-medium text-[#0E0F12] transition enabled:hover:bg-[#F7F8FA] disabled:opacity-40"
                      >
                        Picked Up
                      </button>
                      <button
                        type="button"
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
                      type="button"
                      disabled={!owner || busy}
                      onClick={() => onStatus(c, 'DELIVERED')}
                      className="rounded-full border border-[#E4E6EB] bg-white px-3.5 py-1 text-xs font-medium text-[#0E0F12] transition enabled:hover:bg-[#F7F8FA] disabled:opacity-40"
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

      {/* Collapsible Completed & Released Delivery History */}
      {history.length > 0 && (
        <section className="rounded-2xl border border-[#E6E7EC] bg-white">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-3 text-xs font-medium text-[#525866] hover:text-[#0E0F12]"
          >
            <span>Completed &amp; Released ({history.length})</span>
            <span className="text-[11px]">{showHistory ? 'Hide ▲' : 'Show ▼'}</span>
          </button>

          {showHistory && (
            <ul className="divide-y divide-[#F0F1F5] border-t border-[#ECEEF2]">
              {history.map((c) => {
                const delivered = c.status === 'DELIVERED';
                const route = `${hubNames[c.hubId] ?? c.hubId} → ${shelterNames[c.shelterId] ?? c.shelterId}`;
                return (
                  <li key={c.claimId} className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[#0E0F12]">
                        {c.quantity} {itemWord(c.itemType, c.quantity, true)} · {c.volunteerId}
                      </p>
                      <p className="truncate text-[11px] text-[#646875]">
                        {route} · {fmtTime(c.updatedAt)}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        delivered ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {delivered ? 'Delivered' : 'Released'}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
