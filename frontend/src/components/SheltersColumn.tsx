import { ITEM_TYPES, type AppState, type ItemType, type Role } from '../types';

interface Props {
  state: AppState;
  role: Role;
  busy: boolean;
  onNeed: (shelterId: string, itemType: ItemType, newRequestedQty: number, expectedShelterVersion: number) => void;
}

function tierFor(urgency: number) {
  if (urgency >= 5) return { label: 'Critical', dot: 'bg-rose-500', pill: 'bg-rose-50 text-rose-700' };
  if (urgency === 4) return { label: 'Urgent', dot: 'bg-amber-500', pill: 'bg-amber-50 text-amber-800' };
  return { label: 'Moderate', dot: 'bg-slate-400', pill: 'bg-slate-100 text-slate-600' };
}

export function SheltersColumn({ state, role, busy, onNeed }: Props) {
  const ids = [...new Set(state.shelters.map((s) => s.shelterId))];
  const first = (id: string) => state.shelters.find((s) => s.shelterId === id);
  ids.sort((a, b) => (first(b)?.urgency ?? 0) - (first(a)?.urgency ?? 0));

  return (
    <div className="space-y-3">
      <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#646875]">Shelters</h2>
      <section className="divide-y divide-[#ECECF2] rounded-2xl border border-[#E4E4EA] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        {ids.map((id) => {
          const b = state.shelters.find((s) => s.shelterId === id && s.itemType === 'BLANKET');
          const j = state.shelters.find((s) => s.shelterId === id && s.itemType === 'JACKET');
          const meta = first(id);
          const tier = tierFor(meta?.urgency ?? 3);
          const editable = role === 'Shelter Alpha' && id === 'shelter-alpha';

          const totalReq = (b?.requestedQty ?? 0) + (j?.requestedQty ?? 0);
          const totalCovered = (b?.allocatedQty ?? 0) + (b?.deliveredQty ?? 0) + (j?.allocatedQty ?? 0) + (j?.deliveredQty ?? 0);
          const pct = totalReq === 0 ? 100 : Math.min((totalCovered / totalReq) * 100, 100);

          return (
            <div key={id} className="p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-[#0E0F12]">{meta?.shelterName}</h3>
                  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${tier.pill}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${tier.dot}`} />
                    {tier.label}
                  </span>
                </div>
                <span className="text-xs font-medium tabular-nums text-[#646875]">{Math.round(pct)}%</span>
              </div>

              <p className="mt-1.5 text-xs tabular-nums text-[#646875]">
                <span className="font-medium text-[#0E0F12]">{b?.unmetQty ?? 0}</span> blankets ·{' '}
                <span className="font-medium text-[#0E0F12]">{j?.unmetQty ?? 0}</span> jackets needed
              </p>

              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full bg-[#111217] transition-all" style={{ width: `${pct}%` }} />
              </div>

              {editable && (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-[#F1F1F5] pt-3">
                  {ITEM_TYPES.map((t) => {
                    const s = t === 'BLANKET' ? b : j;
                    if (!s) return null;
                    return (
                      <div key={t} className="inline-flex items-center gap-1.5 rounded-full border border-[#E4E4EA] bg-[#FAFAFC] px-2.5 py-1 text-xs">
                        <span className="font-medium text-[#0E0F12]">{t === 'BLANKET' ? 'Blankets' : 'Jackets'}:</span>
                        <span className="tabular-nums text-[#646875]">{s.requestedQty}</span>
                        <button
                          disabled={busy || s.requestedQty <= 0}
                          onClick={() => onNeed(id, t, s.requestedQty - 1, s.version)}
                          className="ml-1 h-5 w-5 rounded-full border border-[#E4E4EA] bg-white text-[#0E0F12] hover:bg-slate-100 leading-none disabled:opacity-40"
                          aria-label={`Decrease ${t} need`}
                        >
                          −
                        </button>
                        <button
                          disabled={busy}
                          onClick={() => onNeed(id, t, s.requestedQty + 1, s.version)}
                          className="h-5 w-5 rounded-full border border-[#E4E4EA] bg-white text-[#0E0F12] hover:bg-slate-100 leading-none disabled:opacity-40"
                          aria-label={`Increase ${t} need`}
                        >
                          +
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
}
