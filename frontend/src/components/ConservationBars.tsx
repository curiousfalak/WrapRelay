import { ITEM_TYPES, type AppState, type Invariant } from '../types';

const SEGMENTS: Array<{ key: 'available' | 'reserved' | 'inTransit' | 'delivered'; label: string; color: string }> = [
  { key: 'available', label: 'Avail', color: 'bg-emerald-500' },
  { key: 'reserved', label: 'Res', color: 'bg-amber-400' },
  { key: 'inTransit', label: 'In-Transit', color: 'bg-sky-500' },
  { key: 'delivered', label: 'Deliv', color: 'bg-violet-500' },
];

function Bar({ title, inv }: { title: string; inv: Invariant }) {
  const denom = Math.max(inv.expectedTotal, 1);
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-semibold tracking-wide text-slate-700">{title}</h2>
        <span
          title={inv.violations.join('\n')}
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
            inv.balanced ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'
          }`}
        >
          {inv.balanced ? 'Balanced' : 'Unbalanced'}
        </span>
      </div>
      <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
        {SEGMENTS.map((s) => (
          <div key={s.key} className={`${s.color} transition-all`} style={{ width: `${(inv[s.key] / denom) * 100}%` }} />
        ))}
      </div>
      <p className="mt-2 text-xs text-slate-600">
        Total {inv.total} = {SEGMENTS.map((s) => `${s.label} ${inv[s.key]}`).join(' + ')}
      </p>
    </div>
  );
}

export function ConservationBars({ state }: { state: AppState }) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {ITEM_TYPES.map((t) => (
        <Bar key={t} title={`${t}S`} inv={state.invariants[t]} />
      ))}
    </div>
  );
}
