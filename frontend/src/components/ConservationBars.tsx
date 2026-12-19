import { ITEM_TYPES, type AppState, type Invariant } from '../types';

const SEGMENTS: Array<{ key: 'available' | 'reserved' | 'inTransit' | 'delivered'; label: string; color: string }> = [
  { key: 'available', label: 'Avail', color: 'bg-emerald-500' },
  { key: 'reserved', label: 'Res', color: 'bg-amber-400' },
  { key: 'inTransit', label: 'Transit', color: 'bg-indigo-500' },
  { key: 'delivered', label: 'Deliv', color: 'bg-slate-400' },
];

function Bar({ title, inv }: { title: string; inv: Invariant }) {
  const denom = Math.max(inv.expectedTotal, 1);
  const nonZero = SEGMENTS.filter((s) => inv[s.key] > 0);
  const caption = (nonZero.length ? nonZero : [SEGMENTS[0]!]).map((s) => `${inv[s.key]} ${s.label}`).join(' · ');

  return (
    <div className="rounded-xl border border-[#ECECF2] bg-[#FAFAFC] p-3">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#0E0F12]">
          {title} <span className="font-normal text-slate-400">·</span>{' '}
          <span className="tabular-nums">
            {inv.total}/{inv.expectedTotal}
          </span>
        </span>
        <span
          title={inv.violations.join('\n')}
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
            inv.balanced ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
          }`}
        >
          {inv.balanced ? 'Balanced' : 'Drift!'}
        </span>
      </div>
      <div className="flex h-1.5 overflow-hidden rounded-full bg-slate-200/80">
        {SEGMENTS.map((s) => (
          <div key={s.key} className={`${s.color} transition-all`} style={{ width: `${(inv[s.key] / denom) * 100}%` }} />
        ))}
      </div>
      <p className="mt-1.5 text-[11px] tabular-nums text-[#646875]">{caption}</p>
    </div>
  );
}

export function ConservationBars({ state }: { state: AppState }) {
  return (
    <div className="space-y-2.5 border-b border-[#ECECF2] p-4">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-[#646875]">Inventory Invariant</p>
      {ITEM_TYPES.map((t) => (
        <Bar key={t} title={t === 'BLANKET' ? 'Blankets' : 'Jackets'} inv={state.invariants[t]} />
      ))}
    </div>
  );
}
