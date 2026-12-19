import { useEffect, useMemo, useRef, useState } from 'react';
import { getHubStock } from '../lib/inventory';
import type { AppState, Claim } from '../types';

interface Props {
  state: AppState;
  onSelectHub?: (hubId: string) => void;
  onSelectShelter?: (shelterId: string) => void;
  onSelectClaim?: (claimId: string) => void;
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

function volunteerColor(volunteerId: string, isReroute: boolean): string {
  if (isReroute) return '#D97706';
  const name = volunteerId.toLowerCase();
  if (name === 'aarav') return '#2563EB';
  if (name === 'meera') return '#7C3AED';
  return '#0D9488';
}

/**
 * Generates a curved polyline between `from` and `to` with a perpendicular offset
 * so multiple volunteers on the exact same Hub -> Shelter corridor stay visually distinct.
 */
function buildRouteCurve(
  from: [number, number],
  to: [number, number],
  offsetScale: number,
  segments = 16,
): { path: [number, number][]; pointAt: (t: number) => [number, number] } {
  const midLat = (from[0] + to[0]) / 2;
  const midLng = (from[1] + to[1]) / 2;
  const dLat = to[0] - from[0];
  const dLng = to[1] - from[1];
  const len = Math.hypot(dLat, dLng) || 1;

  // Perpendicular unit vector scaled by route length so the bow looks natural at any distance
  const perpLat = (-dLng / len) * len * 0.22 * offsetScale;
  const perpLng = (dLat / len) * len * 0.22 * offsetScale;
  const ctrl: [number, number] = [midLat + perpLat, midLng + perpLng];

  const pointAt = (t: number): [number, number] => {
    const u = 1 - t;
    return [
      u * u * from[0] + 2 * u * t * ctrl[0] + t * t * to[0],
      u * u * from[1] + 2 * u * t * ctrl[1] + t * t * to[1],
    ];
  };

  if (offsetScale === 0) {
    return { path: [from, to], pointAt };
  }

  const path: [number, number][] = [];
  for (let i = 0; i <= segments; i++) {
    path.push(pointAt(i / segments));
  }
  return { path, pointAt };
}

export function DispatchMap({ state, onSelectHub, onSelectShelter, onSelectClaim }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const layerRef = useRef<any>(null);
  const [leafletReady, setLeafletReady] = useState(false);

  const onSelectHubRef = useRef(onSelectHub);
  const onSelectShelterRef = useRef(onSelectShelter);
  const onSelectClaimRef = useRef(onSelectClaim);
  onSelectHubRef.current = onSelectHub;
  onSelectShelterRef.current = onSelectShelter;
  onSelectClaimRef.current = onSelectClaim;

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
        ...getHubStock(state.hubs, hubId),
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

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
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

    // Group active transit claims by Hub -> Shelter pair so parallel volunteers never overlap
    const transitClaims = state.claims
      .filter((c) => c.status === 'IN_TRANSIT' || c.status === 'REROUTE_REQUIRED')
      .sort((a, b) => a.volunteerId.localeCompare(b.volunteerId) || a.claimId.localeCompare(b.claimId));

    const routeGroups = new Map<string, Claim[]>();
    for (const c of transitClaims) {
      const key = `${c.hubId}->${c.shelterId}`;
      const list = routeGroups.get(key) ?? [];
      list.push(c);
      routeGroups.set(key, list);
    }

    for (const claimsOnRoute of routeGroups.values()) {
      const count = claimsOnRoute.length;
      claimsOnRoute.forEach((c, idx) => {
        const from = coordById.get(c.hubId);
        const to = coordById.get(c.shelterId);
        if (!from || !to) return;

        const isReroute = c.status === 'REROUTE_REQUIRED';
        const color = volunteerColor(c.volunteerId, isReroute);

        // Spread parallel routes symmetrically (-1, +1 for 2; -1, 0, +1 for 3; etc.)
        const offsetScale = count === 1 ? 0 : (idx - (count - 1) / 2) * 1.15;
        const { path, pointAt } = buildRouteCurve(from, to, offsetScale);

        L.polyline(path, {
          color,
          weight: 2.75,
          opacity: 0.85,
          dashArray: '6 6',
        }).addTo(group);

        // Stagger volunteer marker positions along the curve so badges never collide
        const t = count === 1 ? 0.5 : 0.34 + (idx / Math.max(1, count - 1)) * 0.32;
        const markerPos = pointAt(t);
        const itemUnit = c.itemType === 'BLANKET' ? 'B' : 'J';
        const statusTag = isReroute ? ' · Reroute' : '';

        const vHtml = `
          <div class="wr-volunteer-pin${isReroute ? ' wr-volunteer-pin-reroute' : ''}" style="--v-color:${color}">
            <span class="wr-volunteer-dot" aria-hidden="true"></span>
            <span class="wr-volunteer-name">${escapeHtml(c.volunteerId)}</span>
            <span class="wr-volunteer-qty">${c.quantity}${itemUnit}${statusTag}</span>
          </div>`;

        const vIcon = L.divIcon({
          className: 'wr-pin-wrapper',
          html: vHtml,
          iconSize: undefined,
          iconAnchor: [52, 14],
        });
        const vMarker = L.marker(markerPos, { icon: vIcon, zIndexOffset: 320 + idx }).addTo(group);
        vMarker.on('click', () => onSelectClaimRef.current?.(c.claimId));

        if (isReroute && c.suggestedShelterId) {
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
      });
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
