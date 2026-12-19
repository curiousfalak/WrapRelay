import { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { AppState, Claim } from '../types';

interface Props {
  state: AppState;
}

interface HubNode {
  id: string;
  name: string;
  lat: number;
  lng: number;
  blankets: number;
  jackets: number;
  reservedBlankets: number;
  reservedJackets: number;
}

interface ShelterNode {
  id: string;
  name: string;
  lat: number;
  lng: number;
  urgency: number;
  unmetBlankets: number;
  unmetJackets: number;
  deliveredBlankets: number;
  deliveredJackets: number;
}

const FALLBACK_COORDS: Record<string, { lat: number; lng: number }> = {
  'hub-north': { lat: 28.7041, lng: 77.4145 },
  'hub-south': { lat: 28.6405, lng: 77.3649 },
  'shelter-alpha': { lat: 28.6692, lng: 77.4538 },
  'shelter-beta': { lat: 28.6865, lng: 77.3921 },
  'shelter-gamma': { lat: 28.7196, lng: 77.391 },
};

function urgencyMeta(urgency: number): { color: string; bg: string; label: string } {
  if (urgency >= 5) return { color: '#e11d48', bg: '#ffe4e6', label: 'Critical' };
  if (urgency >= 4) return { color: '#d97706', bg: '#fef3c7', label: 'Urgent' };
  return { color: '#4f46e5', bg: '#e0e7ff', label: 'Moderate' };
}

function shortItem(itemType: Claim['itemType']): string {
  return itemType === 'BLANKET' ? 'B' : 'J';
}

export function DispatchMap({ state }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const fittedRef = useRef(false);

  const { hubs, shelters, activeClaims } = useMemo(() => {
    const hubMap = new Map<string, HubNode>();
    for (const h of state.hubs) {
      const fb = FALLBACK_COORDS[h.hubId] ?? { lat: 28.68, lng: 77.4 };
      const existing = hubMap.get(h.hubId) ?? {
        id: h.hubId,
        name: h.hubName,
        lat: h.lat ?? fb.lat,
        lng: h.lng ?? fb.lng,
        blankets: 0,
        jackets: 0,
        reservedBlankets: 0,
        reservedJackets: 0,
      };
      if (h.itemType === 'BLANKET') {
        existing.blankets = h.availableQty;
        existing.reservedBlankets = h.reservedQty;
      } else {
        existing.jackets = h.availableQty;
        existing.reservedJackets = h.reservedQty;
      }
      hubMap.set(h.hubId, existing);
    }

    const shelterMap = new Map<string, ShelterNode>();
    for (const s of state.shelters) {
      const fb = FALLBACK_COORDS[s.shelterId] ?? { lat: 28.68, lng: 77.42 };
      const existing = shelterMap.get(s.shelterId) ?? {
        id: s.shelterId,
        name: s.shelterName,
        lat: s.lat ?? fb.lat,
        lng: s.lng ?? fb.lng,
        urgency: s.urgency,
        unmetBlankets: 0,
        unmetJackets: 0,
        deliveredBlankets: 0,
        deliveredJackets: 0,
      };
      existing.urgency = Math.max(existing.urgency, s.urgency);
      if (s.itemType === 'BLANKET') {
        existing.unmetBlankets = s.unmetQty;
        existing.deliveredBlankets = s.deliveredQty;
      } else {
        existing.unmetJackets = s.unmetQty;
        existing.deliveredJackets = s.deliveredQty;
      }
      shelterMap.set(s.shelterId, existing);
    }

    const active = state.claims.filter(
      (c) => c.status === 'RESERVED' || c.status === 'IN_TRANSIT' || c.status === 'REROUTE_REQUIRED',
    );

    return { hubs: [...hubMap.values()], shelters: [...shelterMap.values()], activeClaims: active };
  }, [state]);

  // Initialize Leaflet map once with keyless OpenStreetMap tiles
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [28.682, 77.405],
      zoom: 12,
      zoomControl: false,
      scrollWheelZoom: true,
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    fittedRef.current = false;

    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      fittedRef.current = false;
    };
  }, []);

  // Re-render live markers & animated delivery vectors whenever state updates
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    const coords = new Map<string, [number, number]>();
    const boundsPoints: L.LatLngTuple[] = [];

    for (const h of hubs) {
      const pt: [number, number] = [h.lat, h.lng];
      coords.set(h.id, pt);
      boundsPoints.push(pt);
    }
    for (const s of shelters) {
      const pt: [number, number] = [s.lat, s.lng];
      coords.set(s.id, pt);
      boundsPoints.push(pt);
    }

    for (const c of activeClaims) {
      const from = coords.get(c.hubId);
      const to = coords.get(c.shelterId);
      if (!from || !to) continue;

      const isReroute = c.status === 'REROUTE_REQUIRED';
      const isTransit = c.status === 'IN_TRANSIT';
      const color = isReroute ? '#d97706' : isTransit ? '#4f46e5' : '#64748b';

      L.polyline([from, to], {
        color,
        weight: isTransit || isReroute ? 3.5 : 2,
        opacity: 0.92,
        dashArray: isTransit || isReroute ? '8 6' : '4 6',
        className: isTransit || isReroute ? 'wraprelay-route-flow' : undefined,
      })
        .bindPopup(
          `<div style="font-size:12px;line-height:1.4">
            <div style="font-weight:700;color:#0f172a">${c.quantity} ${c.itemType.toLowerCase()}(s) · ${c.volunteerId}</div>
            <div style="color:#475569;margin-top:2px">Status: <b>${c.status.replace('_', ' ')}</b></div>
          </div>`,
        )
        .addTo(layer);

      const midLat = (from[0] + to[0]) / 2;
      const midLng = (from[1] + to[1]) / 2;
      L.marker([midLat, midLng], {
        interactive: false,
        icon: L.divIcon({
          className: '',
          iconSize: [0, 0],
          html: `<div style="transform:translate(-50%,-50%);white-space:nowrap;background:#fff;border:1.5px solid ${color};color:#0f172a;font-size:10px;font-weight:600;padding:2px 8px;border-radius:9999px;box-shadow:0 2px 6px rgba(15,23,42,0.12)">${c.quantity}${shortItem(c.itemType)} · ${c.volunteerId}</div>`,
        }),
      }).addTo(layer);

      if (isReroute && c.suggestedShelterId) {
        const target = coords.get(c.suggestedShelterId);
        if (target) {
          L.polyline([to, target], {
            color: '#d97706',
            weight: 4,
            opacity: 0.95,
            dashArray: '6 6',
            className: 'wraprelay-route-flow',
          }).addTo(layer);

          const rLat = (to[0] + target[0]) / 2;
          const rLng = (to[1] + target[1]) / 2;
          L.marker([rLat, rLng], {
            interactive: false,
            icon: L.divIcon({
              className: '',
              iconSize: [0, 0],
              html: `<div style="transform:translate(-50%,-110%);white-space:nowrap;background:#fffbeb;border:1.5px solid #f59e0b;color:#92400e;font-size:10px;font-weight:700;padding:2px 8px;border-radius:9999px;box-shadow:0 2px 8px rgba(217,119,6,0.22)">⚠ Reroute ${c.excessQty}${shortItem(c.itemType)}${c.suggestedDistanceKm != null ? ` · ${c.suggestedDistanceKm} km` : ''}</div>`,
            }),
          }).addTo(layer);
        }
      }
    }

    for (const h of hubs) {
      L.marker([h.lat, h.lng], {
        icon: L.divIcon({
          className: '',
          iconSize: [0, 0],
          html: `<div style="transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center">
            <div style="width:20px;height:20px;border-radius:6px;background:#0f172a;border:2.5px solid #fff;box-shadow:0 2px 8px rgba(15,23,42,0.35);display:grid;place-items:center">
              <div style="width:5px;height:5px;border-radius:9999px;background:#fff"></div>
            </div>
            <div style="margin-top:3px;white-space:nowrap;background:rgba(255,255,255,0.95);padding:2px 7px;border-radius:7px;font-size:10px;font-weight:700;color:#0f172a;border:1px solid #cbd5e1;box-shadow:0 1px 4px rgba(15,23,42,0.1)">${h.name} · ${h.blankets}B ${h.jackets}J</div>
          </div>`,
        }),
      })
        .bindPopup(
          `<div style="font-size:12px;line-height:1.45;min-width:155px">
            <div style="font-weight:700;color:#0f172a">${h.name}</div>
            <div style="font-size:11px;color:#64748b;margin-bottom:4px">Collection Hub</div>
            <div>Blankets: <b>${h.blankets}</b> avail (${h.reservedBlankets} reserved)</div>
            <div>Jackets: <b>${h.jackets}</b> avail (${h.reservedJackets} reserved)</div>
          </div>`,
        )
        .addTo(layer);
    }

    for (const s of shelters) {
      const meta = urgencyMeta(s.urgency);
      const unmetTotal = s.unmetBlankets + s.unmetJackets;
      L.marker([s.lat, s.lng], {
        icon: L.divIcon({
          className: '',
          iconSize: [0, 0],
          html: `<div style="transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center">
            <div style="width:24px;height:24px;border-radius:9999px;background:${meta.bg};display:grid;place-items:center;box-shadow:0 2px 6px rgba(0,0,0,0.15)">
              <div style="width:12px;height:12px;border-radius:9999px;background:${meta.color};border:2px solid #fff"></div>
            </div>
            <div style="margin-top:3px;white-space:nowrap;background:rgba(255,255,255,0.95);padding:2px 7px;border-radius:7px;font-size:10px;font-weight:700;color:#0f172a;border:1px solid #cbd5e1;box-shadow:0 1px 4px rgba(15,23,42,0.1)">${s.name} · ${unmetTotal > 0 ? `${s.unmetBlankets}B ${s.unmetJackets}J` : 'Done ✓'}</div>
          </div>`,
        }),
      })
        .bindPopup(
          `<div style="font-size:12px;line-height:1.45;min-width:165px">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
              <span style="font-weight:700;color:#0f172a">${s.name}</span>
              <span style="font-size:10px;font-weight:600;padding:1px 6px;border-radius:9999px;background:${meta.bg};color:${meta.color}">${meta.label}</span>
            </div>
            <div style="margin-top:4px">Unmet: <b>${s.unmetBlankets}</b> blankets · <b>${s.unmetJackets}</b> jackets</div>
            <div style="color:#64748b;font-size:11px">Delivered: ${s.deliveredBlankets}B · ${s.deliveredJackets}J</div>
          </div>`,
        )
        .addTo(layer);
    }

    if (!fittedRef.current && boundsPoints.length > 0) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [54, 54], maxZoom: 13 });
      fittedRef.current = true;
    }
  }, [hubs, shelters, activeClaims]);

  const recenter = () => {
    const map = mapRef.current;
    if (!map) return;
    const pts: L.LatLngTuple[] = [
      ...hubs.map((h): L.LatLngTuple => [h.lat, h.lng]),
      ...shelters.map((s): L.LatLngTuple => [s.lat, s.lng]),
    ];
    if (pts.length > 0) map.fitBounds(L.latLngBounds(pts), { padding: [54, 54], maxZoom: 13 });
  };

  const rerouteCount = activeClaims.filter((c) => c.status === 'REROUTE_REQUIRED').length;
  const inTransitCount = activeClaims.filter((c) => c.status === 'IN_TRANSIT').length;

  return (
    <div className="wraprelay-leaflet relative h-full w-full min-h-[380px]">
      <div ref={containerRef} className="h-full w-full min-h-[380px]" />

      {/* Floating Top-Left Live HUD */}
      <div className="pointer-events-none absolute left-4 top-4 z-[400] flex flex-wrap items-center gap-2">
        <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-slate-200/90 bg-white/92 px-3 py-1.5 shadow-sm backdrop-blur-md">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#0E0F12]">Ghaziabad Dispatch</span>
          <span className="h-3 w-px bg-slate-200" />
          <span className="text-[11px] font-medium text-[#646875]">
            {hubs.length} Hubs · {shelters.length} Shelters
          </span>
        </div>
        {inTransitCount > 0 && (
          <span className="rounded-xl border border-indigo-200 bg-indigo-50/95 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 shadow-xs backdrop-blur-md">
            {inTransitCount} In Transit
          </span>
        )}
        {rerouteCount > 0 && (
          <span className="rounded-xl border border-amber-300 bg-amber-50/95 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 shadow-xs backdrop-blur-md">
            ⚠ {rerouteCount} Reroute Needed
          </span>
        )}
      </div>

      {/* Floating Bottom-Left Legend & Recenter */}
      <div className="absolute bottom-4 left-4 z-[400] flex flex-wrap items-center gap-3 rounded-xl border border-slate-200/90 bg-white/92 px-3 py-1.5 text-[11px] text-[#646875] shadow-sm backdrop-blur-md">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-slate-900" /> Hub
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-rose-600" /> Critical
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-600" /> Urgent
        </span>
        <span className="hidden items-center gap-1.5 sm:inline-flex">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-indigo-600" /> In Transit
        </span>
        <span className="hidden items-center gap-1.5 sm:inline-flex">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-amber-500" /> Reroute
        </span>
        <span className="h-3 w-px bg-slate-200" />
        <button
          type="button"
          onClick={recenter}
          className="font-semibold text-[#0E0F12] transition hover:text-indigo-600"
        >
          Recenter
        </button>
      </div>
    </div>
  );
}
