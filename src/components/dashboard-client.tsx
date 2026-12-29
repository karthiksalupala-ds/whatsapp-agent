'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  MapPin,
  Mic,
  Package,
  RefreshCw,
  RotateCcw,
  Settings2,
  ShoppingBag,
  Sparkles,
  Truck,
  Users,
  Wheat,
  AlertTriangle,
} from 'lucide-react';
import { BrandMark } from './brand-mark';
import { PasscodeGate } from './passcode-gate';
import { PhoneMockup } from './phone-mockup';
import { DeliveryMap, type MapMarkerPin } from './delivery-map';
import { DEFAULT_MILL_COORDS } from '@/lib/tracking';
import {
  cn,
  formatDateShort,
  formatINR,
  HYDERABAD_LOCATIONS,
} from '@/lib/utils';
import type {
  ChatMessage,
  DashboardSnapshot,
  InteractiveButton,
  OrderStatus,
  Product,
} from '@/lib/types';

type Tab = 'simulator' | 'map' | 'orders' | 'catalog' | 'customers' | 'config';

const VOICE_PRESETS = [
  {
    label: '6 Sona 25kg (KPHB)',
    transcript: '6 bags Sona Masoori 25kg kavali, Kukatpally shop ki pampandi.',
  },
  {
    label: '2 HMT 25kg COD',
    transcript: '2 bags HMT Kolam 25kg COD Madhapur deliver cheyandi.',
  },
  {
    label: '3 Basmati 25kg',
    transcript: '3 bags Basmati Everyday 25kg Miyapur hotel ki.',
  },
];

const STATUS_STYLE: Record<OrderStatus, string> = {
  awaiting_approval: 'bg-amber-50 text-amber-700 border-amber-200',
  approved: 'bg-[#E7F8EE] text-[#0E8A4D] border-[#0E8A4D]/25',
  packed: 'bg-sky-50 text-sky-700 border-sky-200',
  out_for_delivery: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  delivered: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  rejected: 'bg-rose-50 text-rose-700 border-rose-200',
};

