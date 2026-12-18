import { useState } from 'react';
import type { ClaimBody } from '../api';
import { ITEM_TYPES, isVolunteer, type AppState, type ItemType, type Role } from '../types';

interface Props {
  state: AppState;
  role: Role;
  busy: boolean;
  onClaim: (body: ClaimBody) => void;
}

function HubCard({ hubId, state, role, busy, onClaim }: Props & { hubId: string }) {
  const rows = state.hubs.filter((h) => h.hubId === hubId);
  const name = rows[0]?.hubName ?? hubId;
  const shelters = [...new Map(state.shelters.map((s) => [s.shelterId, s])).values()].sort((a, b) => b.urgency - a.urgency);
  const [itemType, setItemType] = useState<ItemType>('BLANKET');
  const [shelterId, setShelterId] = useState(shelters[0]?.shelterId ?? '');
  const [qty, setQty] = useState(1);

  const hub = rows.find((h) => h.itemType === itemType);
  const shelter = state.shelters.find((s) => s.shelterId === shelterId && s.itemType === itemType);
  const canClaim = isVolunteer(role) && !busy && !!hub && !!shelter && qty > 0;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="font-semibold">{name}</h3>
      <dl className="mt-2 grid grid-cols-2 gap-2 text-sm">
        {ITEM_TYPES.map((t) => {
          const h = rows.find((r) => r.itemType === t);
          return (
            <div key={t} className="rounded-lg bg-slate-50 p-2">
              <dt className="text-xs text-slate-500">{t}</dt>
              <dd className="font-semibold">
                {h?.availableQty ?? 0} <span className="text-xs font-normal text-slate-500">available · {h?.reservedQty ?? 0} reserved</span>
              </dd>
            </div>
          );
        })}
      </dl>

      <div className="mt-3 grid grid-cols-[1fr_1fr_4.5rem] gap-2 text-sm">
        <select value={itemType} onChange={(e) => setItemType(e.target.value as ItemType)} className="rounded-md border border-slate-300 px-2 py-1.5">
          {ITEM_TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select value={shelterId} onChange={(e) => setShelterId(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1.5">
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
          className="rounded-md border border-slate-300 px-2 py-1.5"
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
        className="mt-3 w-full rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white transition enabled:hover:bg-slate-700 disabled:opacity-40"
      >
        {isVolunteer(role) ? `Claim for ${role}` : 'Switch to a volunteer to claim'}
      </button>
      {shelter && <p className="mt-1.5 text-xs text-slate-500">Shelter still needs {shelter.unmetQty} {itemType.toLowerCase()}s</p>}
    </section>
  );
}

export function HubsColumn(props: Props) {
  const hubIds = [...new Set(props.state.hubs.map((h) => h.hubId))].sort();
  return (
    <div className="space-y-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">1. Collection Hubs</h2>
      {hubIds.map((id) => (
        <HubCard key={id} hubId={id} {...props} />
      ))}
    </div>
  );
}
