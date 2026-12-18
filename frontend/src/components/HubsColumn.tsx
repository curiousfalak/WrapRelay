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
  const canClaim = isVolunteer(role) && !busy && !!hub && !!shelter && qty > 0;

  return (
    <section className="rounded-2xl border border-[#E4E4EA] bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
      <h3 className="text-base font-semibold text-[#0E0F12]">{name}</h3>
      <p className="mt-1 text-xs tabular-nums text-[#646875]">
        <span className="font-semibold text-[#0E0F12]">{blankets?.availableQty ?? 0}</span> Blankets ·{' '}
        <span className="font-semibold text-[#0E0F12]">{jackets?.availableQty ?? 0}</span> Jackets available
      </p>

      <div className="mt-4 grid grid-cols-[1fr_1.2fr_4rem] gap-2 text-sm">
        <select
          value={itemType}
          onChange={(e) => setItemType(e.target.value as ItemType)}
          className="rounded-full border border-[#E4E4EA] bg-white px-3 py-1.5 text-xs font-medium text-[#0E0F12] focus:border-[#111217] focus:outline-none"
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
          className="rounded-full border border-[#E4E4EA] bg-white px-3 py-1.5 text-xs font-medium text-[#0E0F12] focus:border-[#111217] focus:outline-none"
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
          value={qty}
          onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
          className="rounded-full border border-[#E4E4EA] bg-white px-3 py-1.5 text-center text-xs font-medium tabular-nums text-[#0E0F12] focus:border-[#111217] focus:outline-none"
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
        className="mt-3.5 w-full rounded-full bg-[#111217] px-4 py-2.5 text-sm font-medium text-white transition enabled:hover:bg-slate-800 disabled:opacity-40"
      >
        {isVolunteer(role) ? 'Claim Bundle' : 'Switch to Volunteer to Claim'}
      </button>

      {shelter && (
        <p className="mt-2 text-center text-xs text-[#646875]">
          {shelter.shelterName} needs {shelter.unmetQty} {labelFor(itemType, shelter.unmetQty).toLowerCase()}
        </p>
      )}
    </section>
  );
}

export function HubsColumn(props: Props) {
  const hubIds = [...new Set(props.state.hubs.map((h) => h.hubId))].sort();
  return (
    <div className="space-y-3">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-[#646875]">Hubs</h2>
      {hubIds.map((id) => (
        <HubCard key={id} hubId={id} {...props} />
      ))}
    </div>
  );
}
