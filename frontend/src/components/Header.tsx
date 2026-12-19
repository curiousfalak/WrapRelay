import { API_HOST } from '../api';
import { ROLES, type Role } from '../types';

interface Props {
  role: Role;
  onRole: (role: Role) => void;
  online: boolean;
}

const ROLE_META: Record<Role, { label: string; sub: string }> = {
  Aarav: { label: 'Aarav', sub: 'Volunteer' },
  Meera: { label: 'Meera', sub: 'Volunteer' },
  'Shelter Alpha': { label: 'Shelter Admin', sub: 'Shelter Alpha' },
};

export function Header({ role, onRole, online }: Props) {
  return (
    <div className="space-y-4 border-b border-[#ECECF2] p-4">
      <div className="flex items-center gap-3">
        <div
          className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#111217] text-white shadow-xs"
          aria-hidden="true"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M7 7l10 10" />
            <path d="M17 7L7 17" />
            <path d="M12 3l9 9-9 9-9-9 9-9z" />
          </svg>
        </div>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="flex items-center gap-2">
            <h1 className="text-base font-semibold tracking-tight text-[#0E0F12]">WrapRelay</h1>
            <span
              title={`AWS API: ${API_HOST}`}
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                online ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${online ? 'bg-emerald-500' : 'bg-rose-500'}`} />
              {online ? 'Live' : 'Offline'}
            </span>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-[#646875]">Winter Dispatch · AWS Serverless</p>
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#646875]">Act as</p>
        <div className="grid grid-cols-3 gap-1 rounded-xl border border-[#E4E4EA] bg-[#F7F7F9] p-1" role="tablist" aria-label="Role">
          {ROLES.map((r) => {
            const active = r === role;
            const meta = ROLE_META[r];
            return (
              <button
                key={r}
                role="tab"
                aria-selected={active}
                onClick={() => onRole(r)}
                className={`rounded-lg px-2 py-1.5 text-center transition ${
                  active ? 'bg-[#111217] text-white shadow-xs' : 'text-[#646875] hover:bg-white/70 hover:text-[#0E0F12]'
                }`}
              >
                <div className="truncate text-[11px] font-semibold leading-tight">{meta.label}</div>
                <div className={`truncate text-[9px] leading-tight ${active ? 'text-slate-300' : 'text-slate-400'}`}>
                  {meta.sub}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
