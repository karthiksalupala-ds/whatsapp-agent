'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  Navigation,
  Package,
  Play,
  Radio,
  Truck,
} from 'lucide-react';
import { BrandMark } from './brand-mark';
import { DeliveryMap, type MapMarkerPin } from './delivery-map';
import { cn, formatINR } from '@/lib/utils';

interface TrackingData {
  permissions?: {
    canDrive: boolean;
    role: 'admin' | 'driver' | 'view';
  };
  order: {
    id: string;
    orderNumber: string;
    status: string;
    paymentStatus: string;
    paymentMethod: string;
    totalAmount: number;
    deliveryArea: string | null;
    deliveryAddress: string | null;
    customerName: string;
    items: Array<{ name: string; unitLabel: string; qty: number }>;
    updatedAt: string;
  };
  tenant: {
    id: string;
    name: string;
    city: string;
    driverName: string | null;
    ownerPhone: string;
  };
  mill: { lat: number; lng: number; label: string };
  destination: { lat: number; lng: number; label: string } | null;
  driverGps: { lat: number; lng: number; updatedAt: string; driverName?: string } | null;
  distanceKm: number | null;
  etaMinutes: number | null;
}

export function TrackOrderClient({
  orderId,
  tenantId,
  token,
  requestedDriverView,
}: {
  orderId: string;
  tenantId: string;
  token: string;
  requestedDriverView: boolean;
}) {
  const [data, setData] = useState<TrackingData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sharingGps, setSharingGps] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [busy, setBusy] = useState(false);
  const watchRef = useRef<number | null>(null);
  const simRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const tokenQuery = token ? `&token=${encodeURIComponent(token)}` : '';

  const load = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/orders/${encodeURIComponent(orderId)}/tracking?tenantId=${encodeURIComponent(tenantId)}${tokenQuery}`,
        { cache: 'no-store' }
      );
      if (res.status === 401) {
        setError('This tracking link is expired or missing a valid token.');
        return;
      }
      if (!res.ok) {
        setError('Order tracking link not found.');
        return;
      }
      setData(await res.json());
    } catch {
      setError('Could not load live tracking.');
    }
  }, [orderId, tenantId, tokenQuery]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [load]);

  const sendGpsPing = useCallback(
    async (lat: number, lng: number) => {
      await fetch(
        `/api/orders/${encodeURIComponent(orderId)}/location?tenantId=${encodeURIComponent(tenantId)}${tokenQuery}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lat,
            lng,
            driverName: data?.tenant.driverName || 'Tempo Driver',
          }),
        }
      );
      load();
    },
    [orderId, tenantId, tokenQuery, data?.tenant.driverName, load]
  );

  const toggleLiveGps = () => {
    if (sharingGps) {
      if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
      setSharingGps(false);
      return;
    }
    if (!navigator.geolocation) {
      alert('GPS not supported in this browser.');
      return;
    }
    setSharingGps(true);
    watchRef.current = navigator.geolocation.watchPosition(
      (pos) => sendGpsPing(pos.coords.latitude, pos.coords.longitude),
      () => setSharingGps(false),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
    );
  };

  // Awesome live demo helper: smoothly moves the tempo pin from Mill -> Drop Pin!
  const toggleSimulateRide = () => {
    if (!data?.destination) return;
    if (simulating) {
      if (simRef.current) clearInterval(simRef.current);
      simRef.current = null;
      setSimulating(false);
      return;
    }
    setSimulating(true);
    let step = 0;
    const totalSteps = 10;
    const start = data.mill;
    const end = data.destination;
    simRef.current = setInterval(() => {
      step += 1;
      const t = Math.min(1, step / totalSteps);
      const lat = start.lat + (end.lat - start.lat) * t;
      const lng = start.lng + (end.lng - start.lng) * t;
      sendGpsPing(lat, lng);
      if (t >= 1 && simRef.current) {
        clearInterval(simRef.current);
        simRef.current = null;
        setSimulating(false);
      }
    }, 3000);
  };

  useEffect(() => {
    return () => {
      if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
      if (simRef.current) clearInterval(simRef.current);
    };
  }, []);

  const markDelivered = async () => {
    setBusy(true);
    try {
      await fetch(
        `/api/orders/${encodeURIComponent(orderId)}/deliver?tenantId=${encodeURIComponent(tenantId)}${tokenQuery}`,
        { method: 'POST' }
      );
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F9FC] p-6 text-center">
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-8">
          <p className="text-[15px] font-semibold text-[#0F172A]">{error}</p>
          <Link href="/" className="mt-3 inline-block text-[13px] font-medium text-[#0E8A4D] hover:underline">
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F9FC] text-[14px] text-[#64748B]">
        Loading live map…
      </div>
    );
  }

  const markers: MapMarkerPin[] = [
    {
      id: 'mill',
      lat: data.mill.lat,
      lng: data.mill.lng,
      label: data.tenant.name,
      sublabel: 'Dispatch Hub',
      kind: 'mill',
    },
  ];
  if (data.destination) {
    markers.push({
      id: 'dest',
      lat: data.destination.lat,
      lng: data.destination.lng,
      label: data.order.customerName,
      sublabel: data.destination.label,
      kind: data.order.status === 'delivered' ? 'delivered' : 'out_for_delivery',
    });
  }
  if (data.driverGps) {
    markers.push({
      id: 'driver',
      lat: data.driverGps.lat,
      lng: data.driverGps.lng,
      label: data.tenant.driverName || 'Tempo Driver',
      sublabel: 'Live GPS',
      kind: 'driver',
    });
  }

  const routePoints =
    data.destination && data.driverGps
      ? [data.driverGps, data.destination]
      : data.destination
        ? [data.mill, data.destination]
        : [];

  const statusOrder = ['awaiting_approval', 'approved', 'out_for_delivery', 'delivered'];
  const stageIdx = Math.max(0, statusOrder.indexOf(data.order.status));
  const mapsUrl = data.destination
    ? `https://www.google.com/maps/dir/?api=1&destination=${data.destination.lat},${data.destination.lng}`
    : null;

  // Only grant driver controls when server confirms admin cookie or valid driver HMAC token.
  const canDrive = Boolean(
    data.permissions?.canDrive && (data.permissions.role === 'driver' || requestedDriverView)
  );

  return (
    <div className="min-h-screen bg-[#F7F9FC] text-[#0F172A]">
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-[#E5EAF0] bg-white/90 px-4 backdrop-blur-md sm:px-6">
        <Link href="/">
          <BrandMark />
        </Link>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E7F8EE] px-2.5 py-1 text-[11px] font-semibold text-[#0E8A4D]">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#25D366]" />
          {canDrive ? 'Driver Live Panel' : 'Live Order Tracking'}
        </span>
      </header>

      <main className="mx-auto max-w-[920px] space-y-5 p-4 sm:p-6">
        {/* Top ETA & Status Card */}
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-[12px] font-medium text-[#64748B]">
                {data.tenant.name} · #{data.order.orderNumber}
              </div>
              <h1 className="mt-1 text-[22px] font-semibold tracking-[-0.02em] capitalize text-[#0F172A]">
                {data.order.status.replace(/_/g, ' ')}
              </h1>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-[13px] text-[#475569]">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-[#0E8A4D]" />
                  {data.order.deliveryArea || data.tenant.city}
                </span>
                {data.distanceKm != null && (
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Navigation className="h-3.5 w-3.5 text-[#0E8A4D]" />
                    {data.distanceKm} km away
                  </span>
                )}
              </div>
            </div>

            {data.etaMinutes != null && data.order.status !== 'delivered' && (
              <div className="rounded-xl border border-[#0E8A4D]/25 bg-[#E7F8EE] px-4 py-2.5 text-center">
                <div className="flex items-center justify-center gap-1 text-[11px] font-semibold text-[#0E8A4D]">
                  <Clock className="h-3 w-3" /> Est. Arrival
                </div>
                <div className="text-[22px] font-bold leading-tight text-[#0F172A] tabular-nums">
                  {data.etaMinutes} min
                </div>
              </div>
            )}
          </div>

          {/* Uber-style progress bar */}
          <div className="mt-5 grid grid-cols-4 gap-2">
            {[
              { label: 'Ordered', icon: Package },
              { label: 'Approved', icon: CheckCircle2 },
              { label: 'On the Way', icon: Truck },
              { label: 'Delivered', icon: CheckCircle2 },
            ].map((s, idx) => (
              <div key={s.label} className="space-y-1.5">
                <div
                  className={cn(
                    'h-1.5 rounded-full transition-all',
                    idx <= stageIdx ? 'bg-[#0E8A4D]' : 'bg-[#E5EAF0]'
                  )}
                />
                <div
                  className={cn(
                    'flex items-center gap-1 text-[11px] font-medium',
                    idx <= stageIdx ? 'text-[#0F172A]' : 'text-[#94A3B8]'
                  )}
                >
                  <s.icon className="h-3 w-3 shrink-0" />
                  <span className="truncate">{s.label}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Live Interactive Map */}
        <DeliveryMap markers={markers} routePoints={routePoints} heightClass="h-[380px] sm:h-[440px]" />

        {/* Driver Action Controls */}
        {canDrive && (
          <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-semibold text-[#0F172A]">Driver Controls</h2>
                <p className="text-[12.5px] text-[#64748B]">
                  {data.order.paymentStatus === 'paid'
                    ? '✅ Already PAID — just drop & mark delivered'
                    : `Collect ${formatINR(data.order.totalAmount)} (${data.order.paymentMethod.toUpperCase()})`}
                </p>
              </div>
              {mapsUrl && (
                <a
                  href={mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-3.5 py-2 text-[12.5px] font-medium text-white hover:bg-[#1E293B]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Google Maps Route
                </a>
              )}
            </div>

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={toggleLiveGps}
                className={cn(
                  'inline-flex items-center gap-2 rounded-lg border px-4 py-2.5 text-[13px] font-medium transition',
                  sharingGps
                    ? 'border-[#0E8A4D] bg-[#E7F8EE] text-[#0E8A4D]'
                    : 'border-[#E5EAF0] bg-white text-[#0F172A] hover:bg-[#F7F9FC]'
                )}
              >
                <Radio className={cn('h-4 w-4', sharingGps && 'animate-pulse')} />
                {sharingGps ? 'Sharing Live GPS…' : 'Start Live GPS'}
              </button>

              {data.destination && (
                <button
                  type="button"
                  onClick={toggleSimulateRide}
                  className={cn(
                    'inline-flex items-center gap-2 rounded-lg border px-4 py-2.5 text-[13px] font-medium transition',
                    simulating
                      ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                      : 'border-[#E5EAF0] bg-white text-[#475569] hover:bg-[#F7F9FC]'
                  )}
                >
                  <Play className="h-3.5 w-3.5" />
                  {simulating ? 'Simulating Drive…' : 'Simulate Tempo Drive'}
                </button>
              )}

              {data.order.status !== 'delivered' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={markDelivered}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0E8A4D] px-5 py-2.5 text-[13px] font-medium text-white hover:bg-[#0B733F] disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Mark Delivered
                </button>
              )}
            </div>
          </div>
        )}

        {/* Order Bag Summary */}
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5">
          <h2 className="text-[14px] font-semibold text-[#0F172A]">Order Items</h2>
          <div className="mt-2.5 divide-y divide-[#F1F5F9] text-[13px]">
            {data.order.items.map((item, i) => (
              <div key={i} className="flex items-center justify-between py-2">
                <span className="text-[#0F172A]">
                  {item.qty}× <strong>{item.name}</strong> ({item.unitLabel})
                </span>
              </div>
            ))}
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-[#E5EAF0] pt-3 text-[14px] font-semibold">
            <span>Total ({data.order.paymentMethod.toUpperCase()})</span>
            <span className="tabular-nums">
              {formatINR(data.order.totalAmount)} ·{' '}
              <span className={data.order.paymentStatus === 'paid' ? 'text-[#0E8A4D]' : 'text-amber-700'}>
                {data.order.paymentStatus.toUpperCase()}
              </span>
            </span>
          </div>
        </div>
      </main>
    </div>
  );
}
