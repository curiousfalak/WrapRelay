import { ITEM_TYPES, type AppState, type ItemType, type Role } from '../types';

interface Props {
  state: AppState;
  role: Role;
  busy: boolean;
  onNeed: (shelterId: string, itemType: ItemType, newRequestedQty: number, expectedShelterVersion: number) => void;
}

export function SheltersColumn({ state, role, busy, onNeed }: Props) {
  const ids = [...new Set(state.shelters.map((s) => s.shelterId))];
  const first = (id: string) => state.shelters.find((s) => s.shelterId === id);
  ids.sort((a, b) => (first(b)?.urgency ?? 0) - (first(a)?.urgency ?? 0));

  return (
    <div className="space-y-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">2. Shelters</h2>
      {ids.map((id) => {
        const rows = state.shelters.filter((s) => s.shelterId === id);
        const editable = role === 'Shelter Alpha' && id === 'shelter-alpha';
        return (
          <section key={id} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">{first(id)?.shelterName}</h3>
              <span className="rounded-full bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700">urgency {first(id)?.urgency}/5</span>
            </div>
            <div className="mt-2 space-y-2">
              {ITEM_TYPES.map((t) => {
                const s = rows.find((r) => r.itemType === t);
                if (!s) return null;
                const covered = s.requestedQty === 0 ? 100 : ((s.allocatedQty + s.deliveredQty) / s.requestedQty) * 100;
                return (
                  <div key={t} className="rounded-lg bg-slate-50 p-2 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-slate-500">{t}</span>
                      {editable && (
                        <div className="inline-flex items-center gap-1">
                          <button
                            disabled={busy || s.requestedQty <= 0}
                            onClick={() => onNeed(id, t, s.requestedQty - 1, s.version)}
                            className="h-6 w-6 rounded border border-slate-300 bg-white leading-none disabled:opacity-40"
                            aria-label={`Decrease ${t} need`}
                          >
                            −
                          </button>
                          <button
                            disabled={busy}
                            onClick={() => onNeed(id, t, s.requestedQty + 1, s.version)}
                            className="h-6 w-6 rounded border border-slate-300 bg-white leading-none disabled:opacity-40"
                            aria-label={`Increase ${t} need`}
                          >
                            +
                          </button>
                        </div>
                      )}
                    </div>
                    <p className="font-semibold">
                      {s.unmetQty} unmet <span className="text-xs font-normal text-slate-500">of {s.requestedQty} · {s.deliveredQty} delivered</span>
                    </p>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200">
                      <div className="h-full bg-emerald-500 transition-all" style={{ width: `${Math.min(covered, 100)}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
