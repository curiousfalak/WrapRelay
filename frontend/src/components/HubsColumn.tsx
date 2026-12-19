import { useState } from 'react';
import type { ClaimBody } from '../api';
import { ITEM_TYPES, isVolunteer, type AppState, type ItemType, type Role } from '../types';

interface Props {
  state: AppState;
  role: Role;
  busy: boolean;
  onClaim: (body: ClaimBody) => void;
}

const labelFor = (t: ItemType, qty = 2) => {
  const base = t === 'BLANKET' ? 'Blanket' : 'Jacket';
  return qty === 1 ? base : `${base}s`;
};

function HubCard({ hubId, state, role, busy, onClaim }: Props & { hubId: string }) {
  const rows = state.hubs.filter((h) => h.hubId === hubId);
  const name = rows[0]?.hubName ?? hubId;
  const shelters = [...new Map(state.shelters.map((s) => [s.shelterId, s])).values()].sort((a, b) => b.urgency - a.urgency);
  const [itemType, setItemType] = useState<ItemType>('BLANKET');
  const [shelterId, setShelterId] = useState(shelters[0]?.shelterId ?? '');
  const [qty, setQty] = useState(1);

  const blankets = rows.find((h) => h.itemType === 'BLANKET');
  const jackets = rows.find((h) => h.itemType === 'JACKET');
  const hub = rows.find((h) => h.itemType === itemType);
  const shelter = state.shelters.find((s) => s.shelterId === shelterId && s.itemType === itemType);
  const unmet = shelter?.unmetQty ?? 0;
  const avail = hub?.availableQty ?? 0;
  const maxClaimable = Math.min(unmet, avail);
  const canClaim = isVolunteer(role) && !busy && maxClaimable > 0 && qty > 0 && qty <= maxClaimable;
  const claimLabel = !isVolunteer(role)
    ? 'Switch to Volunteer to Claim'
    : unmet <= 0
      ? 'Shelter Need Met'
      : avail <= 0
        ? 'Hub Out of Stock'
        : qty > maxClaimable
          ? `Max ${maxClaimable} Claimable`
          : `Claim Bundle for ${role}`;

  return (
    <section className="rounded-2xl border border-[#E4E4EA] bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-[#0E0F12]">{name}</h3>
        <p className="text-xs tabular-nums text-[#646875]">
          <span className="font-semibold text-[#0E0F12]">{blankets?.availableQty ?? 0}</span> blankets ·{' '}
          <span className="font-semibold text-[#0E0F12]">{jackets?.availableQty ?? 0}</span> jackets
        </p>
      </div>

      <div className="mt-3.5 grid grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_3.75rem] gap-2">
        <select
          value={itemType}
          onChange={(e) => setItemType(e.target.value as ItemType)}
          className="h-9 rounded-full border border-[#E4E4EA] bg-white px-3 text-xs font-medium text-[#0E0F12] focus:border-[#111217] focus:outline-none"
        >
          {ITEM_TYPES.map((t) => (
            <option key={t} value={t}>
              {labelFor(t, 1)}
            </option>
          ))}
        </select>
        <select
          value={shelterId}
          onChange={(e) => setShelterId(e.target.value)}
          className="h-9 rounded-full border border-[#E4E4EA] bg-white px-3 text-xs font-medium text-[#0E0F12] focus:border-[#111217] focus:outline-none"
        >
          {shelters.map((s) => (
            <option key={s.shelterId} value={s.shelterId}>
              {s.shelterName}
            </option>
          ))}
        </select>
        <input
          type="number"
          min={1}
          max={Math.max(1, maxClaimable)}
          value={qty}
          onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
          className="h-9 rounded-full border border-[#E4E4EA] bg-white px-2 text-center text-xs font-medium tabular-nums text-[#0E0F12] focus:border-[#111217] focus:outline-none"
        />
      </div>

      <button
        disabled={!canClaim}
        onClick={() =>
          hub &&
          shelter &&
          onClaim({
            hubId,
            shelterId,
            itemType,
            volunteerId: role,
            qty,
            expectedHubVersion: hub.version,
            expectedShelterVersion: shelter.version,
          })
        }
        className="mt-3 w-full rounded-full bg-[#111217] px-4 py-2 text-xs font-medium text-white transition enabled:hover:bg-slate-800 disabled:opacity-40"
      >
        {claimLabel}
      </button>

      {shelter && (
        <p className="mt-2 text-center text-[11px] text-[#646875]">
          {shelter.shelterName} still needs {shelter.unmetQty} {labelFor(itemType, shelter.unmetQty).toLowerCase()}
        </p>
      )}
    </section>
  );
}

export function HubsColumn(props: Props) {
  const hubIds = [...new Set(props.state.hubs.map((h) => h.hubId))].sort();
  return (
    <div className="space-y-3">
      <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#646875]">Hubs</h2>
      {hubIds.map((id) => (
        <HubCard key={id} hubId={id} {...props} />
      ))}
    </div>
  );
}
