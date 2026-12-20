import { useState } from 'react';
import { API_HOST } from '../api';
import { computeHubInventoryTotals } from '../lib/inventory';
import { ROLES, type AppState, type Role } from '../types';

interface Props {
  state: AppState;
  role: Role;
  onRole: (role: Role) => void;
  onOpenManage: () => void;
  online: boolean;
}

export function Header({ state, role, onRole, onOpenManage, online }: Props) {
  const [showBreakdown, setShowBreakdown] = useState(false);
  const hubTotals = computeHubInventoryTotals(state.hubs);
  const blankets = state.invariants.BLANKET;
  const jackets = state.invariants.JACKET;
  const allBalanced = blankets.balanced && jackets.balanced;

  return (
    <header className="relative flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#E6E7EC] bg-white px-4 py-2.5 sm:px-5">
      {/* Left: Logo + WrapRelay + Live */}
      <div className="flex items-center gap-2.5">
        <div
          className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#111217] text-white"
          aria-hidden="true"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M7 7l10 10" />
            <path d="M17 7L7 17" />
            <path d="M12 3l9 9-9 9-9-9 9-9z" />
          </svg>
        </div>
        <h1 className="text-base font-semibold tracking-tight text-[#0E0F12]">WrapRelay</h1>
        <span
          title={`Connected API: ${API_HOST}`}
          className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${
            online ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
          }`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${online ? 'bg-emerald-500' : 'bg-rose-500'}`} />
          {online ? 'Live' : 'Offline'}
        </span>
      </div>

      {/* Center: Dynamic hub inventory totals summed across all hubs + conservation status */}
      <div className="relative hidden xl:block">
        <button
          type="button"
          onClick={() => setShowBreakdown((v) => !v)}
          className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
            allBalanced
              ? 'border-[#E4E6EB] bg-[#FAFBFD] text-[#0E0F12] hover:bg-[#F3F4F6]'
              : 'border-rose-300 bg-rose-50 text-rose-800'
          }`}
          title="Live inventory across all hubs — click for full breakdown"
        >
          <span
            className={`grid h-4 w-4 place-items-center rounded-full text-[10px] font-bold ${
              allBalanced ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-100 text-rose-700'
            }`}
          >
            {allBalanced ? '✓' : '!'}
          </span>
          <span>
            {allBalanced ? 'Hub Stock' : 'Stock mismatch'} ·{' '}
            <span className="tabular-nums font-semibold">{hubTotals.BLANKET} Blankets</span> ·{' '}
            <span className="tabular-nums font-semibold">{hubTotals.JACKET} Jackets</span>
          </span>
        </button>

        {showBreakdown && (
          <div className="absolute left-1/2 top-full z-[600] mt-2 w-72 -translate-x-1/2 rounded-2xl border border-[#E4E6EB] bg-white p-3.5 text-xs shadow-lg">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-semibold text-[#0E0F12]">Where every item is right now</span>
              <button
                type="button"
                onClick={() => setShowBreakdown(false)}
                className="text-[#646875] hover:text-[#0E0F12]"
                aria-label="Close stock breakdown"
              >
                ×
              </button>
            </div>
            <div className="space-y-2 tabular-nums text-[#525866]">
              <div>
                <p className="font-medium text-[#0E0F12]">
                  Blankets ({hubTotals.BLANKET} at hubs · {blankets.total} total)
                </p>
                <p className="text-[11px]">
                  {hubTotals.BLANKET} at hubs · {blankets.reserved} reserved · {blankets.inTransit} in transit ·{' '}
                  {blankets.delivered} delivered
                </p>
              </div>
              <div className="border-t border-[#F0F1F5] pt-2">
                <p className="font-medium text-[#0E0F12]">
                  Jackets ({hubTotals.JACKET} at hubs · {jackets.total} total)
                </p>
                <p className="text-[11px]">
                  {hubTotals.JACKET} at hubs · {jackets.reserved} reserved · {jackets.inTransit} in transit ·{' '}
                  {jackets.delivered} delivered
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Right: + Manage + ACT AS role switcher */}
      <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
        <button
          type="button"
          onClick={onOpenManage}
          className="inline-flex h-8 items-center gap-1 rounded-full border border-[#E4E6EB] bg-white px-3 text-xs font-medium text-[#0E0F12] transition hover:bg-[#F7F8FA]"
          title="Add or remove hub stock, or register a new hub or shelter"
        >
          <span>+ Manage</span>
        </button>

        <div
          className="inline-flex min-w-0 max-w-full items-center gap-1 overflow-x-auto rounded-full border border-[#E6E7EC] bg-[#F4F5F7] p-1"
          role="tablist"
          aria-label="Act as role"
        >
          <span className="hidden pl-2.5 pr-1 text-[10px] font-semibold uppercase tracking-wider text-[#646875] sm:inline">
            Act As
          </span>
          {ROLES.map((r) => {
            const active = r === role;
            const isAdmin = r === 'Shelter Alpha';
            return (
              <button
                key={r}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onRole(r)}
                className={`whitespace-nowrap rounded-full px-3 py-1 text-center transition ${
                  active
                    ? 'bg-[#111217] text-white shadow-xs'
                    : 'text-[#525866] hover:text-[#0E0F12]'
                }`}
              >
                {isAdmin ? (
                  <span className="text-xs font-medium">Shelter Alpha · Admin</span>
                ) : (
                  <span className="flex flex-col leading-tight">
                    <span className="text-xs font-medium">{r}</span>
                    <span className={`text-[10px] ${active ? 'text-slate-300' : 'text-[#7A808E]'}`}>Volunteer</span>
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
}
