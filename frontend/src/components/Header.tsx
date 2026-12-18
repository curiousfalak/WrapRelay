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
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">WrapRelay</h1>
          <p className="text-xs text-slate-500">Winter donation inventory &amp; volunteer dispatch</p>
        </div>
        <span
          title={`AWS API: ${API_HOST}`}
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
            online ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
          }`}
        >
          <span className={`h-2 w-2 rounded-full ${online ? 'bg-emerald-500' : 'bg-red-500'}`} />
          {online ? 'Live on AWS' : 'API Offline'}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs font-medium text-slate-500">Act as:</span>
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
              {r === 'Shelter Alpha' ? 'Shelter Admin (Alpha)' : r}
            </button>
          ))}
        </div>
      </div>
    </header>
  );
}
