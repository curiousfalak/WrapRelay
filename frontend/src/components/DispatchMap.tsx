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

function formatBundleQty(blankets: number, jackets: number): string {
  const parts: string[] = [];
  if (blankets > 0) parts.push(`${blankets}B`);
  if (jackets > 0) parts.push(`${jackets}J`);
  return parts.join(' ') || '0';
}

function distSq(a: [number, number], b: [number, number]): number {
  const dLat = a[0] - b[0];
  const dLng = a[1] - b[1];
  return dLat * dLat + dLng * dLng;
}

/**
 * Generates a curved polyline between `from` and `to` with a perpendicular offset
 * so multiple volunteers sharing the same corridor stay visually distinct.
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

interface RouteLeg {
  volunteerId: string;
  fromId: string;
  toId: string;
  from: [number, number];
  to: [number, number];
  legIndex: number;
  totalStops: number;
  stopBlankets: number;
  stopJackets: number;
  totalBlankets: number;
  totalJackets: number;
  hasReroute: boolean;
  primaryClaimId: string;
  suggestedShelterId: string | null;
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

    // 1. Group active transit claims BY VOLUNTEER so each person has 1 marker and 1 chained multi-stop route
    const transitClaims = state.claims
      .filter((c) => c.status === 'IN_TRANSIT' || c.status === 'REROUTE_REQUIRED')
      .sort((a, b) => a.volunteerId.localeCompare(b.volunteerId) || a.claimId.localeCompare(b.claimId));

    const byVolunteer = new Map<string, Claim[]>();
    for (const c of transitClaims) {
      const list = byVolunteer.get(c.volunteerId) ?? [];
      list.push(c);
      byVolunteer.set(c.volunteerId, list);
    }

    const allLegs: RouteLeg[] = [];

    for (const [volunteerId, vClaims] of byVolunteer.entries()) {
      const firstClaim = vClaims[0];
      if (!firstClaim) continue;
      const startHubId = firstClaim.hubId;
      const startCoord = coordById.get(startHubId);
      if (!startCoord) continue;

      // Merge multiple claims to the same shelter into a single stop
      const stopMap = new Map<
        string,
        {
          shelterId: string;
          coord: [number, number];
          blankets: number;
          jackets: number;
          hasReroute: boolean;
          primaryClaimId: string;
          suggestedShelterId: string | null;
        }
      >();

      let totalBlankets = 0;
      let totalJackets = 0;

      for (const c of vClaims) {
        const sCoord = coordById.get(c.shelterId);
        if (!sCoord) continue;
        if (c.itemType === 'BLANKET') totalBlankets += c.quantity;
        else totalJackets += c.quantity;

        const existing = stopMap.get(c.shelterId);
        if (existing) {
          if (c.itemType === 'BLANKET') existing.blankets += c.quantity;
          else existing.jackets += c.quantity;
          if (c.status === 'REROUTE_REQUIRED') {
            existing.hasReroute = true;
            if (!existing.suggestedShelterId && c.suggestedShelterId) {
              existing.suggestedShelterId = c.suggestedShelterId;
            }
          }
        } else {
          stopMap.set(c.shelterId, {
            shelterId: c.shelterId,
            coord: sCoord,
            blankets: c.itemType === 'BLANKET' ? c.quantity : 0,
            jackets: c.itemType === 'JACKET' ? c.quantity : 0,
            hasReroute: c.status === 'REROUTE_REQUIRED',
            primaryClaimId: c.claimId,
            suggestedShelterId: c.status === 'REROUTE_REQUIRED' ? c.suggestedShelterId : null,
          });
        }
      }

      // Order stops geographically from the starting hub so chained legs flow cleanly
      const stops = [...stopMap.values()].sort(
        (a, b) => distSq(startCoord, a.coord) - distSq(startCoord, b.coord),
      );

      let prevId = startHubId;
      let prevCoord = startCoord;

      stops.forEach((stop, idx) => {
        allLegs.push({
          volunteerId,
          fromId: prevId,
          toId: stop.shelterId,
          from: prevCoord,
          to: stop.coord,
          legIndex: idx,
          totalStops: stops.length,
          stopBlankets: stop.blankets,
          stopJackets: stop.jackets,
          totalBlankets,
          totalJackets,
          hasReroute: stop.hasReroute,
          primaryClaimId: stop.primaryClaimId,
          suggestedShelterId: stop.suggestedShelterId,
        });
        prevId = stop.shelterId;
        prevCoord = stop.coord;
      });
    }

    // 2. Group legs sharing the same corridor (undirected) so different volunteers never overlap
    const corridorGroups = new Map<string, RouteLeg[]>();
    for (const leg of allLegs) {
      const corridorKey = [leg.fromId, leg.toId].sort().join('<->');
      const list = corridorGroups.get(corridorKey) ?? [];
      list.push(leg);
      corridorGroups.set(corridorKey, list);
    }

    for (const legsOnCorridor of corridorGroups.values()) {
      const count = legsOnCorridor.length;
      legsOnCorridor.forEach((leg, idx) => {
        const color = volunteerColor(leg.volunteerId, leg.hasReroute);
        const offsetScale = count === 1 ? 0 : (idx - (count - 1) / 2) * 1.15;
        const { path, pointAt } = buildRouteCurve(leg.from, leg.to, offsetScale);

        L.polyline(path, {
          color,
          weight: leg.legIndex === 0 ? 2.75 : 2.25,
          opacity: leg.legIndex === 0 ? 0.88 : 0.72,
          dashArray: leg.legIndex === 0 ? '6 6' : '3 6',
        }).addTo(group);

        const t = count === 1 ? 0.5 : 0.34 + (idx / Math.max(1, count - 1)) * 0.32;
        const markerPos = pointAt(t);

        if (leg.legIndex === 0) {
          // Single primary volunteer marker for this person
          const totalLabel = formatBundleQty(leg.totalBlankets, leg.totalJackets);
          const stopsSuffix = leg.totalStops > 1 ? ` · ${leg.totalStops} stops` : '';
          const statusTag = leg.hasReroute ? ' · Reroute' : '';

          const vHtml = `
            <div class="wr-volunteer-pin${leg.hasReroute ? ' wr-volunteer-pin-reroute' : ''}" style="--v-color:${color}">
              <span class="wr-volunteer-dot" aria-hidden="true"></span>
              <span class="wr-volunteer-name">${escapeHtml(leg.volunteerId)}</span>
              <span class="wr-volunteer-qty">${totalLabel}${stopsSuffix}${statusTag}</span>
            </div>`;

          const vIcon = L.divIcon({
            className: 'wr-pin-wrapper',
            html: vHtml,
            iconSize: undefined,
            iconAnchor: [56, 14],
          });
          const vMarker = L.marker(markerPos, { icon: vIcon, zIndexOffset: 340 + idx }).addTo(group);
          vMarker.on('click', () => onSelectClaimRef.current?.(leg.primaryClaimId));
        } else {
          // Lightweight secondary stop chip (no duplicate volunteer name)
          const stopQty = formatBundleQty(leg.stopBlankets, leg.stopJackets);
          const sHtml = `
            <div class="wr-stop-chip" style="--v-color:${color}">
              <span class="wr-stop-dot" aria-hidden="true"></span>
              <span>Stop ${leg.legIndex + 1} · ${stopQty}</span>
            </div>`;

          const sIcon = L.divIcon({
            className: 'wr-pin-wrapper',
            html: sHtml,
            iconSize: undefined,
            iconAnchor: [42, 11],
          });
          const sMarker = L.marker(markerPos, { icon: sIcon, zIndexOffset: 300 + idx }).addTo(group);
          sMarker.on('click', () => onSelectClaimRef.current?.(leg.primaryClaimId));
        }

        if (leg.hasReroute && leg.suggestedShelterId) {
          const rerouteTo = coordById.get(leg.suggestedShelterId);
          if (rerouteTo) {
            L.polyline([leg.to, rerouteTo], {
              color: '#4F46E5',
              weight: 3,
              opacity: 0.9,
              dashArray: '4 6',
            }).addTo(group);
          }
        }
      });
    }

    // 3. Hub markers (available stock)
    for (const h of points.hubs) {
      const html = `
        <div class="wr-pin" title="Available stock at ${escapeHtml(h.hubName)}">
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

    // 4. Shelter markers (remaining unmet need)
    for (const s of points.shelters) {
      const isCovered = s.unmetBlankets === 0 && s.unmetJackets === 0;
      const metaHtml = isCovered
        ? `<span class="wr-pin-covered">✓ Covered</span>`
        : `<span class="wr-pin-meta">Need ${s.unmetBlankets}B ${s.unmetJackets}J</span>`;

      const html = `
        <div class="wr-pin" title="Remaining unmet need at ${escapeHtml(s.shelterName)}">
          <span class="wr-pin-dot" style="background:${urgencyColor(s.urgency)}"></span>
          <span class="wr-pin-name">${escapeHtml(s.shelterName)}</span>
          <span class="wr-pin-sep">·</span>
          ${metaHtml}
        </div>`;
      const icon = L.divIcon({ className: 'wr-pin-wrapper', html, iconSize: undefined, iconAnchor: [82, 16] });
      const marker = L.marker([s.lat, s.lng], { icon, zIndexOffset: 150 }).addTo(group);
      marker.on('click', () => onSelectShelterRef.current?.(s.shelterId));
    }
  }, [points, state.claims, leafletReady]);

  const handleRecenter = () => {
    mapRef.current?.setView(DEFAULT_CENTER, DEFAULT_ZOOM, { animate: true });
  };

  return (
    <div className="relative h-[360px] min-h-[360px] w-full shrink-0 bg-[#F1F3F5] lg:h-full lg:min-h-0 lg:flex-1">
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
