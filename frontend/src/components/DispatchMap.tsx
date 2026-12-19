import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppState } from '../types';

interface Props {
  state: AppState;
  onSelectHub?: (hubId: string) => void;
  onSelectShelter?: (shelterId: string) => void;
}

const FALLBACK_COORDS: Record<string, [number, number]> = {
  'hub-north': [28.7041, 77.4145],
  'hub-south': [28.6405, 77.3649],
  'shelter-alpha': [28.6692, 77.4538],
  'shelter-beta': [28.6865, 77.3921],
  'shelter-gamma': [28.7196, 77.391],
};

const DEFAULT_CENTER: [number, number] = [28.678, 77.405];
const DEFAULT_ZOOM = 12;

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function urgencyColor(urgency: number): string {
  if (urgency >= 5) return '#EF4444';
  if (urgency === 4) return '#F59E0B';
  return '#3B82F6';
}

export function DispatchMap({ state, onSelectHub, onSelectShelter }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const layerRef = useRef<any>(null);
  const [leafletReady, setLeafletReady] = useState(false);

  const onSelectHubRef = useRef(onSelectHub);
  const onSelectShelterRef = useRef(onSelectShelter);
  onSelectHubRef.current = onSelectHub;
  onSelectShelterRef.current = onSelectShelter;

  const points = useMemo(() => {
    const hubIds = [...new Set(state.hubs.map((h) => h.hubId))].sort();
    const hubs = hubIds.map((hubId) => {
      const b = state.hubs.find((h) => h.hubId === hubId && h.itemType === 'BLANKET');
      const j = state.hubs.find((h) => h.hubId === hubId && h.itemType === 'JACKET');
      const base = b ?? j;
      const fallback = FALLBACK_COORDS[hubId] ?? DEFAULT_CENTER;
      return {
        hubId,
        hubName: base?.hubName ?? hubId,
        lat: base?.lat ?? fallback[0],
        lng: base?.lng ?? fallback[1],
        blankets: b?.availableQty ?? 0,
        jackets: j?.availableQty ?? 0,
      };
    });

    const shelterIds = [...new Set(state.shelters.map((s) => s.shelterId))];
    const shelters = shelterIds.map((shelterId) => {
      const b = state.shelters.find((s) => s.shelterId === shelterId && s.itemType === 'BLANKET');
      const j = state.shelters.find((s) => s.shelterId === shelterId && s.itemType === 'JACKET');
      const base = b ?? j;
      const fallback = FALLBACK_COORDS[shelterId] ?? DEFAULT_CENTER;
      return {
        shelterId,
        shelterName: base?.shelterName ?? shelterId,
        lat: base?.lat ?? fallback[0],
        lng: base?.lng ?? fallback[1],
        urgency: base?.urgency ?? 3,
        unmetBlankets: b?.unmetQty ?? 0,
        unmetJackets: j?.unmetQty ?? 0,
      };
    });

    return { hubs, shelters };
  }, [state.hubs, state.shelters]);

  useEffect(() => {
    const win = window as Window & { L?: any };
    if (win.L) {
      setLeafletReady(true);
      return;
    }
    const timer = window.setInterval(() => {
      if ((window as Window & { L?: any }).L) {
        setLeafletReady(true);
        window.clearInterval(timer);
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!leafletReady || !containerRef.current || mapRef.current) return;
    const L = (window as Window & { L?: any }).L;
    if (!L) return;

    const map = L.map(containerRef.current, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: false,
      attributionControl: true,
    });

    L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 19,
    }).addTo(map);

    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const resize = () => map.invalidateSize();
    window.addEventListener('resize', resize);
    const settle = window.setTimeout(resize, 150);

    return () => {
      window.clearTimeout(settle);
      window.removeEventListener('resize', resize);
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, [leafletReady]);

  useEffect(() => {
    const L = (window as Window & { L?: any }).L;
    const group = layerRef.current;
    if (!L || !group) return;

    group.clearLayers();

    const coordById = new Map<string, [number, number]>();
    points.hubs.forEach((h) => coordById.set(h.hubId, [h.lat, h.lng]));
    points.shelters.forEach((s) => coordById.set(s.shelterId, [s.lat, s.lng]));

    for (const c of state.claims) {
      if (c.status === 'IN_TRANSIT' || c.status === 'REROUTE_REQUIRED') {
        const from = coordById.get(c.hubId);
        const to = coordById.get(c.shelterId);
        if (from && to) {
          L.polyline([from, to], {
            color: c.status === 'REROUTE_REQUIRED' ? '#F59E0B' : '#2563EB',
            weight: 2.5,
            opacity: 0.8,
            dashArray: '6 6',
          }).addTo(group);
        }
        if (c.status === 'REROUTE_REQUIRED' && c.suggestedShelterId && to) {
          const rerouteTo = coordById.get(c.suggestedShelterId);
          if (rerouteTo) {
            L.polyline([to, rerouteTo], {
              color: '#4F46E5',
              weight: 3,
              opacity: 0.9,
              dashArray: '4 6',
            }).addTo(group);
          }
        }
      }
    }

    for (const h of points.hubs) {
      const html = `
        <div class="wr-pin">
          <span class="wr-pin-hub-badge" aria-hidden="true">
            <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6">
              <path d="M12 3l9 9-9 9-9-9 9-9z"></path>
            </svg>
          </span>
          <span class="wr-pin-name">${escapeHtml(h.hubName)}</span>
          <span class="wr-pin-sep">·</span>
          <span class="wr-pin-meta">${h.blankets}B ${h.jackets}J</span>
        </div>`;
      const icon = L.divIcon({ className: 'wr-pin-wrapper', html, iconSize: undefined, iconAnchor: [70, 16] });
      const marker = L.marker([h.lat, h.lng], { icon, zIndexOffset: 200 }).addTo(group);
      marker.on('click', () => onSelectHubRef.current?.(h.hubId));
    }

    for (const s of points.shelters) {
      const html = `
        <div class="wr-pin">
          <span class="wr-pin-dot" style="background:${urgencyColor(s.urgency)}"></span>
          <span class="wr-pin-name">${escapeHtml(s.shelterName)}</span>
          <span class="wr-pin-sep">·</span>
          <span class="wr-pin-meta">${s.unmetBlankets}B ${s.unmetJackets}J</span>
        </div>`;
      const icon = L.divIcon({ className: 'wr-pin-wrapper', html, iconSize: undefined, iconAnchor: [75, 16] });
      const marker = L.marker([s.lat, s.lng], { icon, zIndexOffset: 150 }).addTo(group);
      marker.on('click', () => onSelectShelterRef.current?.(s.shelterId));
    }
  }, [points, state.claims, leafletReady]);

  const handleRecenter = () => {
    mapRef.current?.setView(DEFAULT_CENTER, DEFAULT_ZOOM, { animate: true });
  };

  return (
    <div className="relative h-[360px] w-full flex-1 bg-[#F1F3F5] lg:h-full">
      <div ref={containerRef} className="h-full w-full" aria-label="Ghaziabad dispatch map" />

      {/* Top-left floating badge */}
      <div className="pointer-events-none absolute left-4 top-4 z-[450] rounded-xl border border-[#E4E6EB] bg-white/95 px-3.5 py-2 text-xs font-medium text-[#0E0F12] shadow-[0_2px_10px_rgba(15,23,42,0.08)] backdrop-blur-sm">
        Ghaziabad <span className="mx-1 text-slate-300">·</span>{' '}
        <span className="text-[#525866]">
          {points.hubs.length} Hubs · {points.shelters.length} Shelters
        </span>
      </div>

      {/* Bottom-left slim legend pill */}
      <div className="pointer-events-auto absolute bottom-4 left-4 z-[450] flex flex-wrap items-center gap-3 rounded-xl border border-[#E4E6EB] bg-white/95 px-3.5 py-2 text-[11px] font-medium text-[#525866] shadow-[0_2px_10px_rgba(15,23,42,0.08)] backdrop-blur-sm">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#111217]" /> Hub
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-red-500" /> Critical
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-amber-500" /> Urgent
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-blue-500" /> Normal
        </span>
        <span className="hidden items-center gap-1.5 sm:inline-flex">
          <span className="w-3.5 border-t-2 border-dashed border-blue-600" /> In Transit
        </span>
        <span className="hidden items-center gap-1.5 sm:inline-flex">
          <span className="w-3.5 border-t-2 border-dashed border-indigo-600" /> Reroute
        </span>
        <button
          type="button"
          onClick={handleRecenter}
          className="ml-1 border-l border-[#E6E7EC] pl-3 text-[#0E0F12] hover:underline"
        >
          Recenter
        </button>
      </div>
    </div>
  );
}
