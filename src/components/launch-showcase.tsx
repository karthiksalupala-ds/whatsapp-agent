'use client';

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  FlaskConical,
  Wheat,
  Sparkles,
  Truck,
  FileText,
  Mic,
  MapPin,
} from 'lucide-react';
import Link from 'next/link';
import { PhoneMockup } from './phone-mockup';
import { cn } from '@/lib/utils';
import type { ChatMessage } from '@/lib/types';

type TabKey = 'rice_mill' | 'diagnostics_lab';

const RICE_MILL_CUSTOMER: ChatMessage[] = [
  {
    id: 'lp_rc_1',
    tenantId: 'demo',
    phone: '+91',
    role: 'customer',
    direction: 'inbound',
    content: '6 bags Sona Masoori 25kg kavali, Kukatpally shop ki pampandi.',
    messageType: 'voice',
    meta: { transcribedFromVoice: true, voiceDurationSec: 5 },
    createdAt: '2026-12-28T05:10:00.000Z',
  },
  {
    id: 'lp_rc_2',
    tenantId: 'demo',
    phone: '+91',
    role: 'agent',
    direction: 'outbound',
    content:
      '🧾 *Order Summary*\n• 6× *Sona Masoori (Old)* (25kg)\n  ₹1,380/bag [WHOLESALE] = *₹8,280*\nDelivery: *FREE* (5+ bags)\nTap *Confirm* to send to owner.',
    messageType: 'interactive',
    meta: {
      engine: 'gemini',
      buttons: [
        { id: 'c1', title: 'Confirm (UPI)' },
        { id: 'c2', title: 'Confirm (COD)' },
      ],
    },
    createdAt: '2026-12-28T05:11:00.000Z',
  },
  {
    id: 'lp_rc_3',
    tenantId: 'demo',
    phone: '+91',
    role: 'customer',
    direction: 'inbound',
    content: '📍 Kukatpally Housing Board (KPHB)',
    messageType: 'location',
    meta: { location: { lat: 17.4948, lng: 78.3996, label: 'KPHB Phase 3, Hyderabad' } },
    createdAt: '2026-12-28T05:11:40.000Z',
  },
  {
    id: 'lp_rc_4',
    tenantId: 'demo',
    phone: '+91',
    role: 'agent',
    direction: 'outbound',
    content:
      '🎉 *Order #SLM-104 Approved!*\nTotal Payable: *₹8,280* · FREE Delivery\nPDF Bill + scannable UPI QR attached below.',
    messageType: 'document',
    meta: {
      engine: 'gemini',
      invoiceUrl: '/api/orders/ord_103/invoice?tenantId=sri-laxmi-rice-mill',
      invoiceFilename: 'SLM-104-bill.pdf',
    },
    createdAt: '2026-12-28T05:12:30.000Z',
  },
];

const RICE_MILL_OWNER: ChatMessage[] = [
  {
    id: 'lp_ro_1',
    tenantId: 'demo',
    phone: '+91',
    role: 'agent',
    direction: 'outbound',
    content:
      '🔔 *New Order #SLM-104*\nCustomer: Venkatesh Kirana\nArea: KPHB Phase 3, Hyderabad\n• 6× Sona Masoori 25kg @ ₹1,380\n*Total: ₹8,280* (UPI)',
    messageType: 'interactive',
    meta: {
      engine: 'system',
      buttons: [
        { id: 'a1', title: 'Approve SLM-104' },
        { id: 'a2', title: 'Reject' },
      ],
    },
    createdAt: '2026-12-28T05:11:55.000Z',
  },
  {
    id: 'lp_ro_2',
    tenantId: 'demo',
    phone: '+91',
    role: 'owner',
    direction: 'inbound',
    content: 'Approved #SLM-104 · Send bill & dispatch',
    messageType: 'interactive',
    meta: null,
    createdAt: '2026-12-28T05:12:15.000Z',
  },
  {
    id: 'lp_ro_3',
    tenantId: 'demo',
    phone: '+91',
    role: 'agent',
    direction: 'outbound',
    content:
      '✅ *Done!* PDF bill + UPI QR sent to buyer, stock deducted (64 → 58 bags), and tempo driver notified.',
    messageType: 'text',
    meta: { engine: 'system' },
    createdAt: '2026-12-28T05:12:35.000Z',
  },
];