export function DashboardClient() {
  const [authState, setAuthState] = useState<'checking' | 'locked' | 'ok'>('checking');
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [activeTenantId, setActiveTenantId] = useState('sri-laxmi-rice-mill');
  const [tab, setTab] = useState<Tab>('simulator');
  const [mobilePhoneTab, setMobilePhoneTab] = useState<'customer' | 'owner'>('customer');
  const [selectedMapOrderId, setSelectedMapOrderId] = useState<string | null>(null);
  const [orderFilter, setOrderFilter] = useState<string>('all');
  const [customerTyping, setCustomerTyping] = useState(false);
  const [ownerTyping, setOwnerTyping] = useState(false);
  const [selectedLocationIdx, setSelectedLocationIdx] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [productDraft, setProductDraft] = useState({ retailPrice: 0, wholesalePrice: 0, stockQty: 0 });
  const [configDraft, setConfigDraft] = useState({
    ownerName: '',
    ownerPhone: '',
    driverName: '',
    driverPhone: '',
    upiId: '',
    gstin: '',
    freeDeliveryMinBags: 5,
    defaultDeliveryFee: 80,
    lowStockLimit: 18,
    sheetsWebhookUrl: '',
  });

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  };

  const fetchSnapshot = useCallback(async (tid = activeTenantId) => {
    const res = await fetch(`/api/dashboard?tenantId=${encodeURIComponent(tid)}`, {
      cache: 'no-store',
    });
    if (res.status === 401) {
      setAuthState('locked');
      return;
    }
    if (!res.ok) return;
    const data = (await res.json()) as DashboardSnapshot;
    setSnapshot(data);
    setConfigDraft({
      ownerName: data.tenant.ownerName,
      ownerPhone: data.tenant.ownerPhone,
      driverName: data.tenant.driverName || '',
      driverPhone: data.tenant.driverPhone || '',
      upiId: data.tenant.upiId,
      gstin: data.tenant.gstin || '',
      freeDeliveryMinBags: data.tenant.freeDeliveryMinBags,
      defaultDeliveryFee: data.tenant.defaultDeliveryFee,
      lowStockLimit: data.tenant.lowStockLimit,
      sheetsWebhookUrl: data.tenant.sheetsWebhookUrl || '',
    });
  }, [activeTenantId]);

  useEffect(() => {
    fetch('/api/auth/me', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (d.authenticated) {
          setAuthState('ok');
          fetchSnapshot(activeTenantId);
        } else {
          setAuthState('locked');
        }
      })
      .catch(() => setAuthState('locked'));
  }, [activeTenantId, fetchSnapshot]);

  // Light polling for real-time updates — pause automatically when tab is hidden
  useEffect(() => {
    if (authState !== 'ok') return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchSnapshot(activeTenantId);
      }
    }, 8000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        fetchSnapshot(activeTenantId);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [authState, activeTenantId, fetchSnapshot]);

  const sendSim = async (payload: Record<string, unknown>, side: 'customer' | 'owner') => {
    if (!snapshot) return;
    if (side === 'customer') setCustomerTyping(true);
    else setOwnerTyping(true);
    try {
      const res = await fetch('/api/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: snapshot.tenant.id,
          fromPhone:
            side === 'customer' ? snapshot.messages.customerPhone : snapshot.tenant.ownerPhone,
          fromName: side === 'customer' ? 'Venkatesh Kirana' : snapshot.tenant.ownerName,
          ...payload,
        }),
      });
      const data = await res.json();
      if (data.snapshot) setSnapshot(data.snapshot);
      if (data.result?.order) {
        notify(`Order #${data.result.order.orderNumber} updated (${data.result.order.status.replace(/_/g, ' ')})`);
      }
    } catch {
      notify('Simulation request failed');
    } finally {
      setCustomerTyping(false);
      setOwnerTyping(false);
    }
  };

  const handleOrderAction = async (
    orderId: string,
    action: 'approve' | 'reject' | 'dispatch' | 'paid'
  ) => {
    if (!snapshot) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/orders/${orderId}/${action}?tenantId=${encodeURIComponent(snapshot.tenant.id)}`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }
      );
      if (res.ok) {
        notify(`Order ${action} completed`);
        await fetchSnapshot(snapshot.tenant.id);
      }
    } finally {
      setBusy(false);
    }
  };

  const startEditProduct = (p: Product) => {
    setEditingProductId(p.id);
    setProductDraft({
      retailPrice: p.retailPrice,
      wholesalePrice: p.wholesalePrice,
      stockQty: p.stockQty,
    });
  };

  const saveProduct = async (productId: string) => {
    if (!snapshot) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/products/${productId}?tenantId=${encodeURIComponent(snapshot.tenant.id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(productDraft),
        }
      );
      if (res.ok) {
        setEditingProductId(null);
        notify('Product rates & stock updated');
        await fetchSnapshot(snapshot.tenant.id);
      }
    } finally {
      setBusy(false);
    }
  };

  const saveTenantConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!snapshot) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/tenants/${snapshot.tenant.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerName: configDraft.ownerName,
          ownerPhone: configDraft.ownerPhone,
          driverName: configDraft.driverName || null,
          driverPhone: configDraft.driverPhone || null,
          upiId: configDraft.upiId,
          gstin: configDraft.gstin || null,
          freeDeliveryMinBags: Number(configDraft.freeDeliveryMinBags),
          defaultDeliveryFee: Number(configDraft.defaultDeliveryFee),
          lowStockLimit: Number(configDraft.lowStockLimit),
          sheetsWebhookUrl: configDraft.sheetsWebhookUrl || null,
        }),
      });
      if (res.ok) {
        notify('Tenant configuration saved');
        await fetchSnapshot(snapshot.tenant.id);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleResetDemo = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/demo/reset', { method: 'POST' });
      const data = await res.json();
      if (data.snapshot) {
        setSnapshot(data.snapshot);
        setActiveTenantId(data.snapshot.tenant.id);
        notify('Demo data reset to fresh seed');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    setAuthState('locked');
    setSnapshot(null);
  };

  if (authState === 'checking') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F9FC] text-[14px] text-[#64748B]">
        Loading KaryaFlow workspace…
      </div>
    );
  }

  if (authState === 'locked') {
    return (
      <PasscodeGate
        onSuccess={() => {
          setAuthState('ok');
          fetchSnapshot(activeTenantId);
        }}
      />
    );
  }

  if (!snapshot) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F9FC] text-[14px] text-[#64748B]">
        Loading tenant snapshot…
      </div>
    );
  }

  const isPreviewTenant = !snapshot.tenant.isActive;
  const filteredOrders =
    orderFilter === 'all'
      ? snapshot.orders
      : snapshot.orders.filter((o) => o.status === orderFilter);

  const navItems: Array<{ key: Tab; label: string; icon: React.ElementType; badge?: number }> = [
    { key: 'simulator', label: 'Simulator & Live', icon: LayoutDashboard },
    { key: 'map', label: 'Delivery Map', icon: MapPin },
    {
      key: 'orders',
      label: 'Orders',
      icon: ShoppingBag,
      badge: snapshot.stats.awaitingApproval || undefined,
    },
    {
      key: 'catalog',
      label: 'Catalog & Rates',
      icon: Package,
      badge: snapshot.stats.lowStockCount || undefined,
    },
    { key: 'customers', label: 'Customers', icon: Users },
    { key: 'config', label: 'Tenant & Setup', icon: Settings2 },
  ];

  return (
    <div className="flex min-h-screen bg-[#F7F9FC] text-[#0F172A]">
      {/* Slim Crisp White Sidebar (Desktop) */}
      <aside className="hidden w-[236px] shrink-0 flex-col border-r border-[#E5EAF0] bg-white lg:flex">
        <div className="flex h-14 items-center border-b border-[#E5EAF0] px-5">
          <Link href="/">
            <BrandMark />
          </Link>
        </div>

        {/* Tenant Switcher */}
        <div className="border-b border-[#E5EAF0] p-3">
          <div className="mb-1.5 px-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#64748B]">
            Workspace Tenant
          </div>
          <select
            value={activeTenantId}
            onChange={(e) => {
              setActiveTenantId(e.target.value);
              fetchSnapshot(e.target.value);
            }}
            className="h-9 w-full rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] px-2.5 text-[12.5px] font-medium text-[#0F172A] focus:border-[#0E8A4D] focus:outline-none"
          >
            {snapshot.tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} {t.isActive ? '' : '(Phase 4)'}
              </option>
            ))}
          </select>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1 p-3">
          {navItems.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={cn(
                'flex w-full items-center justify-between rounded-lg px-3 py-2 text-[13.5px] font-medium transition',
                tab === item.key
                  ? 'bg-[#E7F8EE] text-[#0E8A4D]'
                  : 'text-[#475569] hover:bg-[#F7F9FC] hover:text-[#0F172A]'
              )}
            >
              <span className="flex items-center gap-2.5">
                <item.icon className="h-4 w-4" />
                {item.label}
              </span>
              {item.badge !== undefined && (
                <span className="rounded-full bg-[#0E8A4D] px-1.5 py-[1px] text-[10.5px] font-semibold text-white tabular-nums">
                  {item.badge}
                </span>
              )}
            </button>
          ))}
        </nav>

        {/* System Health Compact Card */}
        <div className="border-t border-[#E5EAF0] p-3 text-[11.5px]">
          <div className="rounded-xl border border-[#E5EAF0] bg-[#F7F9FC] p-3 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[#64748B]">Database</span>
              <span className="font-medium text-[#0F172A]">
                {snapshot.health.dbMode === 'supabase-postgres' ||
                snapshot.health.dbMode === 'supabase-rest'
                  ? 'Supabase Live'
                  : 'Local Demo'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#64748B]">AI Engine</span>
              <span className="font-medium text-[#0F172A]">
                {snapshot.health.aiMode === 'gemini-ai-sdk'
                  ? 'Gemini AI'
                  : snapshot.health.aiMode === 'openrouter'
                    ? 'OpenRouter'
                    : 'Local Parser'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#64748B]">WhatsApp</span>
              <span className="font-medium text-[#0E8A4D]">
                {snapshot.health.whatsappMode === 'meta-cloud-api' ? 'Meta Live' : 'Simulator'}
              </span>
            </div>
          </div>

          <div className="mt-2.5 flex items-center justify-between px-1">
            <Link
              href="/"
              className="inline-flex items-center gap-1 text-[12px] text-[#64748B] hover:text-[#0F172A]"
            >
              <ArrowLeft className="h-3 w-3" /> Launch Page
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1 text-[12px] text-[#64748B] hover:text-rose-600"
            >
              <LogOut className="h-3 w-3" /> Lock
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Top Bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[#E5EAF0] bg-white/90 px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="lg:hidden">
              <Link href="/">
                <BrandMark />
              </Link>
            </div>
            <div className="hidden items-center gap-2 lg:flex">
              {snapshot.tenant.businessType === 'rice_mill' ? (
                <Wheat className="h-4 w-4 text-[#0E8A4D]" />
              ) : (
                <FlaskConical className="h-4 w-4 text-[#64748B]" />
              )}
              <h1 className="truncate text-[14.5px] font-semibold text-[#0F172A]">
                {snapshot.tenant.name}
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5EAF0] bg-[#F7F9FC] px-2.5 py-0.5 text-[11px] font-medium text-[#0E8A4D]">
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    snapshot.tenant.isActive ? 'bg-[#25D366]' : 'bg-[#94A3B8]'
                  )}
                />
                {snapshot.tenant.isActive ? 'Active Pilot' : 'Phase 4 Preview'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={`/api/export/orders.csv?tenantId=${encodeURIComponent(snapshot.tenant.id)}`}
              className="hidden items-center gap-1.5 rounded-lg border border-[#E5EAF0] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#475569] transition hover:bg-[#F7F9FC] hover:text-[#0F172A] sm:inline-flex"
            >
              <Download className="h-3.5 w-3.5" />
              Export Sheets CSV
            </a>
            <button
              type="button"
              onClick={() => fetchSnapshot(snapshot.tenant.id)}
              title="Refresh"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5EAF0] bg-white text-[#475569] transition hover:bg-[#F7F9FC]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            {snapshot.health.dbMode === 'local-demo-store' && (
              <button
                type="button"
                onClick={handleResetDemo}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5EAF0] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#475569] transition hover:bg-[#F7F9FC]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Reset Demo</span>
              </button>
            )}
          </div>
        </header>

        {/* Mobile Tab Strip */}
        <div className="flex gap-1 overflow-x-auto border-b border-[#E5EAF0] bg-white px-3 py-2 lg:hidden">
          {navItems.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium',
                tab === item.key ? 'bg-[#E7F8EE] text-[#0E8A4D]' : 'text-[#475569]'
              )}
            >
              <item.icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          ))}
        </div>

        {/* Toast */}
        {toast && (
          <div className="fixed right-5 bottom-5 z-50 rounded-xl border border-[#0E8A4D]/30 bg-[#0F172A] px-4 py-2.5 text-[13px] font-medium text-white shadow-lg">
            {toast}
          </div>
        )}

        <main className="mx-auto w-full max-w-[1260px] flex-1 p-4 sm:p-6">
          {/* Phase 4 Preview Tenant Banner */}
          {isPreviewTenant && (
            <div className="mb-5 flex flex-col items-start justify-between gap-3 rounded-xl border border-[#E5EAF0] bg-white p-4 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3">
                <FlaskConical className="mt-0.5 h-5 w-5 shrink-0 text-[#0E8A4D]" />
                <div>
                  <div className="text-[14px] font-semibold text-[#0F172A]">
                    Diagnostics Lab — Phase 4 Multi-Tenant Preview
                  </div>
                  <p className="text-[13px] text-[#475569]">
                    This read-only tenant row proves our shared schema isolates{' '}
                    <code className="rounded bg-[#F1F5F9] px-1 text-[12px]">{snapshot.tenant.id}</code>{' '}
                    from the rice mill. Lab tools activate in Phase 4 after the family demo.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveTenantId('sri-laxmi-rice-mill');
                  fetchSnapshot('sri-laxmi-rice-mill');
                }}
                className="shrink-0 rounded-lg bg-[#0E8A4D] px-3.5 py-2 text-[12.5px] font-medium text-white hover:bg-[#0B733F]"
              >
                Switch to Rice Mill
              </button>
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5">
              <div className="text-[12px] font-medium text-[#64748B]">Today&rsquo;s Orders Value</div>
              <div className="mt-1.5 text-[24px] font-semibold tracking-[-0.02em] text-[#0F172A] tabular-nums">
                {formatINR(snapshot.stats.todayRevenue)}
              </div>
              <div className="mt-1 text-[12px] text-[#475569] tabular-nums">
                {snapshot.stats.todayOrders} active orders
              </div>
            </div>
            <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5">
              <div className="text-[12px] font-medium text-[#64748B]">Awaiting Approval</div>
              <div className="mt-1.5 text-[24px] font-semibold tracking-[-0.02em] text-[#0F172A] tabular-nums">
                {snapshot.stats.awaitingApproval}
              </div>
              <div className="mt-1 text-[12px] text-[#0E8A4D]">Owner WhatsApp gate</div>
            </div>
            <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5">
              <div className="text-[12px] font-medium text-[#64748B]">Pending Payments</div>
              <div className="mt-1.5 text-[24px] font-semibold tracking-[-0.02em] text-[#0F172A] tabular-nums">
                {formatINR(snapshot.stats.pendingPaymentAmount)}
              </div>
              <div className="mt-1 text-[12px] text-[#475569] tabular-nums">
                {snapshot.stats.pendingPaymentCount} unpaid orders
              </div>
            </div>
            <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5">
              <div className="text-[12px] font-medium text-[#64748B]">Inventory Stock</div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-[24px] font-semibold tracking-[-0.02em] text-[#0F172A] tabular-nums">
                  {snapshot.stats.totalBagsInStock}
                </span>
                <span className="text-[13px] text-[#64748B]">bags</span>
              </div>
              <div
                className={cn(
                  'mt-1 inline-flex items-center gap-1 text-[12px] tabular-nums',
                  snapshot.stats.lowStockCount > 0 ? 'text-amber-700' : 'text-[#0E8A4D]'
                )}
              >
                {snapshot.stats.lowStockCount > 0 && <AlertTriangle className="h-3 w-3" />}
                {snapshot.stats.lowStockCount} low-stock SKU{snapshot.stats.lowStockCount === 1 ? '' : 's'}
              </div>
            </div>
          </div>

          {/* TAB 1: SIMULATOR & LIVE */}
          {tab === 'simulator' && (
            <div className="mt-6 space-y-6">
              {/* Mobile segmented toggle */}
              <div className="flex w-fit rounded-xl border border-[#E5EAF0] bg-white p-1 lg:hidden">
                <button
                  type="button"
                  onClick={() => setMobilePhoneTab('customer')}
                  className={cn(
                    'rounded-lg px-3.5 py-1.5 text-[12.5px] font-medium',
                    mobilePhoneTab === 'customer' ? 'bg-[#0F172A] text-white' : 'text-[#475569]'
                  )}
                >
                  Customer Phone
                </button>
                <button
                  type="button"
                  onClick={() => setMobilePhoneTab('owner')}
                  className={cn(
                    'rounded-lg px-3.5 py-1.5 text-[12.5px] font-medium',
                    mobilePhoneTab === 'owner' ? 'bg-[#0F172A] text-white' : 'text-[#475569]'
                  )}
                >
                  Owner Phone
                </button>
              </div>

              {/* Dual-Phone Simulator Stage */}
              <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5 sm:p-7 soft-grid-bg">
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-[16px] font-semibold text-[#0F172A]">
                      Interactive Dual-Phone WhatsApp Simulator
                    </h2>
                    <p className="text-[12.5px] text-[#64748B]">
                      Send a voice note, Hyderabad pin, or text on the left — approve and dispatch on the right.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5EAF0] bg-white px-3 py-1 text-[11.5px] font-medium text-[#475569]">
                    <Sparkles className="h-3.5 w-3.5 text-[#0E8A4D]" />
                    Engine:{' '}
                    <strong className="text-[#0F172A]">
                      {snapshot.health.aiMode === 'gemini-ai-sdk'
                        ? `Gemini (${snapshot.health.aiModel})`
                        : snapshot.health.aiMode === 'openrouter'
                          ? `OpenRouter (${snapshot.health.aiModel})`
                          : 'Local Multilingual Parser'}
                    </strong>
                  </span>
                </div>

                <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1fr_auto_1fr]">
                  {/* Customer Phone */}
                  <div className={cn(mobilePhoneTab !== 'customer' && 'hidden lg:block')}>
                    <PhoneMockup
                      label="Phone A · Customer View"
                      statusLabel={snapshot.messages.customerPhone}
                      avatarText="SL"
                      headerTitle={snapshot.tenant.name}
                      headerSubtitle="WhatsApp Business · online"
                      accentDotClass="bg-[#64748B]"
                      messages={snapshot.messages.customerMessages}
                      isTyping={customerTyping}
                      onButtonClick={(btn: InteractiveButton) =>
                        sendSim({ buttonId: btn.id, text: btn.title, messageType: 'interactive' }, 'customer')
                      }
                      onSendText={(text) => sendSim({ text, messageType: 'text' }, 'customer')}
                      inputPlaceholder="Order rice (TE / EN / HI)..."
                      composerExtra={
                        <div className="space-y-1.5">
                          {/* Voice note presets */}
                          <div className="flex flex-wrap gap-1">
                            {VOICE_PRESETS.map((vp) => (
                              <button
                                key={vp.label}
                                type="button"
                                onClick={() =>
                                  sendSim(
                                    {
                                      messageType: 'voice',
                                      voiceTranscript: vp.transcript,
                                      voiceDurationSec: 5,
                                    },
                                    'customer'
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-full border border-[#0E8A4D]/25 bg-white px-2 py-1 text-[10.5px] font-medium text-[#0E8A4D] transition hover:bg-[#E7F8EE]"
                              >
                                <Mic className="h-2.5 w-2.5" />
                                {vp.label}
                              </button>
                            ))}
                          </div>
                          {/* Hyderabad Location Pin */}
                          <div className="flex items-center gap-1">
                            <select
                              value={selectedLocationIdx}
                              onChange={(e) => setSelectedLocationIdx(Number(e.target.value))}
                              className="h-7 flex-1 rounded-lg border border-[#E5EAF0] bg-white px-2 text-[11px] text-[#0F172A] focus:outline-none"
                            >
                              {HYDERABAD_LOCATIONS.map((loc, idx) => (
                                <option key={loc.label} value={idx}>
                                  {loc.label}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() =>
                                sendSim(
                                  {
                                    messageType: 'location',
                                    location: HYDERABAD_LOCATIONS[selectedLocationIdx],
                                  },
                                  'customer'
                                )
                              }
                              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[#0F172A] px-2.5 text-[11px] font-medium text-white hover:bg-[#1E293B]"
                            >
                              <MapPin className="h-3 w-3" />
                              Drop Pin
                            </button>
                          </div>
                        </div>
                      }
                    />
                  </div>

                  {/* Center Sync Bridge */}
                  <div className="hidden items-center justify-center self-center lg:flex">
                    <div className="h-px w-5 border-t border-dashed border-[#94A3B8]" />
                    <div className="flex flex-col items-center gap-1 rounded-xl border border-[#E5EAF0] bg-white px-3.5 py-2.5 text-center shadow-xs">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#0E8A4D]">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#25D366]" />
                        Live Sync
                      </span>
                      <span className="text-[10px] text-[#64748B] whitespace-nowrap">
                        Hono → Agent → DB
                      </span>
                    </div>
                    <div className="h-px w-5 border-t border-dashed border-[#94A3B8]" />
                  </div>

                  {/* Owner Phone */}
                  <div className={cn(mobilePhoneTab !== 'owner' && 'hidden lg:block')}>
                    <PhoneMockup
                      label="Phone B · Owner Approval Desk"
                      statusLabel={snapshot.tenant.ownerPhone}
                      avatarText="OW"
                      headerTitle={`${snapshot.tenant.ownerName} (Owner)`}
                      headerSubtitle="AI Ops Copilot · active"
                      accentDotClass="bg-[#25D366]"
                      messages={snapshot.messages.ownerMessages}
                      isTyping={ownerTyping}
                      onButtonClick={(btn: InteractiveButton) =>
                        sendSim({ buttonId: btn.id, text: btn.title, messageType: 'interactive' }, 'owner')
                      }
                      onSendText={(text) => sendSim({ text, messageType: 'text' }, 'owner')}
                      inputPlaceholder="e.g. Sona Masoori 25kg 1490 chey"
                      composerExtra={
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap gap-1">
                            {[
                              { label: 'Today Orders', text: 'today orders' },
                              { label: 'Low Stock', text: 'low stock' },
                              { label: 'Sona → ₹1490', text: 'Sona Masoori 25kg 1490 chey' },
                            ].map((cmd) => (
                              <button
                                key={cmd.label}
                                type="button"
                                onClick={() => sendSim({ text: cmd.text, messageType: 'text' }, 'owner')}
                                className="rounded-full border border-[#E5EAF0] bg-white px-2.5 py-1 text-[10.5px] font-medium text-[#475569] transition hover:border-[#0E8A4D]/40 hover:text-[#0E8A4D]"
                              >
                                {cmd.label}
                              </button>
                            ))}
                          </div>
                          <div className="flex h-7 items-center px-1 text-[11px] text-[#64748B]">
                            Tip: Try <span className="mx-1 font-mono text-[10.5px] text-[#0F172A]">Basmati stock 40</span> or tap Approve above.
                          </div>
                        </div>
                      }
                    />
                  </div>
                </div>
              </div>

              {/* Driver Dispatch Log + Activity Feed + Job Log */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                {/* Driver alerts */}
                <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5">
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-[14px] font-semibold text-[#0F172A]">
                      <Truck className="h-4 w-4 text-[#0E8A4D]" />
                      Driver Dispatch Log
                    </h3>
                    <span className="text-[11px] text-[#64748B]">
                      {snapshot.tenant.driverName || 'No driver'}
                    </span>
                  </div>
                  <div className="mt-3 space-y-2 max-h-[220px] overflow-y-auto">
                    {snapshot.messages.driverMessages.map((dm: ChatMessage) => (
                      <div
                        key={dm.id}
                        className="rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] p-2.5 text-[12px] text-[#334155] whitespace-pre-line"
                      >
                        {dm.content.replace(/\*/g, '')}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Live Activity */}
                <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5">
                  <h3 className="flex items-center gap-2 text-[14px] font-semibold text-[#0F172A]">
                    <Activity className="h-4 w-4 text-[#0E8A4D]" />
                    Live Event Stream
                  </h3>
                  <div className="mt-3 space-y-2 max-h-[220px] overflow-y-auto">
                    {snapshot.events.slice(0, 8).map((ev) => (
                      <div
                        key={ev.id}
                        className="flex items-start justify-between gap-2 border-b border-[#F1F5F9] pb-2 text-[12px]"
                      >
                        <span className="text-[#334155]">{ev.summary}</span>
                        <span className="shrink-0 tabular-nums text-[10.5px] text-[#94A3B8]">
                          {formatDateShort(ev.createdAt).split(',')[1]}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Job Log */}
                <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5">
                  <h3 className="flex items-center gap-2 text-[14px] font-semibold text-[#0F172A]">
                    <Database className="h-4 w-4 text-[#0E8A4D]" />
                    Async Job Logs
                  </h3>
                  <div className="mt-3 space-y-2 max-h-[220px] overflow-y-auto">
                    {snapshot.jobs.slice(0, 8).map((job) => (
                      <div
                        key={job.id}
                        className="rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] px-3 py-2 text-[12px]"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-[11px] font-semibold text-[#0F172A]">
                            {job.jobType}
                          </span>
                          <span className="rounded-full bg-[#E7F8EE] px-2 py-[1px] text-[10px] font-semibold text-[#0E8A4D] tabular-nums">
                            {job.durationMs}ms
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11.5px] text-[#64748B]">{job.detail}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 1B: LIVE HYDERABAD DELIVERY MAP (UBER-STYLE!) */}
          {tab === 'map' && (() => {
            const geoOrders = snapshot.orders.filter(
              (o) => o.deliveryLat != null && o.deliveryLng != null && o.status !== 'rejected'
            );
            const selectedOrder = geoOrders.find((o) => o.id === selectedMapOrderId) || geoOrders[0] || null;
            const markers: MapMarkerPin[] = [
              {
                id: 'mill',
                lat: DEFAULT_MILL_COORDS.lat,
                lng: DEFAULT_MILL_COORDS.lng,
                label: snapshot.tenant.name,
                sublabel: 'Dispatch Hub',
                kind: 'mill',
              },
              ...geoOrders.map((o) => ({
                id: o.id,
                lat: o.deliveryLat!,
                lng: o.deliveryLng!,
                label: `#${o.orderNumber} · ${o.customerName}`,
                sublabel: `${o.deliveryArea || ''} · ${formatINR(o.totalAmount)}`,
                kind:
                  o.status === 'awaiting_approval'
                    ? ('awaiting' as const)
                    : o.status === 'approved'
                      ? ('approved' as const)
                      : o.status === 'out_for_delivery'
                        ? ('out_for_delivery' as const)
                        : ('delivered' as const),
                onClick: () => setSelectedMapOrderId(o.id),
              })),
            ];
            const routePoints =
              selectedOrder && selectedOrder.deliveryLat != null && selectedOrder.deliveryLng != null
                ? [
                    DEFAULT_MILL_COORDS,
                    { lat: selectedOrder.deliveryLat, lng: selectedOrder.deliveryLng },
                  ]
                : [];

            return (
              <div className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-[1.45fr_0.55fr]">
                <div className="rounded-2xl border border-[#E5EAF0] bg-white p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-[16px] font-semibold text-[#0F172A]">
                        Hyderabad Dispatch Board
                      </h2>
                      <p className="text-[12.5px] text-[#64748B]">
                        Free OpenStreetMap drop pins from WhatsApp · tap Google Maps for turn-by-turn route.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#64748B]">
                      <span>🌾 Mill</span>
                      <span>⏳ Pending</span>
                      <span>📦 Approved</span>
                      <span>📍 Out for Delivery</span>
                    </div>
                  </div>
                  <DeliveryMap
                    markers={markers}
                    routePoints={routePoints}
                    selectedId={selectedOrder?.id || null}
                    heightClass="h-[480px]"
                  />
                </div>

                <div className="rounded-2xl border border-[#E5EAF0] bg-white p-4 space-y-3">
                  <h3 className="text-[14px] font-semibold text-[#0F172A]">
                    Active Drop Pins ({geoOrders.length})
                  </h3>
                  <div className="space-y-2.5 max-h-[465px] overflow-y-auto wa-scroll pr-1">
                    {geoOrders.length === 0 && (
                      <div className="rounded-xl border border-[#E5EAF0] bg-[#F7F9FC] p-4 text-[12.5px] text-[#64748B]">
                        No orders with GPS pins yet. Drop a pin in WhatsApp to see it live here!
                      </div>
                    )}
                    {geoOrders.map((o) => {
                      const active = selectedOrder?.id === o.id;
                      return (
                        <div
                          key={o.id}
                          onClick={() => setSelectedMapOrderId(o.id)}
                          className={cn(
                            'cursor-pointer rounded-xl border p-3.5 transition',
                            active
                              ? 'border-[#0E8A4D] bg-[#E7F8EE]/50'
                              : 'border-[#E5EAF0] bg-[#F7F9FC] hover:bg-white'
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13px] font-semibold text-[#0F172A]">
                              #{o.orderNumber}
                            </span>
                            <span
                              className={cn(
                                'rounded-full border px-2 py-[1px] text-[10px] font-semibold capitalize',
                                STATUS_STYLE[o.status]
                              )}
                            >
                              {o.status.replace(/_/g, ' ')}
                            </span>
                          </div>
                          <div className="mt-1 text-[12.5px] font-medium text-[#0F172A]">
                            {o.customerName}
                          </div>
                          <div className="text-[11.5px] text-[#475569]">
                            {o.customerPhone}
                          </div>
                          <div className="text-[11.5px] text-[#64748B]">
                            {o.deliveryArea} · {formatINR(o.totalAmount)} ({o.paymentMethod.toUpperCase()})
                          </div>
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            <a
                              href={`https://www.google.com/maps/dir/?api=1&destination=${o.deliveryLat},${o.deliveryLng}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 rounded-md bg-[#0E8A4D] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#0B733F]"
                            >
                              <MapPin className="h-3 w-3" /> Google Maps <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                            <a
                              href={`tel:${o.customerPhone}`}
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 rounded-md border border-[#E5EAF0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#475569] hover:text-[#0F172A]"
                            >
                              Call
                            </a>
                            {o.status === 'out_for_delivery' && (
                              <button
                                type="button"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  await fetch(
                                    `/api/orders/${o.id}/deliver?tenantId=${encodeURIComponent(snapshot.tenant.id)}`,
                                    { method: 'POST' }
                                  );
                                  fetchSnapshot(snapshot.tenant.id);
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-[#0E8A4D]/30 bg-[#E7F8EE] px-2.5 py-1 text-[11px] font-medium text-[#0E8A4D] hover:bg-[#D1F2E0]"
                              >
                                <CheckCircle2 className="h-3 w-3" /> Mark Delivered
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* TAB 2: ORDERS */}
          {tab === 'orders' && (
            <div className="mt-6 rounded-2xl border border-[#E5EAF0] bg-white p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-[16px] font-semibold text-[#0F172A]">Orders Ledger</h2>
                <div className="flex flex-wrap gap-1.5">
                  {['all', 'awaiting_approval', 'approved', 'out_for_delivery', 'delivered', 'rejected'].map(
                    (st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setOrderFilter(st)}
                        className={cn(
                          'rounded-full border px-3 py-1 text-[11.5px] font-medium capitalize transition',
                          orderFilter === st
                            ? 'border-[#0F172A] bg-[#0F172A] text-white'
                            : 'border-[#E5EAF0] bg-[#F7F9FC] text-[#475569] hover:text-[#0F172A]'
                        )}
                      >
                        {st.replace(/_/g, ' ')}
                      </button>
                    )
                  )}
                </div>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[#E5EAF0] text-[11.5px] font-semibold uppercase tracking-wider text-[#64748B]">
                      <th className="py-3 pr-4">Order</th>
                      <th className="py-3 pr-4">Customer / Area</th>
                      <th className="py-3 pr-4">Items</th>
                      <th className="py-3 pr-4 text-right">Total</th>
                      <th className="py-3 pr-4">Status</th>
                      <th className="py-3 pr-4">Payment</th>
                      <th className="py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {filteredOrders.map((o) => (
                      <tr key={o.id} className="hover:bg-[#F7F9FC]/70">
                        <td className="py-3.5 pr-4">
                          <div className="font-semibold text-[#0F172A]">{o.orderNumber}</div>
                          <div className="text-[11px] text-[#64748B] tabular-nums">
                            {formatDateShort(o.createdAt)}
                          </div>
                        </td>
                        <td className="py-3.5 pr-4">
                          <div className="font-medium text-[#0F172A]">{o.customerName}</div>
                          <div className="text-[11.5px] text-[#64748B]">{o.deliveryArea || o.customerPhone}</div>
                        </td>
                        <td className="py-3.5 pr-4 text-[12.5px] text-[#475569]">
                          {o.items.map((i) => `${i.qty}× ${i.productName} (${i.unitLabel})`).join(', ')}
                        </td>
                        <td className="py-3.5 pr-4 text-right font-semibold text-[#0F172A] tabular-nums">
                          {formatINR(o.totalAmount)}
                        </td>
                        <td className="py-3.5 pr-4">
                          <span
                            className={cn(
                              'inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize',
                              STATUS_STYLE[o.status]
                            )}
                          >
                            {o.status.replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td className="py-3.5 pr-4 text-[12px]">
                          <span
                            className={cn(
                              'font-semibold uppercase',
                              o.paymentStatus === 'paid' ? 'text-[#0E8A4D]' : 'text-amber-700'
                            )}
                          >
                            {o.paymentStatus}
                          </span>
                          <span className="ml-1 text-[#64748B]">({o.paymentMethod})</span>
                        </td>
                        <td className="py-3.5 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {o.status === 'awaiting_approval' && (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleOrderAction(o.id, 'approve')}
                                  className="rounded-md bg-[#0E8A4D] px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-[#0B733F]"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleOrderAction(o.id, 'reject')}
                                  className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11.5px] font-medium text-rose-700 hover:bg-rose-100"
                                >
                                  Reject
                                </button>
                              </>
                            )}
                            {o.status === 'approved' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleOrderAction(o.id, 'dispatch')}
                                className="rounded-md bg-[#0F172A] px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-[#1E293B]"
                              >
                                Dispatch
                              </button>
                            )}
                            {o.paymentStatus === 'unpaid' && o.status !== 'rejected' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleOrderAction(o.id, 'paid')}
                                className="rounded-md border border-[#E5EAF0] bg-white px-2.5 py-1 text-[11.5px] font-medium text-[#0E8A4D] hover:bg-[#E7F8EE]"
                              >
                                Mark Paid
                              </button>
                            )}
                            {o.status === 'out_for_delivery' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  await fetch(
                                    `/api/orders/${o.id}/deliver?tenantId=${encodeURIComponent(snapshot.tenant.id)}`,
                                    { method: 'POST' }
                                  );
                                  fetchSnapshot(snapshot.tenant.id);
                                }}
                                className="rounded-md bg-[#0E8A4D] px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-[#0B733F]"
                              >
                                Mark Delivered
                              </button>
                            )}
                            {o.deliveryLat != null && o.deliveryLng != null && (
                              <a
                                href={`https://www.google.com/maps/dir/?api=1&destination=${o.deliveryLat},${o.deliveryLng}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-md border border-[#0E8A4D]/30 bg-[#E7F8EE] px-2.5 py-1 text-[11.5px] font-medium text-[#0E8A4D] hover:bg-[#D1F2E0]"
                              >
                                <MapPin className="h-3 w-3" /> Maps
                              </a>
                            )}
                            <a
                              href={`/api/orders/${o.id}/invoice?tenantId=${encodeURIComponent(snapshot.tenant.id)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-[#E5EAF0] bg-white px-2.5 py-1 text-[11.5px] font-medium text-[#475569] hover:text-[#0F172A]"
                            >
                              PDF <ExternalLink className="h-3 w-3" />
                            </a>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: CATALOG & RATES */}
          {tab === 'catalog' && (
            <div className="mt-6 rounded-2xl border border-[#E5EAF0] bg-white p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-[16px] font-semibold text-[#0F172A]">Rice Catalog &amp; Daily Rates</h2>
                  <p className="text-[12.5px] text-[#64748B]">
                    Changes save instantly and reflect in both WhatsApp phones.
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[#E5EAF0] text-[11.5px] font-semibold uppercase tracking-wider text-[#64748B]">
                      <th className="py-3 pr-4">Variety / SKU</th>
                      <th className="py-3 pr-4">Bag Size</th>
                      <th className="py-3 pr-4 text-right">Retail (₹)</th>
                      <th className="py-3 pr-4 text-right">Wholesale (₹)</th>
                      <th className="py-3 pr-4 text-right">Stock</th>
                      <th className="py-3 text-right">Edit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {snapshot.products.map((p) => {
                      const editing = editingProductId === p.id;
                      const low = p.stockQty <= snapshot.tenant.lowStockLimit;
                      return (
                        <tr key={p.id}>
                          <td className="py-3.5 pr-4">
                            <div className="font-semibold text-[#0F172A]">{p.name}</div>
                            <div className="font-mono text-[11px] text-[#64748B]">{p.sku}</div>
                          </td>
                          <td className="py-3.5 pr-4 text-[#475569]">{p.unitLabel}</td>
                          <td className="py-3.5 pr-4 text-right tabular-nums">
                            {editing ? (
                              <input
                                type="number"
                                value={productDraft.retailPrice}
                                onChange={(e) =>
                                  setProductDraft((d) => ({ ...d, retailPrice: Number(e.target.value) }))
                                }
                                className="h-8 w-24 rounded border border-[#CBD5E1] px-2 text-right"
                              />
                            ) : (
                              <span className="font-semibold text-[#0F172A]">{formatINR(p.retailPrice)}</span>
                            )}
                          </td>
                          <td className="py-3.5 pr-4 text-right tabular-nums">
                            {editing ? (
                              <input
                                type="number"
                                value={productDraft.wholesalePrice}
                                onChange={(e) =>
                                  setProductDraft((d) => ({ ...d, wholesalePrice: Number(e.target.value) }))
                                }
                                className="h-8 w-24 rounded border border-[#CBD5E1] px-2 text-right"
                              />
                            ) : (
                              <span className="font-medium text-[#0E8A4D]">
                                {formatINR(p.wholesalePrice)}{' '}
                                <span className="text-[11px] text-[#64748B]">({p.wholesaleMinQty}+)</span>
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 pr-4 text-right tabular-nums">
                            {editing ? (
                              <input
                                type="number"
                                value={productDraft.stockQty}
                                onChange={(e) =>
                                  setProductDraft((d) => ({ ...d, stockQty: Number(e.target.value) }))
                                }
                                className="h-8 w-20 rounded border border-[#CBD5E1] px-2 text-right"
                              />
                            ) : (
                              <span
                                className={cn(
                                  'inline-flex rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold',
                                  low ? 'bg-amber-50 text-amber-700' : 'bg-[#F1F5F9] text-[#0F172A]'
                                )}
                              >
                                {p.stockQty} bags
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 text-right">
                            {editing ? (
                              <div className="inline-flex gap-1.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => saveProduct(p.id)}
                                  className="rounded-md bg-[#0E8A4D] px-2.5 py-1 text-[11.5px] font-medium text-white"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingProductId(null)}
                                  className="rounded-md border border-[#E5EAF0] px-2.5 py-1 text-[11.5px] text-[#64748B]"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => startEditProduct(p)}
                                className="rounded-md border border-[#E5EAF0] bg-white px-3 py-1 text-[12px] font-medium text-[#475569] hover:text-[#0F172A]"
                              >
                                Edit
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 4: CUSTOMERS */}
          {tab === 'customers' && (
            <div className="mt-6 rounded-2xl border border-[#E5EAF0] bg-white p-5 sm:p-6">
              <h2 className="text-[16px] font-semibold text-[#0F172A]">Buyers &amp; Delivery Pins</h2>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[#E5EAF0] text-[11.5px] font-semibold uppercase tracking-wider text-[#64748B]">
                      <th className="py-3 pr-4">Name</th>
                      <th className="py-3 pr-4">WhatsApp</th>
                      <th className="py-3 pr-4">Type</th>
                      <th className="py-3 pr-4">Area</th>
                      <th className="py-3">Address</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {snapshot.customers.map((c) => (
                      <tr key={c.id}>
                        <td className="py-3.5 pr-4 font-semibold text-[#0F172A]">{c.name}</td>
                        <td className="py-3.5 pr-4 font-mono text-[12px] text-[#475569]">{c.phone}</td>
                        <td className="py-3.5 pr-4">
                          <span
                            className={cn(
                              'rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize',
                              c.customerType === 'wholesale'
                                ? 'bg-[#E7F8EE] text-[#0E8A4D]'
                                : 'bg-[#F1F5F9] text-[#475569]'
                            )}
                          >
                            {c.customerType}
                          </span>
                        </td>
                        <td className="py-3.5 pr-4 text-[#475569]">{c.area || '—'}</td>
                        <td className="py-3.5 text-[#64748B]">{c.address || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 5: TENANT CONFIG & SETUP */}
          {tab === 'config' && (
            <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[1.2fr_0.8fr]">
              <form
                onSubmit={saveTenantConfig}
                className="rounded-2xl border border-[#E5EAF0] bg-white p-6 space-y-4"
              >
                <div>
                  <h2 className="text-[16px] font-semibold text-[#0F172A]">
                    Tenant Configuration ({snapshot.tenant.id})
                  </h2>
                  <p className="text-[12.5px] text-[#64748B]">
                    Config-driven settings stored per business — zero code changes required.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[12px] font-medium text-[#475569]">Owner Name</label>
                    <input
                      value={configDraft.ownerName}
                      onChange={(e) => setConfigDraft((d) => ({ ...d, ownerName: e.target.value }))}
                      className="h-9 w-full rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] px-3 text-[13px] focus:border-[#0E8A4D] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-medium text-[#475569]">Owner WhatsApp</label>
                    <input
                      value={configDraft.ownerPhone}
                      onChange={(e) => setConfigDraft((d) => ({ ...d, ownerPhone: e.target.value }))}
                      className="h-9 w-full rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] px-3 text-[13px] font-mono focus:border-[#0E8A4D] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-medium text-[#475569]">Driver Name</label>
                    <input
                      value={configDraft.driverName}
                      onChange={(e) => setConfigDraft((d) => ({ ...d, driverName: e.target.value }))}
                      className="h-9 w-full rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] px-3 text-[13px] focus:border-[#0E8A4D] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-medium text-[#475569]">Driver WhatsApp</label>
                    <input
                      value={configDraft.driverPhone}
                      onChange={(e) => setConfigDraft((d) => ({ ...d, driverPhone: e.target.value }))}
                      className="h-9 w-full rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] px-3 text-[13px] font-mono focus:border-[#0E8A4D] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-medium text-[#475569]">UPI ID (for QR bill)</label>
                    <input
                      value={configDraft.upiId}
                      onChange={(e) => setConfigDraft((d) => ({ ...d, upiId: e.target.value }))}
                      className="h-9 w-full rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] px-3 text-[13px] font-mono focus:border-[#0E8A4D] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-medium text-[#475569]">GSTIN (optional)</label>
                    <input
                      value={configDraft.gstin}
                      placeholder="Leave blank for simple bill"
                      onChange={(e) => setConfigDraft((d) => ({ ...d, gstin: e.target.value }))}
                      className="h-9 w-full rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] px-3 text-[13px] font-mono focus:border-[#0E8A4D] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-medium text-[#475569]">
                      Free Delivery Min Bags
                    </label>
                    <input
                      type="number"
                      value={configDraft.freeDeliveryMinBags}
                      onChange={(e) =>
                        setConfigDraft((d) => ({ ...d, freeDeliveryMinBags: Number(e.target.value) }))
                      }
                      className="h-9 w-full rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] px-3 text-[13px] focus:border-[#0E8A4D] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-medium text-[#475569]">
                      Default Delivery Fee (₹)
                    </label>
                    <input
                      type="number"
                      value={configDraft.defaultDeliveryFee}
                      onChange={(e) =>
                        setConfigDraft((d) => ({ ...d, defaultDeliveryFee: Number(e.target.value) }))
                      }
                      className="h-9 w-full rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] px-3 text-[13px] focus:border-[#0E8A4D] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[12px] font-medium text-[#475569]">
                    Optional Google Sheets Webhook URL
                  </label>
                  <input
                    value={configDraft.sheetsWebhookUrl}
                    placeholder="https://script.google.com/macros/s/..."
                    onChange={(e) =>
                      setConfigDraft((d) => ({ ...d, sheetsWebhookUrl: e.target.value }))
                    }
                    className="h-9 w-full rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] px-3 text-[13px] font-mono focus:border-[#0E8A4D] focus:bg-white focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-[#0E8A4D] px-5 py-2.5 text-[13.5px] font-medium text-white transition hover:bg-[#0B733F] disabled:opacity-60"
                >
                  Save Tenant Config
                </button>
              </form>

              <div className="space-y-4">
                <div className="rounded-2xl border border-[#E5EAF0] bg-white p-6">
                  <h3 className="text-[14.5px] font-semibold text-[#0F172A]">Enabled Agent Tools</h3>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {snapshot.tenant.enabledTools.map((t) => (
                      <span
                        key={t}
                        className="rounded-md border border-[#E5EAF0] bg-[#F7F9FC] px-2.5 py-1 font-mono text-[11.5px] text-[#0F172A]"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl border border-[#E5EAF0] bg-white p-6">
                  <h3 className="text-[14.5px] font-semibold text-[#0F172A]">Free-Tier Connections</h3>
                  <ul className="mt-3 space-y-2.5 text-[12.5px] text-[#475569]">
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0E8A4D]" />
                      <span>
                        <strong>Supabase Postgres:</strong>{' '}
                        {snapshot.health.dbMode === 'supabase-postgres'
                          ? 'Connected live via Drizzle ORM'
                          : 'Set DATABASE_URL in .env.local & run npm run db:push'}
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0E8A4D]" />
                      <span>
                        <strong>Gemini 2.5 Flash (Free Tier):</strong>{' '}
                        {snapshot.health.aiMode === 'gemini-ai-sdk'
                          ? 'Live Vercel AI SDK tool calling active'
                          : 'Set GOOGLE_GENERATIVE_AI_API_KEY in .env.local'}
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0E8A4D]" />
                      <span>
                        <strong>Meta WhatsApp Webhook:</strong>{' '}
                        <code className="rounded bg-[#F1F5F9] px-1 text-[11px]">
                          /api/webhooks/whatsapp
                        </code>
                      </span>
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
