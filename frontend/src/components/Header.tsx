import { API_HOST } from '../api';
import { ROLES, type Role } from '../types';

interface Props {
  role: Role;
  onRole: (role: Role) => void;
  online: boolean;
}

export function Header({ role, onRole, online }: Props) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-bold tracking-tight">WrapRelay</h1>
        <span className={`h-2.5 w-2.5 rounded-full ${online ? 'bg-emerald-500' : 'bg-red-500'}`} title={online ? 'Live' : 'API unreachable'} />
        <span className="hidden font-mono text-xs text-slate-400 sm:inline" title="Backend API host">
          {API_HOST}
        </span>
      </div>
      <div className="inline-flex rounded-lg border border-slate-300 bg-white p-1" role="tablist" aria-label="Role">
        {ROLES.map((r) => (
          <button
            key={r}
            role="tab"
            aria-selected={r === role}
            onClick={() => onRole(r)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
              r === role ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {r}
          </button>
        ))}
      </div>
    </header>
  );
}