const LAB_CUSTOMER: ChatMessage[] = [
  {
    id: 'lp_lc_1',
    tenantId: 'lab',
    phone: '+91',
    role: 'customer',
    direction: 'inbound',
    content: 'CBC + Thyroid Profile test kavali. Repu morning 7:30 AM home sample possible ah?',
    messageType: 'voice',
    meta: { transcribedFromVoice: true, voiceDurationSec: 6 },
    createdAt: '2026-12-28T05:10:00.000Z',
  },
  {
    id: 'lp_lc_2',
    tenantId: 'lab',
    phone: '+91',
    role: 'agent',
    direction: 'outbound',
    content:
      '🧪 *Home Collection Quote (Preview)*\n• Complete Blood Count (CBC): ₹350\n• Thyroid Profile (T3/T4/TSH): ₹550\nSlot: *Tomorrow 7:30 AM* (Fasting advised)\n*Total: ₹900*',
    messageType: 'interactive',
    meta: {
      engine: 'gemini',
      buttons: [
        { id: 'l1', title: 'Book Slot' },
        { id: 'l2', title: 'Upload Rx' },
      ],
    },
    createdAt: '2026-12-28T05:11:10.000Z',
  },
  {
    id: 'lp_lc_3',
    tenantId: 'lab',
    phone: '+91',
    role: 'agent',
    direction: 'outbound',
    content:
      '✅ *Slot Confirmed!* Phlebotomist assigned. Once lab signs off, your verified PDF report arrives with OTP check.\n_Note: Booking assistant only — no medical interpretation._',
    messageType: 'text',
    meta: { engine: 'system' },
    createdAt: '2026-12-28T05:12:15.000Z',
  },
];

const LAB_OWNER: ChatMessage[] = [
  {
    id: 'lp_lo_1',
    tenantId: 'lab',
    phone: '+91',
    role: 'agent',
    direction: 'outbound',
    content:
      '🩺 *New Home Collection #DD-208*\nTests: CBC + Thyroid Profile (₹900)\nSlot: Tomorrow, 7:30 AM\nArea: Miyapur, Hyderabad',
    messageType: 'interactive',
    meta: {
      engine: 'system',
      buttons: [{ id: 'lo1', title: 'Assign Phlebotomist' }],
    },
    createdAt: '2026-12-28T05:11:45.000Z',
  },
  {
    id: 'lp_lo_2',
    tenantId: 'lab',
    phone: '+91',
    role: 'agent',
    direction: 'outbound',
    content:
      '📦 Route dispatched to staff. Patient will get verified PDF report only after OTP confirmation.',
    messageType: 'text',
    meta: { engine: 'system' },
    createdAt: '2026-12-28T05:12:25.000Z',
  },
];

