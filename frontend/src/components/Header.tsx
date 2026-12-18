import { API_HOST } from '../api';
import { ROLES, type Role } from '../types';

interface Props {
  role: Role;
  onRole: (role: Role) => void;
  online: boolean;
}

export function Header({ role, onRole, online }: Props) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E4E4EA] bg-white px-5 py-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
      <div className="flex items-center gap-3">
        <div
          className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-[#E4E4EA] bg-[#FAFAFC] text-[#111217]"
          aria-hidden="true"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M7 7l10 10" />
            <path d="M17 7L7 17" />
            <path d="M12 3l9 9-9 9-9-9 9-9z" />
          </svg>
        </div>
        <div className="leading-tight">
          <div className="flex items-center gap-2">
            <h1 className="text-base font-semibold tracking-tight text-[#0E0F12] sm:text-lg">WrapRelay</h1>
            <span
              title={`AWS API: ${API_HOST}`}
              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                online ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${online ? 'bg-emerald-500' : 'bg-rose-500'}`} />
              {online ? 'Live' : 'Offline'}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#646875]">Winter Donation Inventory &amp; Volunteer Dispatch</p>
        </div>
      </div>

      <div className="flex items-center gap-2.5">
        <span className="text-xs font-medium text-[#646875]">Act as:</span>
        <div className="inline-flex rounded-full border border-[#E4E4EA] bg-[#F7F7F9] p-0.5" role="tablist" aria-label="Role">
          {ROLES.map((r) => (
            <button
              key={r}
              role="tab"
              aria-selected={r === role}
              onClick={() => onRole(r)}
              className={`rounded-full px-3.5 py-1 text-xs font-medium transition ${
                r === role ? 'bg-[#111217] text-white shadow-xs' : 'text-[#646875] hover:text-[#0E0F12]'
              }`}
            >
              {r === 'Shelter Alpha' ? 'Shelter Admin' : r}
            </button>
          ))}
        </div>
      </div>
    </header>
  );
}
