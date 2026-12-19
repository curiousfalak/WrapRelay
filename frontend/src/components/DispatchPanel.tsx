import { useEffect, useState } from 'react';
import type { ClaimBody } from '../api';
import { ITEM_TYPES, isVolunteer, type AppState, type ItemType, type Role } from '../types';

interface Props {
  state: AppState;
  role: Role;
  busy: boolean;
  onClaim: (body: ClaimBody) => void;
}

function HubDispatchCard({
  hubId,
  defaultShelterIdx,
  defaultQty,
  state,
  role,
  busy,
  onClaim,
}: Props & { hubId: string; defaultShelterIdx: number; defaultQty: number }) {
  const rows = state.hubs.filter((h) => h.hubId === hubId);
  const name = rows[0]?.hubName ?? hubId;
  const blankets = rows.find((h) => h.itemType === 'BLANKET');
  const jackets = rows.find((h) => h.itemType === 'JACKET');

  const shelterIds = [...new Set(state.shelters.map((s) => s.shelterId))];
  const sheltersMeta = shelterIds
    .map((id) => {
      const b = state.shelters.find((s) => s.shelterId === id && s.itemType === 'BLANKET');
      const j = state.shelters.find((s) => s.shelterId === id && s.itemType === 'JACKET');
      const base = b ?? j;
      return {
        shelterId: id,
        shelterName: base?.shelterName ?? id,
        urgency: base?.urgency ?? 3,
        unmetB: b?.unmetQty ?? 0,
        unmetJ: j?.unmetQty ?? 0,
      };
    })
    .sort((a, b) => b.urgency - a.urgency);

  const [itemType, setItemType] = useState<ItemType>('BLANKET');
  const [shelterId, setShelterId] = useState(
    sheltersMeta[defaultShelterIdx]?.shelterId ?? sheltersMeta[0]?.shelterId ?? '',
  );
  const [qty, setQty] = useState(defaultQty);

  const hub = rows.find((h) => h.itemType === itemType);
  const shelter = state.shelters.find((s) => s.shelterId === shelterId && s.itemType === itemType);

  const unmet = shelter?.unmetQty ?? 0;
  const avail = hub?.availableQty ?? 0;
  const maxClaimable = Math.min(unmet, avail);
  const volunteer = isVolunteer(role);

  useEffect(() => {
    if (maxClaimable > 0 && qty > maxClaimable) {
      setQty(maxClaimable);
    }
  }, [maxClaimable, qty]);

  const canClaim = volunteer && !busy && !!hub && !!shelter && maxClaimable > 0 && qty >= 1 && qty <= maxClaimable;

  const ctaLabel = !volunteer
    ? 'Switch to Volunteer to Claim'
    : unmet <= 0
      ? 'Shelter Need Met'
      : avail <= 0
        ? 'Hub Out of Stock'
        : qty > maxClaimable
          ? `Max ${maxClaimable} Claimable`
          : 'Claim Bundle';

  return (
    <section className="rounded-2xl border border-[#E6E7EC] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div>
        <h3 className="text-sm font-semibold text-[#0E0F12]">{name}</h3>
        <p className="mt-0.5 text-xs tabular-nums text-[#646875]">
          {blankets?.availableQty ?? 0} Blankets · {jackets?.availableQty ?? 0} Jackets Available
        </p>
      </div>

      <div className="mt-3.5 space-y-2.5">
        <div className="grid grid-cols-[80px_minmax(0,1fr)] items-center gap-2">
          <label className="text-xs font-medium text-[#525866]">Item</label>
          <select
            value={itemType}
            onChange={(e) => setItemType(e.target.value as ItemType)}
            className="h-9 w-full rounded-lg border border-[#E4E6EB] bg-white px-2.5 text-xs font-medium text-[#0E0F12] focus:border-[#111217] focus:outline-none"
          >
            {ITEM_TYPES.map((t) => (
              <option key={t} value={t}>
                {t === 'BLANKET' ? 'Blanket' : 'Jacket'}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-[80px_minmax(0,1fr)] items-center gap-2">
          <label className="text-xs font-medium text-[#525866]">Deliver To</label>
          <select
            value={shelterId}
            onChange={(e) => setShelterId(e.target.value)}
            className="h-9 w-full rounded-lg border border-[#E4E6EB] bg-white px-2.5 text-xs font-medium text-[#0E0F12] focus:border-[#111217] focus:outline-none"
          >
            {sheltersMeta.map((s) => (
              <option key={s.shelterId} value={s.shelterId}>
                {s.shelterName} · Needs {s.unmetB}B {s.unmetJ}J
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-[80px_minmax(0,1fr)] items-center gap-2">
          <label className="text-xs font-medium text-[#525866]">Quantity</label>
          <input
            type="number"
            min={1}
            max={Math.max(1, maxClaimable)}
            value={qty}
            onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
            className="h-9 w-full rounded-lg border border-[#E4E6EB] bg-white px-2.5 text-xs font-medium tabular-nums text-[#0E0F12] focus:border-[#111217] focus:outline-none"
          />
        </div>
      </div>

      <button
        type="button"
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
        className="mt-4 h-9 w-full rounded-lg bg-[#111217] px-4 text-xs font-semibold text-white transition enabled:hover:bg-[#1E2028] disabled:cursor-not-allowed disabled:opacity-40"
      >
        {ctaLabel}
      </button>
    </section>
  );
}

export function DispatchPanel(props: Props) {
  const hubIds = [...new Set(props.state.hubs.map((h) => h.hubId))].sort();
  return (
    <div className="space-y-3.5">
      {hubIds.map((id, idx) => (
        <HubDispatchCard
          key={id}
          hubId={id}
          defaultShelterIdx={idx}
          defaultQty={idx === 0 ? 4 : 2}
          {...props}
        />
      ))}
    </div>
  );
}
