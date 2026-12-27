import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { DEFAULT_CENTER } from '../lib/data';

export interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  label: string;
  kind: 'rider' | 'restaurant' | 'delivery' | 'offline';
}

const COLORS: Record<MapMarker['kind'], { fill: string; ring: string }> = {
  rider: { fill: '#e03a24', ring: '#ffffff' },
  restaurant: { fill: '#d97706', ring: '#ffffff' },
  delivery: { fill: '#059669', ring: '#ffffff' },
  offline: { fill: '#78716c', ring: '#ffffff' },
};

export function TrackingMap({
  markers,
  height = '320px',
  showLines = false,
  className = '',
}: {
  markers: MapMarker[];
  height?: string;
  showLines?: boolean;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [DEFAULT_CENTER.lat, DEFAULT_CENTER.lng],
      zoom: 13,
      scrollWheelZoom: false,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;
    group.clearLayers();

    const valid = markers.filter((m) => Number.isFinite(m.lat) && Number.isFinite(m.lng));
    if (valid.length === 0) return;

    if (showLines) {
      const rider = valid.find((m) => m.kind === 'rider');
      const delivery = valid.find((m) => m.kind === 'delivery');
      const restaurant = valid.find((m) => m.kind === 'restaurant');
      // Straight-line visual guide only — explicitly NOT road route geometry.
      if (rider && delivery) {
        L.polyline(
          [
            [rider.lat, rider.lng],
            [delivery.lat, delivery.lng],
          ],
          { color: '#e03a24', weight: 2, dashArray: '6 6', opacity: 0.7 },
        ).addTo(group);
      } else if (restaurant && delivery) {
        L.polyline(
          [
            [restaurant.lat, restaurant.lng],
            [delivery.lat, delivery.lng],
          ],
          { color: '#78716c', weight: 2, dashArray: '5 5', opacity: 0.55 },
        ).addTo(group);
      }
    }

    const bounds: [number, number][] = [];
    for (const m of valid) {
      const style = COLORS[m.kind];
      L.circleMarker([m.lat, m.lng], {
        radius: m.kind === 'rider' ? 9 : 7,
        fillColor: style.fill,
        color: style.ring,
        weight: 2.5,
        fillOpacity: 0.95,
      })
        .bindTooltip(m.label, { direction: 'top', offset: [0, -8] })
        .addTo(group);
      bounds.push([m.lat, m.lng]);
    }

    if (bounds.length === 1 && bounds[0]) {
      map.setView(bounds[0], Math.max(map.getZoom(), 14), { animate: false });
    } else if (bounds.length > 1) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [36, 36], maxZoom: 15, animate: false });
    }
  }, [markers, showLines]);

  return (
    <div className={`relative overflow-hidden rounded-xl border border-[var(--border)] ${className}`}>
      <div ref={containerRef} style={{ height, width: '100%' }} aria-label="Live delivery map" />
      <div className="flex flex-wrap items-center gap-3 border-t border-[var(--border)] bg-[var(--surface-muted)] px-3 py-1.5 text-[11px] text-[var(--text-subtle)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#e03a24]" /> Rider (online)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#d97706]" /> Restaurant
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#059669]" /> Delivery
        </span>
        <span className="ml-auto italic">Straight-line indicator (not turn-by-turn routing)</span>
      </div>
    </div>
  );
}
