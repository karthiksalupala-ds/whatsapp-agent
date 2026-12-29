'use client';

import React, { useEffect, useRef } from 'react';
import type L from 'leaflet';

export interface MapMarkerPin {
  id: string;
  lat: number;
  lng: number;
  label: string;
  sublabel?: string;
  kind: 'mill' | 'driver' | 'awaiting' | 'approved' | 'out_for_delivery' | 'delivered';
  onClick?: () => void;
}

const PIN_COLOR: Record<MapMarkerPin['kind'], { bg: string; text: string; emoji: string }> = {
  mill: { bg: '#0F172A', text: '#FFFFFF', emoji: '🌾' },
  driver: { bg: '#0E8A4D', text: '#FFFFFF', emoji: '🚚' },
  awaiting: { bg: '#D97706', text: '#FFFFFF', emoji: '⏳' },
  approved: { bg: '#0284C7', text: '#FFFFFF', emoji: '📦' },
  out_for_delivery: { bg: '#4F46E5', text: '#FFFFFF', emoji: '📍' },
  delivered: { bg: '#64748B', text: '#FFFFFF', emoji: '✓' },
};

export function DeliveryMap({
  markers,
  routePoints,
  selectedId,
  heightClass = 'h-[420px]',
}: {
  markers: MapMarkerPin[];
  routePoints?: Array<{ lat: number; lng: number }>;
  selectedId?: string | null;
  heightClass?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const leafletRef = useRef<typeof L | null>(null);

  useEffect(() => {
    let active = true;

    async function init() {
      if (!containerRef.current || mapRef.current) return;

      // Ensure Leaflet stylesheet is loaded cleanly in browser
      if (!document.getElementById('leaflet-css')) {
        const link = document.createElement('link');
        link.id = 'leaflet-css';
        link.rel = 'stylesheet';
        link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        document.head.appendChild(link);
      }

      const Leaflet = (await import('leaflet')).default;
      if (!active || !containerRef.current) return;
      leafletRef.current = Leaflet;

      const map = Leaflet.map(containerRef.current, {
        center: [17.4483, 78.3915], // Hyderabad
        zoom: 12,
        zoomControl: true,
        attributionControl: true,
      });

      Leaflet.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; OpenStreetMap &copy; CARTO',
        maxZoom: 19,
      }).addTo(map);

      layerGroupRef.current = Leaflet.layerGroup().addTo(map);
      mapRef.current = map;
      renderMarkers(Leaflet, map, layerGroupRef.current);
    }

    function renderMarkers(Leaflet: typeof L, map: L.Map, group: L.LayerGroup) {
      group.clearLayers();
      const bounds: Array<[number, number]> = [];

      if (routePoints && routePoints.length >= 2) {
        const latlngs = routePoints.map((p) => [p.lat, p.lng] as [number, number]);
        Leaflet.polyline(latlngs, {
          color: '#0E8A4D',
          weight: 4,
          opacity: 0.85,
          dashArray: '8, 8',
        }).addTo(group);
      }

      for (const m of markers) {
        const style = PIN_COLOR[m.kind];
        const isSelected = selectedId === m.id;
        const size = m.kind === 'driver' || m.kind === 'mill' || isSelected ? 36 : 30;
        const pulse =
          m.kind === 'driver'
            ? `<span style="position:absolute;inset:-6px;border-radius:9999px;background:rgba(14,138,77,0.22);animation:ping 1.5s cubic-bezier(0,0,0.2,1) infinite;"></span>`
            : '';
        const icon = Leaflet.divIcon({
          className: 'kf-map-pin',
          html: `<div style="position:relative;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;">
            ${pulse}
            <div style="width:${size}px;height:${size}px;border-radius:9999px;background:${style.bg};color:${style.text};border:2.5px solid #fff;box-shadow:0 4px 12px rgba(15,23,42,0.22);display:flex;align-items:center;justify-content:center;font-size:${size === 36 ? 16 : 13}px;font-weight:700;">
              ${style.emoji}
            </div>
          </div>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        });

        const marker = Leaflet.marker([m.lat, m.lng], { icon }).addTo(group);
        marker.bindTooltip(
          `<div style="font-family:Inter,sans-serif;font-size:12px;"><strong>${m.label}</strong>${m.sublabel ? `<br/><span style="color:#64748B;">${m.sublabel}</span>` : ''}</div>`,
          { direction: 'top', offset: [0, -14] }
        );
        if (m.onClick) marker.on('click', m.onClick);
        bounds.push([m.lat, m.lng]);
      }

      if (bounds.length === 1) {
        map.setView(bounds[0], 14, { animate: true });
      } else if (bounds.length > 1) {
        map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15, animate: true });
      }
    }

    init();
    return () => {
      active = false;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const Leaflet = leafletRef.current;
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!Leaflet || !map || !group) return;

    group.clearLayers();
    const bounds: Array<[number, number]> = [];

    if (routePoints && routePoints.length >= 2) {
      const latlngs = routePoints.map((p) => [p.lat, p.lng] as [number, number]);
      Leaflet.polyline(latlngs, {
        color: '#0E8A4D',
        weight: 4,
        opacity: 0.85,
        dashArray: '8, 8',
      }).addTo(group);
    }

    for (const m of markers) {
      const style = PIN_COLOR[m.kind];
      const isSelected = selectedId === m.id;
      const size = m.kind === 'driver' || m.kind === 'mill' || isSelected ? 36 : 30;
      const pulse =
        m.kind === 'driver'
          ? `<span style="position:absolute;inset:-6px;border-radius:9999px;background:rgba(14,138,77,0.22);animation:ping 1.5s cubic-bezier(0,0,0.2,1) infinite;"></span>`
          : '';
      const icon = Leaflet.divIcon({
        className: 'kf-map-pin',
        html: `<div style="position:relative;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;">
          ${pulse}
          <div style="width:${size}px;height:${size}px;border-radius:9999px;background:${style.bg};color:${style.text};border:2.5px solid #fff;box-shadow:0 4px 12px rgba(15,23,42,0.22);display:flex;align-items:center;justify-content:center;font-size:${size === 36 ? 16 : 13}px;font-weight:700;">
            ${style.emoji}
          </div>
        </div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });
      const marker = Leaflet.marker([m.lat, m.lng], { icon }).addTo(group);
      marker.bindTooltip(
        `<div style="font-family:Inter,sans-serif;font-size:12px;"><strong>${m.label}</strong>${m.sublabel ? `<br/><span style="color:#64748B;">${m.sublabel}</span>` : ''}</div>`,
        { direction: 'top', offset: [0, -14] }
      );
      if (m.onClick) marker.on('click', m.onClick);
      bounds.push([m.lat, m.lng]);
    }

    if (selectedId) {
      const target = markers.find((m) => m.id === selectedId);
      if (target) {
        map.setView([target.lat, target.lng], 14, { animate: true });
        return;
      }
    }
    if (bounds.length === 1) {
      map.setView(bounds[0], 14, { animate: true });
    } else if (bounds.length > 1) {
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15, animate: true });
    }
  }, [markers, routePoints, selectedId]);

  return (
    <div className={`relative w-full overflow-hidden rounded-xl border border-[#E5EAF0] bg-[#F1F5F9] ${heightClass}`}>
      <div ref={containerRef} className="h-full w-full z-0" />
    </div>
  );
}
