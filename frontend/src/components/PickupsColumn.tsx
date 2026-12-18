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

const fmt = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function Btn({ children, onClick, disabled, tone = 'dark' }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; tone?: 'dark' | 'light' | 'amber' }) {
  const tones = {
    dark: 'bg-slate-900 text-white enabled:hover:bg-slate-700',
    light: 'border border-slate-300 bg-white text-slate-700 enabled:hover:bg-slate-100',
    amber: 'bg-amber-600 text-white enabled:hover:bg-amber-500',
  };
  return (
    <button disabled={disabled} onClick={onClick} className={`rounded-md px-3 py-1.5 text-xs font-medium transition disabled:opacity-40 ${tones[tone]}`}>
      {children}
    </button>
  );
}

export function PickupsColumn({ claims, shelterNames, hubNames, role, nowSec, busy, onStatus, onReroute }: Props) {
  const active = claims.filter((c) => ACTIVE.has(c.status)).sort((a, b) => b.updatedAt - a.updatedAt);

  return (
    <div className="space-y-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">3. Active Pickups</h2>
      {active.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">No active pickups. Claim a bundle from a hub.</p>}

      {active.map((c) => {
        const owner = c.volunteerId === role;
        const volunteer = isVolunteer(role);
        const left = c.claimExpiresAt - nowSec;
        const expired = c.status === 'RESERVED' && left <= 0;
        const route = `${hubNames[c.hubId] ?? c.hubId} → ${shelterNames[c.shelterId] ?? c.shelterId}`;

        if (c.status === 'REROUTE_REQUIRED') {
          const target = c.suggestedShelterId ? (shelterNames[c.suggestedShelterId] ?? c.suggestedShelterId) : null;
          return (
            <section key={c.claimId} className="rounded-xl border border-amber-300 bg-amber-50 p-4">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-amber-900">Reroute Needed</h3>
                <span className="text-xs text-amber-800">{c.volunteerId}</span>
              </div>
              <p className="mt-1 text-sm text-amber-900">
                {c.quantity} {c.itemType.toLowerCase()}{c.quantity === 1 ? '' : 's'} · {route}
              </p>
              <p className="mt-1 text-sm text-amber-900">
                {c.excessQty} no longer needed there.{' '}
                {target ? `Closest open need: ${target}${c.suggestedDistanceKm != null ? ` (${c.suggestedDistanceKm.toFixed(1)} km)` : ''}.` : 'No shelter has an open need.'}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {target && (
                  <Btn tone="amber" disabled={!owner || busy} onClick={() => onReroute(c)}>
                    Reroute {c.excessQty} to {target}
                  </Btn>
                )}
                <Btn tone="light" disabled={!owner || busy} onClick={() => onStatus(c, 'RETURN_EXCESS')}>
                  Return to Hub
                </Btn>
              </div>
            </section>
          );
        }

        return (
          <section key={c.claimId} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">
                {c.quantity} {c.itemType.toLowerCase()}{c.quantity === 1 ? '' : 's'}
              </h3>
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${c.status === 'RESERVED' ? 'bg-amber-100 text-amber-800' : 'bg-sky-100 text-sky-800'}`}>
                {c.status === 'RESERVED' ? 'Reserved' : 'In transit'}
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-600">{route}</p>
            <p className="text-xs text-slate-500">{c.volunteerId}</p>
            {c.status === 'RESERVED' && (
              <p className={`mt-1 text-sm font-medium tabular-nums ${expired ? 'text-red-600' : 'text-slate-700'}`}>
                {expired ? 'Lease expired' : `Lease ${fmt(left)}`}
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {c.status === 'RESERVED' && (
                <>
                  <Btn disabled={!owner || expired || busy} onClick={() => onStatus(c, 'IN_TRANSIT')}>
                    Picked Up
                  </Btn>
                  <Btn tone="light" disabled={!volunteer || (!owner && !expired) || busy} onClick={() => onStatus(c, 'RELEASED')}>
                    Release
                  </Btn>
                </>
              )}
              {c.status === 'IN_TRANSIT' && (
                <Btn disabled={!owner || busy} onClick={() => onStatus(c, 'DELIVERED')}>
                  Mark Delivered
                </Btn>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
