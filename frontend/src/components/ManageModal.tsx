import { useEffect, useState } from 'react';
import type { CreateHubBody, CreateShelterBody, IntakeBody } from '../coordinatorApi';
import { getHubAvailableQty, getHubStock } from '../lib/inventory';
import { ITEM_TYPES, type AppState, type ItemType } from '../types';

interface Props {
  open: boolean;
  state: AppState;
  busy: boolean;
  onClose: () => void;
  onIntake: (hubId: string, body: IntakeBody) => Promise<void>;
  onCreateHub: (body: CreateHubBody) => Promise<void>;
  onCreateShelter: (body: CreateShelterBody) => Promise<void>;
}

type ModalTab = 'intake' | 'hub' | 'shelter';
type StockAction = 'ADD' | 'REMOVE';

export function ManageModal({ open, state, busy, onClose, onIntake, onCreateHub, onCreateShelter }: Props) {
  const hubIds = [...new Set(state.hubs.map((h) => h.hubId))].sort();
  const hubLabel = (id: string) => state.hubs.find((h) => h.hubId === id)?.hubName ?? id;

  const [tab, setTab] = useState<ModalTab>('intake');

  // Hub stock adjust form (Add / Remove)
  const [hubId, setHubId] = useState(hubIds[0] ?? 'hub-north');
  const [action, setAction] = useState<StockAction>('ADD');
  const [itemType, setItemType] = useState<ItemType>('BLANKET');
  const [intakeQty, setIntakeQty] = useState(5);

  useEffect(() => {
    if (hubIds.length > 0 && !hubIds.includes(hubId)) {
      setHubId(hubIds[0]!);
    }
  }, [hubIds, hubId]);

  // New Hub form
  const [hubName, setHubName] = useState('');
  const [hubLat, setHubLat] = useState('28.6910');
  const [hubLng, setHubLng] = useState('77.4380');
  const [hubBlankets, setHubBlankets] = useState(6);
  const [hubJackets, setHubJackets] = useState(4);

  // New Shelter form
  const [shelterName, setShelterName] = useState('');
  const [shelterLat, setShelterLat] = useState('28.6540');
  const [shelterLng, setShelterLng] = useState('77.4210');
  const [urgency, setUrgency] = useState(4);
  const [shelterBlankets, setShelterBlankets] = useState(8);
  const [shelterJackets, setShelterJackets] = useState(4);

  if (!open) return null;

  const selectedStock = getHubStock(state.hubs, hubId);
  const availableForItem = getHubAvailableQty(state.hubs, hubId, itemType);
  const exceedsStock = action === 'REMOVE' && intakeQty > availableForItem;
  const itemLabel = itemType === 'BLANKET' ? 'Blankets' : 'Jackets';

  return (
    <div
      className="fixed inset-0 z-[800] grid place-items-center bg-black/35 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Manage hub stock, hubs, and shelters"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E6E7EC] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#E6E7EC] px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-[#0E0F12]">Coordinator Controls</h2>
            <p className="text-[11px] text-[#646875]">Adjust hub inventory or register new hubs and shelters</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-7 w-7 place-items-center rounded-full border border-[#E4E6EB] text-sm text-[#525866] hover:bg-[#F7F8FA]"
            aria-label="Close modal"
          >
            ×
          </button>
        </div>

        {/* Tabs */}
        <div className="border-b border-[#E6E7EC] px-5 py-2.5">
          <div className="grid grid-cols-3 rounded-xl bg-[#F4F5F7] p-1">
            {(
              [
                { id: 'intake', label: 'Hub Stock' },
                { id: 'hub', label: 'New Hub' },
                { id: 'shelter', label: 'New Shelter' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`rounded-lg py-1.5 text-xs font-medium transition ${
                  tab === t.id ? 'bg-[#111217] text-white shadow-xs' : 'text-[#525866] hover:text-[#0E0F12]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-5">
          {tab === 'intake' && (
            <form
              className="space-y-3.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (exceedsStock || intakeQty < 1) return;
                void onIntake(hubId, { itemType, qty: intakeQty, action }).then(() => onClose());
              }}
            >
              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-medium text-[#525866]">Collection Hub</label>
                  <span className="text-[11px] tabular-nums text-[#646875]">
                    {selectedStock.blankets}B · {selectedStock.jackets}J available
                  </span>
                </div>
                <select
                  value={hubId}
                  onChange={(e) => setHubId(e.target.value)}
                  className="mt-1.5 h-9 w-full rounded-lg border border-[#E4E6EB] bg-white px-2.5 text-xs font-medium text-[#0E0F12]"
                >
                  {hubIds.map((id) => (
                    <option key={id} value={id}>
                      {hubLabel(id)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 rounded-lg bg-[#F4F5F7] p-1">
                {(
                  [
                    { id: 'ADD', label: '+ Add Stock' },
                    { id: 'REMOVE', label: '− Remove Stock' },
                  ] as const
                ).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setAction(a.id)}
                    className={`rounded-md py-1.5 text-xs font-medium transition ${
                      action === a.id ? 'bg-white text-[#0E0F12] shadow-xs' : 'text-[#646875] hover:text-[#0E0F12]'
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#525866]">Item</label>
                  <select
                    value={itemType}
                    onChange={(e) => setItemType(e.target.value as ItemType)}
                    className="mt-1.5 h-9 w-full rounded-lg border border-[#E4E6EB] bg-white px-2.5 text-xs font-medium text-[#0E0F12]"
                  >
                    {ITEM_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t === 'BLANKET' ? 'Blankets' : 'Jackets'}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#525866]">
                    {action === 'ADD' ? 'Quantity to Add' : `Quantity (max ${availableForItem})`}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={action === 'REMOVE' ? Math.max(1, availableForItem) : 500}
                    value={intakeQty}
                    onChange={(e) => setIntakeQty(Math.max(1, Number(e.target.value) || 1))}
                    className="mt-1.5 h-9 w-full rounded-lg border border-[#E4E6EB] px-2.5 text-xs font-medium tabular-nums text-[#0E0F12]"
                  />
                </div>
              </div>

              {exceedsStock ? (
                <p className="text-[11px] font-medium text-rose-600">
                  Only {availableForItem} {itemLabel.toLowerCase()} available at {hubLabel(hubId)}. Inventory cannot go below 0.
                </p>
              ) : (
                <p className="text-[11px] text-[#646875]">
                  Updates hub inventory and the global ledger atomically in DynamoDB.
                </p>
              )}

              <button
                type="submit"
                disabled={busy || exceedsStock || (action === 'REMOVE' && availableForItem === 0)}
                className="h-9 w-full rounded-lg bg-[#111217] text-xs font-semibold text-white transition enabled:hover:bg-[#1E2028] disabled:opacity-40"
              >
                {action === 'ADD' ? `Add ${intakeQty} ${itemLabel}` : `Remove ${intakeQty} ${itemLabel}`}
              </button>
            </form>
          )}

          {tab === 'hub' && (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!hubName.trim()) return;
                void onCreateHub({
                  hubName: hubName.trim(),
                  lat: Number(hubLat),
                  lng: Number(hubLng),
                  blankets: hubBlankets,
                  jackets: hubJackets,
                }).then(() => {
                  setHubName('');
                  onClose();
                });
              }}
            >
              <div>
                <label className="block text-xs font-medium text-[#525866]">Hub Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. East Collection Hub"
                  value={hubName}
                  onChange={(e) => setHubName(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-[#E4E6EB] px-2.5 text-xs text-[#0E0F12]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#525866]">Latitude</label>
                  <input
                    type="number"
                    step="0.0001"
                    required
                    value={hubLat}
                    onChange={(e) => setHubLat(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-[#E4E6EB] px-2.5 text-xs tabular-nums text-[#0E0F12]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#525866]">Longitude</label>
                  <input
                    type="number"
                    step="0.0001"
                    required
                    value={hubLng}
                    onChange={(e) => setHubLng(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-[#E4E6EB] px-2.5 text-xs tabular-nums text-[#0E0F12]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#525866]">Initial Blankets</label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={hubBlankets}
                    onChange={(e) => setHubBlankets(Math.max(0, Number(e.target.value) || 0))}
                    className="mt-1 h-9 w-full rounded-lg border border-[#E4E6EB] px-2.5 text-xs tabular-nums text-[#0E0F12]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#525866]">Initial Jackets</label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={hubJackets}
                    onChange={(e) => setHubJackets(Math.max(0, Number(e.target.value) || 0))}
                    className="mt-1 h-9 w-full rounded-lg border border-[#E4E6EB] px-2.5 text-xs tabular-nums text-[#0E0F12]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy || !hubName.trim()}
                className="mt-1 h-9 w-full rounded-lg bg-[#111217] text-xs font-semibold text-white transition enabled:hover:bg-[#1E2028] disabled:opacity-40"
              >
                Register Hub
              </button>
            </form>
          )}

          {tab === 'shelter' && (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!shelterName.trim()) return;
                void onCreateShelter({
                  shelterName: shelterName.trim(),
                  lat: Number(shelterLat),
                  lng: Number(shelterLng),
                  urgency,
                  blankets: shelterBlankets,
                  jackets: shelterJackets,
                }).then(() => {
                  setShelterName('');
                  onClose();
                });
              }}
            >
              <div>
                <label className="block text-xs font-medium text-[#525866]">Shelter Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Shelter Delta"
                  value={shelterName}
                  onChange={(e) => setShelterName(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-[#E4E6EB] px-2.5 text-xs text-[#0E0F12]"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#525866]">Latitude</label>
                  <input
                    type="number"
                    step="0.0001"
                    required
                    value={shelterLat}
                    onChange={(e) => setShelterLat(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-[#E4E6EB] px-2 text-xs tabular-nums text-[#0E0F12]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#525866]">Longitude</label>
                  <input
                    type="number"
                    step="0.0001"
                    required
                    value={shelterLng}
                    onChange={(e) => setShelterLng(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-[#E4E6EB] px-2 text-xs tabular-nums text-[#0E0F12]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#525866]">Urgency</label>
                  <select
                    value={urgency}
                    onChange={(e) => setUrgency(Number(e.target.value))}
                    className="mt-1 h-9 w-full rounded-lg border border-[#E4E6EB] bg-white px-2 text-xs font-medium text-[#0E0F12]"
                  >
                    <option value={5}>5 · Critical</option>
                    <option value={4}>4 · Urgent</option>
                    <option value={3}>3 · Normal</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#525866]">Blankets Needed</label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={shelterBlankets}
                    onChange={(e) => setShelterBlankets(Math.max(0, Number(e.target.value) || 0))}
                    className="mt-1 h-9 w-full rounded-lg border border-[#E4E6EB] px-2.5 text-xs tabular-nums text-[#0E0F12]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#525866]">Jackets Needed</label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={shelterJackets}
                    onChange={(e) => setShelterJackets(Math.max(0, Number(e.target.value) || 0))}
                    className="mt-1 h-9 w-full rounded-lg border border-[#E4E6EB] px-2.5 text-xs tabular-nums text-[#0E0F12]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy || !shelterName.trim()}
                className="mt-1 h-9 w-full rounded-lg bg-[#111217] text-xs font-semibold text-white transition enabled:hover:bg-[#1E2028] disabled:opacity-40"
              >
                Register Shelter
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
