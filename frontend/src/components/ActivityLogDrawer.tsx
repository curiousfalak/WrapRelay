import type { ActivityEntry } from '../types';

interface Props {
  open: boolean;
  entries: ActivityEntry[];
  onClose: () => void;
  onClear: () => void;
}

const badgeStyle = (entry: ActivityEntry) => {
  if (entry.replayed) return 'bg-sky-50 text-sky-700 border-sky-200';
  if (entry.tone === 'ok') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (entry.tone === 'warn') return 'bg-amber-50 text-amber-800 border-amber-200';
  if (entry.tone === 'err') return 'bg-rose-50 text-rose-700 border-rose-200';
  return 'bg-slate-100 text-slate-700 border-slate-200';
};

export function ActivityLogDrawer({ open, entries, onClose, onClear }: Props) {
  if (!open) return null;

  return (
    <div
      className="absolute inset-0 z-20 flex flex-col bg-white"
      role="dialog"
      aria-label="Live logs"
    >
      <div className="flex items-center justify-between border-b border-[#E6E7EC] px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-[#0E0F12]">Live Logs</h2>
          <p className="text-[11px] text-[#646875]">Backend responses, conflict checks, and replays</p>
        </div>
        <div className="flex items-center gap-3">
          {entries.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="text-xs font-medium text-[#646875] hover:text-[#0E0F12]"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="grid h-7 w-7 place-items-center rounded-full border border-[#E4E6EB] text-sm text-[#525866] hover:bg-[#F7F8FA] hover:text-[#0E0F12]"
            aria-label="Close logs"
          >
            ×
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3.5">
        {entries.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#DFE1E7] bg-[#F8F9FA] px-4 py-8 text-center text-xs text-[#646875]">
            Click any test button below to inspect live AWS Lambda + DynamoDB responses.
          </div>
        ) : (
          <ul className="space-y-2">
            {entries.map((entry) => (
              <li key={entry.id} className="rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#0E0F12]">{entry.title}</span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {entry.status !== undefined && (
                      <span className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${badgeStyle(entry)}`}>
                        {entry.status}
                        {entry.replayed ? ' · replayed' : ''}
                      </span>
                    )}
                    {entry.ms !== undefined && (
                      <span className="font-mono text-[10px] tabular-nums text-[#646875]">{entry.ms}ms</span>
                    )}
                  </div>
                </div>
                {entry.detail && (
                  <p className="mt-1 whitespace-pre-line font-mono text-[11px] leading-relaxed text-[#525866]">
                    {entry.detail}
                  </p>
                )}
                <p className="mt-1 text-[10px] tabular-nums text-[#8B909E]">{entry.time}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