export function LaunchShowcase() {
  const [tab, setTab] = useState<TabKey>('rice_mill');

  return (
    <section id="live-preview" className="relative border-y border-[#E5EAF0] bg-[#F7F9FC] py-20 lg:py-24">
      <div className="mx-auto max-w-[1220px] px-5 sm:px-8">
        {/* Dual-tone section header + Linear-style pill tabs */}
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-[650px]">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[#E5EAF0] bg-white px-3 py-1 text-[12px] font-medium text-[#475569]">
              <Sparkles className="h-3.5 w-3.5 text-[#0E8A4D]" />
              One engine. Swappable business tools.
            </div>
            <h2 className="text-[clamp(1.75rem,3vw,2.5rem)] font-semibold leading-[1.12] tracking-[-0.025em] text-[#0F172A]">
              Watch both phones move in lockstep.{' '}
              <span className="text-[#64748B]">
                Same core webhook, AI loop, and approval flow across completely different businesses.
              </span>
            </h2>
          </div>

          <div className="inline-flex w-fit items-center gap-1 rounded-xl border border-[#E5EAF0] bg-white p-1 shadow-xs">
            <button
              type="button"
              onClick={() => setTab('rice_mill')}
              className={cn(
                'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-[13px] font-medium transition',
                tab === 'rice_mill'
                  ? 'bg-[#0F172A] text-white shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              )}
            >
              <Wheat className="h-3.5 w-3.5" />
              Rice Mill
              <span
                className={cn(
                  'rounded-full px-1.5 py-[1px] text-[10px] font-semibold',
                  tab === 'rice_mill' ? 'bg-[#25D366]/20 text-[#86EFAC]' : 'bg-[#E7F8EE] text-[#0E8A4D]'
                )}
              >
                Live Pilot
              </span>
            </button>
            <button
              type="button"
              onClick={() => setTab('diagnostics_lab')}
              className={cn(
                'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-[13px] font-medium transition',
                tab === 'diagnostics_lab'
                  ? 'bg-[#0F172A] text-white shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              )}
            >
              <FlaskConical className="h-3.5 w-3.5" />
              Diagnostics Lab
              <span
                className={cn(
                  'rounded-full px-1.5 py-[1px] text-[10px] font-semibold',
                  tab === 'diagnostics_lab' ? 'bg-white/15 text-white' : 'bg-[#F1F5F9] text-[#64748B]'
                )}
              >
                Phase 4
              </span>
            </button>
          </div>
        </div>

        {/* Dual phone showcase frame */}
        <AnimatePresence mode="wait">
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
            className="mt-10 rounded-2xl border border-[#E5EAF0] bg-white p-6 sm:p-8 lg:p-10 soft-grid-bg"
          >
            <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-[1fr_auto_1fr] lg:gap-6">
              <PhoneMockup
                compact
                label="Customer WhatsApp"
                statusLabel={tab === 'rice_mill' ? 'Voice + Location Pin' : 'Voice + Rx Preview'}
                avatarText={tab === 'rice_mill' ? 'SL' : 'DD'}
                headerTitle={tab === 'rice_mill' ? 'Sri Laxmi Rice Mill' : 'Deccan Diagnostics Lab'}
                headerSubtitle="Official WhatsApp · online"
                accentDotClass="bg-[#64748B]"
                messages={tab === 'rice_mill' ? RICE_MILL_CUSTOMER : LAB_CUSTOMER}
              />

              {/* Sync bridge indicator */}
              <div className="flex flex-row items-center justify-center gap-2 lg:flex-col">
                <div className="hidden h-12 w-px border-l border-dashed border-[#CBD5E1] lg:block" />
                <div className="flex flex-col items-center gap-1 rounded-xl border border-[#E5EAF0] bg-white px-3.5 py-2.5 shadow-xs">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#0E8A4D]">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#25D366]" />
                    KaryaFlow Core
                  </span>
                  <span className="text-[10.5px] text-[#64748B] tabular-nums">
                    Webhook → Tool Call → DB
                  </span>
                </div>
                <div className="hidden h-12 w-px border-l border-dashed border-[#CBD5E1] lg:block" />
              </div>

              <PhoneMockup
                compact
                label={tab === 'rice_mill' ? 'Owner Approval Desk' : 'Lab Staff Desk'}
                statusLabel="One-tap actions"
                avatarText={tab === 'rice_mill' ? 'RR' : 'LD'}
                headerTitle={tab === 'rice_mill' ? 'Owner · Ramesh Rao' : 'Lab Dispatch Desk'}
                headerSubtitle="AI Ops Copilot · active"
                accentDotClass="bg-[#25D366]"
                messages={tab === 'rice_mill' ? RICE_MILL_OWNER : LAB_OWNER}
              />
            </div>

            {/* Bottom workflow strip */}
            <div className="mt-8 flex flex-col items-start justify-between gap-4 border-t border-[#E5EAF0] pt-6 sm:flex-row sm:items-center">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px] font-medium text-[#475569]">
                <span className="inline-flex items-center gap-1.5">
                  <Mic className="h-3.5 w-3.5 text-[#0E8A4D]" /> Telugu / Hindi / Tenglish
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-[#0E8A4D]" /> Hyderabad pin capture
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-[#0E8A4D]" />{' '}
                  {tab === 'rice_mill' ? 'Real PDF Bill + UPI QR' : 'Verified Report Delivery'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Truck className="h-3.5 w-3.5 text-[#0E8A4D]" />{' '}
                  {tab === 'rice_mill' ? 'Driver tempo alert' : 'Phlebotomist dispatch'}
                </span>
              </div>

              {tab === 'rice_mill' ? (
                <Link
                  href="/dashboard"
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#0E8A4D] px-4 py-2 text-[13px] font-medium text-white transition hover:bg-[#0B733F]"
                >
                  Try it interactively
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] px-3.5 py-2 text-[12.5px] font-medium text-[#64748B]">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#0E8A4D]" />
                  Planned after Rice Mill demo (Phase 4)
                </span>
              )}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </section>
  );
}
