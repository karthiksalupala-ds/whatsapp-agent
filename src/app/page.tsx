import React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  Database,
  FileText,
  Layers,
  Mic,
  ShieldCheck,
  Sparkles,
  Truck,
  Wheat,
  FlaskConical,
  Globe,
  ArrowUpRight,
  BadgeCheck,
} from 'lucide-react';
import { BrandMark } from '@/components/brand-mark';
import { LaunchShowcase } from '@/components/launch-showcase';

const ROADMAP_PHASES = [
  {
    phase: 'Phase 1',
    title: 'Rice Mill WhatsApp Agent',
    status: 'Live Now',
    active: true,
    detail:
      'Retail & wholesale bag pricing, Telugu/Hindi/Tenglish voice orders, Hyderabad pins, owner approve buttons, driver dispatch, and PDF bill + UPI QR.',
  },
  {
    phase: 'Phase 2',
    title: 'SaaS-Ready Multi-Tenant Core',
    status: 'Live Now',
    active: true,
    detail:
      'Every table scoped by tenant_id with Drizzle + Supabase Postgres, config-driven tools, Hono webhooks, passcode gate, and Google Sheets CSV export.',
  },
  {
    phase: 'Phase 3',
    title: '5-Min Live Family & Bava Demo',
    status: 'Next Up',
    active: false,
    detail:
      'Connect Meta Cloud API test number on two real phones beside the live dashboard to win trust with the rice mill family and lab owner.',
  },
  {
    phase: 'Phase 4',
    title: 'Diagnostics Lab (Tenant #2)',
    status: 'Saved',
    active: false,
    detail:
      'Swap in lab tools: test quotes, prescription photo booking aid, home sample slots, phlebotomist alerts, and OTP-verified PDF report delivery.',
  },
  {
    phase: 'Phase 5',
    title: 'Public Multi-Tenant SaaS',
    status: 'Saved',
    active: false,
    detail:
      'Meta Embedded Signup, custom domain, Supabase Auth + RBAC, industry templates, durable queues, billing, and udhar/reorder reminders.',
  },
];

export default function LaunchPage() {
  return (
    <div className="min-h-screen bg-white text-[#0F172A]">
      {/* Slim Sticky Frosted Navbar */}
      <header className="sticky top-0 z-40 h-16 border-b border-[#E5EAF0] bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-[1220px] items-center justify-between px-5 sm:px-8">
          <Link href="/" className="shrink-0">
            <BrandMark />
          </Link>

          <nav className="hidden items-center gap-7 text-[13.5px] font-medium text-[#475569] md:flex">
            <a href="#live-preview" className="transition hover:text-[#0F172A]">
              Live Preview
            </a>
            <a href="#features" className="transition hover:text-[#0F172A]">
              Capabilities
            </a>
            <a href="#how-it-works" className="transition hover:text-[#0F172A]">
              How it Works
            </a>
            <a href="#roadmap" className="transition hover:text-[#0F172A]">
              Roadmap
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link
              href="/dashboard"
              className="hidden rounded-lg border border-[#E5EAF0] bg-white px-3.5 py-2 text-[13px] font-medium text-[#0F172A] transition hover:bg-[#F7F9FC] sm:inline-flex"
            >
              Sign in
            </Link>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E8A4D] px-3.5 py-2 text-[13px] font-medium text-white transition hover:bg-[#0B733F]"
            >
              Open Dashboard
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      {/* Main content wrapped in subtle Stripe-style vertical side grid lines */}
      <main className="mx-auto max-w-[1220px] border-x border-[#E5EAF0]/70">
        {/* Hero Section */}
        <section className="relative overflow-hidden px-5 pt-12 pb-14 sm:px-8 sm:pt-16 sm:pb-16">
          {/* Soft ambient mint radial glow strictly behind preview */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 right-[-10%] h-[520px] w-[520px] rounded-full bg-[radial-gradient(circle,rgba(37,211,102,0.14)_0%,rgba(14,138,77,0.05)_40%,transparent_72%)]"
          />

          <div className="relative grid grid-cols-1 items-center gap-12 lg:grid-cols-[1.08fr_0.92fr]">
            <div>
              {/* Live pilot eyebrow pill */}
              <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#E5EAF0] bg-[#F7F9FC] px-3 py-1.5 text-[12px] font-medium text-[#475569]">
                <span className="h-2 w-2 rounded-full bg-[#25D366]" />
                <span>Phase 1 &amp; 2 Built</span>
                <span className="text-[#CBD5E1]">|</span>
                <span className="text-[#0F172A]">Hyderabad Rice Mill Pilot</span>
              </div>

              {/* Dual-tone H1 (Linear / Stripe signature) */}
              <h1 className="text-[clamp(2.2rem,3.9vw,3.3rem)] font-semibold leading-[1.07] tracking-[-0.032em] text-[#0F172A]">
                WhatsApp agents that actually do the work.{' '}
                <span className="text-[#64748B]">
                  Voice orders, live pricing, approvals, and PDF bills.
                </span>
              </h1>

              <p className="mt-6 max-w-[540px] text-[16.5px] leading-[1.6] text-[#475569]">
                Built for real local businesses in Hyderabad — not generic chatbots. Buyers order
                by text or voice note in Telugu, Hindi, or English; owners approve in one tap; the
                agent updates stock, dispatches drivers, and delivers a scannable PDF bill + UPI QR.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  href="/dashboard"
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0E8A4D] px-5 py-3 text-[14px] font-medium text-white shadow-xs transition hover:bg-[#0B733F]"
                >
                  Launch Live Simulator
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <a
                  href="#live-preview"
                  className="inline-flex items-center gap-2 rounded-lg border border-[#E5EAF0] bg-white px-5 py-3 text-[14px] font-medium text-[#0F172A] transition hover:bg-[#F7F9FC]"
                >
                  See Dual-Phone Flow
                </a>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px] text-[#64748B]">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#0E8A4D]" /> Official Meta Cloud API ready
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#0E8A4D]" /> Multi-tenant Supabase schema
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#0E8A4D]" /> Demo passcode:{' '}
                  <code className="rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[11px] text-[#0F172A]">
                    demo123
                  </code>
                </span>
              </div>
            </div>

            {/* Right above-the-fold framed product preview */}
            <div className="relative">
              <div className="overflow-hidden rounded-2xl border border-[#E5EAF0] bg-white mock-shadow">
                {/* Browser chrome bar */}
                <div className="flex items-center justify-between border-b border-[#E5EAF0] bg-[#F7F9FC] px-4 py-2.5">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#CBD5E1]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[#CBD5E1]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[#CBD5E1]" />
                  </div>
                  <div className="rounded-md border border-[#E5EAF0] bg-white px-3 py-0.5 text-[11px] font-medium text-[#64748B]">
                    karyaflow.vercel.app/dashboard
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0E8A4D]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#25D366]" />
                    Live
                  </span>
                </div>

                {/* Mini live ops preview */}
                <div className="p-5">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
                        Active Tenant · Rice Mill
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[15px] font-semibold text-[#0F172A]">
                        Sri Laxmi Rice Mill
                        <BadgeCheck className="h-4 w-4 text-[#0E8A4D]" />
                      </div>
                    </div>
                    <span className="rounded-full bg-[#E7F8EE] px-2.5 py-1 text-[11px] font-semibold text-[#0E8A4D]">
                      WhatsApp Ready
                    </span>
                  </div>

                  {/* Mini KPI row */}
                  <div className="mt-4 grid grid-cols-3 gap-2.5">
                    <div className="rounded-xl border border-[#E5EAF0] bg-[#F7F9FC] p-3">
                      <div className="text-[11px] text-[#64748B]">Today Revenue</div>
                      <div className="mt-1 text-[17px] font-semibold text-[#0F172A] tabular-nums">
                        ₹23,710
                      </div>
                    </div>
                    <div className="rounded-xl border border-[#E5EAF0] bg-[#F7F9FC] p-3">
                      <div className="text-[11px] text-[#64748B]">Active Orders</div>
                      <div className="mt-1 text-[17px] font-semibold text-[#0F172A] tabular-nums">
                        3 Orders
                      </div>
                    </div>
                    <div className="rounded-xl border border-[#E5EAF0] bg-[#F7F9FC] p-3">
                      <div className="text-[11px] text-[#64748B]">Stock Health</div>
                      <div className="mt-1 text-[17px] font-semibold text-[#0E8A4D] tabular-nums">
                        210 Bags
                      </div>
                    </div>
                  </div>

                  {/* Mini WhatsApp execution timeline */}
                  <div className="mt-4 space-y-2 rounded-xl border border-[#E5EAF0] bg-[#FAFAFA] p-3.5">
                    <div className="flex items-start gap-2.5 rounded-lg border border-[#E5EAF0] bg-white p-2.5">
                      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#F1F5F9] text-[#0F172A]">
                        <Mic className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1 text-[12px]">
                        <div className="font-medium text-[#0F172A]">
                          &ldquo;6 bags Sona Masoori 25kg, Kukatpally&rdquo;
                        </div>
                        <div className="text-[11px] text-[#64748B]">
                          Voice note · Wholesale tier applied automatically
                        </div>
                      </div>
                    </div>

                    <div className="flex items-start gap-2.5 rounded-lg border border-[#0E8A4D]/25 bg-[#D9FDD3]/70 p-2.5">
                      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0E8A4D] text-white">
                        <Sparkles className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1 text-[12px]">
                        <div className="font-semibold text-[#0F172A]">
                          #SLM-103 Approved · ₹8,280 (FREE Delivery)
                        </div>
                        <div className="text-[11px] text-[#14532D]">
                          PDF Bill + UPI QR delivered · Driver alert queued
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Mini action row */}
                  <div className="mt-4 flex items-center justify-between text-[11.5px] text-[#64748B]">
                    <span className="tabular-nums">Stack: Next.js · Hono · Drizzle · AI SDK</span>
                    <Link
                      href="/dashboard"
                      className="inline-flex items-center gap-1 font-semibold text-[#0E8A4D] hover:underline"
                    >
                      Open Live Desk <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Honest Capability Strip */}
        <section className="grid grid-cols-2 border-y border-[#E5EAF0] bg-white md:grid-cols-4">
          {[
            { label: 'Languages Supported', value: '4 Modes', sub: 'TE · EN · HI · Tenglish' },
            { label: 'Pricing Tiers', value: 'Auto', sub: 'Retail & Wholesale by qty' },
            { label: 'Billing Output', value: 'PDF + QR', sub: 'Scannable UPI invoice' },
            { label: 'Architecture', value: 'Multi-Tenant', sub: 'tenant_id scoped Postgres' },
          ].map((item, idx) => (
            <div
              key={item.label}
              className={`px-6 py-6 ${idx < 3 ? 'border-b border-[#E5EAF0] md:border-b-0 md:border-r' : ''}`}
            >
              <div className="text-[11.5px] font-medium text-[#64748B]">{item.label}</div>
              <div className="mt-1 text-[22px] font-semibold tracking-[-0.02em] text-[#0F172A] tabular-nums">
                {item.value}
              </div>
              <div className="mt-0.5 text-[12px] text-[#475569]">{item.sub}</div>
            </div>
          ))}
        </section>

        {/* Interactive Dual-Phone Showcase */}
        <LaunchShowcase />

        {/* Stripe-rhythm 2-row Bento Grid */}
        <section id="features" className="px-5 py-20 sm:px-8 lg:py-24">
          <div className="max-w-[660px]">
            <h2 className="text-[clamp(1.75rem,3vw,2.5rem)] font-semibold leading-[1.12] tracking-[-0.025em] text-[#0F172A]">
              Engineered for real operations.{' '}
              <span className="text-[#64748B]">
                Every workflow is built to execute safely, audit cleanly, and scale to new verticals.
              </span>
            </h2>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Row 1 Wide Card (7/12 ≈ 58-62%) */}
            <div className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-[#E5EAF0] bg-white p-7 lg:col-span-7">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] text-[#0E8A4D]">
                    <Layers className="h-4 w-4" />
                  </span>
                  <h3 className="mt-4 text-[19px] font-semibold tracking-[-0.015em] text-[#0F172A]">
                    Dual-Phone Live Sync &amp; Owner Dashboard
                  </h3>
                  <p className="mt-2 max-w-[460px] text-[14px] leading-[1.55] text-[#475569]">
                    Test every order without waiting on Meta approval. Chat as a Hyderabad buyer on
                    the left phone, approve as the mill owner on the right, and watch inventory and
                    revenue update live.
                  </p>
                </div>
                <Link
                  href="/dashboard"
                  aria-label="Open Dashboard"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] text-[#64748B] transition group-hover:border-[#0E8A4D] group-hover:bg-[#0E8A4D] group-hover:text-white"
                >
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
              </div>

              <div className="mt-7 grid grid-cols-3 gap-3 rounded-xl border border-[#E5EAF0] bg-[#F7F9FC] p-4 text-[12px]">
                <div className="rounded-lg border border-[#E5EAF0] bg-white p-3">
                  <div className="font-semibold text-[#0F172A]">Retail &amp; Wholesale</div>
                  <div className="mt-1 text-[#64748B] tabular-nums">
                    1–4 bags: ₹1,450 · 5+: ₹1,380
                  </div>
                </div>
                <div className="rounded-lg border border-[#E5EAF0] bg-white p-3">
                  <div className="font-semibold text-[#0F172A]">Free Delivery Rule</div>
                  <div className="mt-1 text-[#64748B]">Free at 5+ bags; owner sets fee below</div>
                </div>
                <div className="rounded-lg border border-[#E5EAF0] bg-white p-3">
                  <div className="font-semibold text-[#0F172A]">Instant Sheet Export</div>
                  <div className="mt-1 text-[#64748B]">1-click CSV &amp; webhook sync</div>
                </div>
              </div>
            </div>

            {/* Row 1 Narrow Card (5/12) */}
            <div className="relative flex flex-col justify-between overflow-hidden rounded-2xl border border-[#E5EAF0] bg-white p-7 lg:col-span-5">
              <div>
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] text-[#0E8A4D]">
                  <Database className="h-4 w-4" />
                </span>
                <h3 className="mt-4 text-[19px] font-semibold tracking-[-0.015em] text-[#0F172A]">
                  Config-Driven Multi-Tenant Core
                </h3>
                <p className="mt-2 text-[14px] leading-[1.55] text-[#475569]">
                  Zero rice-mill hardcoding inside the core engine. Every business gets isolated{' '}
                  <code className="rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[12px] text-[#0F172A]">
                    tenant_id
                  </code>{' '}
                  rows, custom prompts, UPI IDs, and tool packs.
                </p>
              </div>

              <div className="mt-6 space-y-2 rounded-xl border border-[#E5EAF0] bg-[#F7F9FC] p-3.5 text-[12px]">
                <div className="flex items-center justify-between rounded-lg border border-[#E5EAF0] bg-white px-3 py-2">
                  <span className="inline-flex items-center gap-2 font-medium text-[#0F172A]">
                    <Wheat className="h-3.5 w-3.5 text-[#0E8A4D]" /> sri-laxmi-rice-mill
                  </span>
                  <span className="rounded-full bg-[#E7F8EE] px-2 py-0.5 text-[10.5px] font-semibold text-[#0E8A4D]">
                    Active
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-[#E5EAF0] bg-white px-3 py-2 opacity-80">
                  <span className="inline-flex items-center gap-2 font-medium text-[#475569]">
                    <FlaskConical className="h-3.5 w-3.5 text-[#64748B]" /> deccan-diagnostics
                  </span>
                  <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-semibold text-[#64748B]">
                    Phase 4
                  </span>
                </div>
              </div>
            </div>

            {/* Row 2: 3 equal cards */}
            <div className="rounded-2xl border border-[#E5EAF0] bg-white p-6 lg:col-span-4">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] text-[#0E8A4D]">
                <ShieldCheck className="h-4 w-4" />
              </span>
              <h3 className="mt-4 text-[17px] font-semibold tracking-[-0.015em] text-[#0F172A]">
                Human Approval Gate
              </h3>
              <p className="mt-2 text-[14px] leading-[1.55] text-[#475569]">
                No blind auto-dispatch. Every order pauses for the owner&rsquo;s one-tap{' '}
                <strong className="font-medium text-[#0F172A]">Approve / Reject</strong> right on
                WhatsApp — with delivery fee override.
              </p>
            </div>

            <div className="rounded-2xl border border-[#E5EAF0] bg-white p-6 lg:col-span-4">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] text-[#0E8A4D]">
                <Globe className="h-4 w-4" />
              </span>
              <h3 className="mt-4 text-[17px] font-semibold tracking-[-0.015em] text-[#0F172A]">
                Telugu, Hindi &amp; Voice First
              </h3>
              <p className="mt-2 text-[14px] leading-[1.55] text-[#475569]">
                Powered by <strong className="font-medium text-[#0F172A]">Vercel AI SDK</strong> +{' '}
                <strong className="font-medium text-[#0F172A]">Gemini 2.5 Flash</strong>. Also ships
                a clean local parser so demos work even offline.
              </p>
            </div>

            <div className="rounded-2xl border border-[#E5EAF0] bg-white p-6 lg:col-span-4">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] text-[#0E8A4D]">
                <FileText className="h-4 w-4" />
              </span>
              <h3 className="mt-4 text-[17px] font-semibold tracking-[-0.015em] text-[#0F172A]">
                PDF Bill, UPI QR &amp; Driver Alert
              </h3>
              <p className="mt-2 text-[14px] leading-[1.55] text-[#475569]">
                Generates a real downloadable PDF invoice with a scannable UPI QR code (GSTIN-ready
                for later) and notifies the tempo driver with the drop pin on dispatch.
              </p>
            </div>
          </div>
        </section>

        {/* 3-Step How It Works (OpenAI Editorial Calm) */}
        <section
          id="how-it-works"
          className="border-t border-[#E5EAF0] bg-white px-5 py-20 sm:px-8 lg:py-24"
        >
          <div className="max-w-[620px]">
            <h2 className="text-[clamp(1.75rem,3vw,2.4rem)] font-semibold leading-[1.12] tracking-[-0.025em] text-[#0F172A]">
              From voice note to dispatched tempo.{' '}
              <span className="text-[#64748B]">Three predictable steps.</span>
            </h2>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-8 md:grid-cols-3">
            {[
              {
                step: '01',
                icon: Mic,
                title: 'Buyer chats or speaks',
                desc: 'Customer sends rice variety, bag count, and Hyderabad location pin in Telugu, Hindi, Tenglish, or English.',
              },
              {
                step: '02',
                icon: CheckCircle2,
                title: 'Agent quotes & owner approves',
                desc: 'Wholesale vs retail pricing and free-delivery rules apply automatically. Owner gets a WhatsApp card to approve or reject.',
              },
              {
                step: '03',
                icon: Truck,
                title: 'Bill ships & driver rolls',
                desc: 'Stock deducts, PDF invoice + UPI QR sends to the buyer, and optional driver WhatsApp gets address, pin, and collection amount.',
              },
            ].map((item) => (
              <div key={item.step} className="border-t border-[#E5EAF0] pt-6">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[12px] font-semibold text-[#0E8A4D] tabular-nums">
                    {item.step}
                  </span>
                  <item.icon className="h-4 w-4 text-[#64748B]" />
                </div>
                <h3 className="mt-4 text-[18px] font-semibold tracking-[-0.015em] text-[#0F172A]">
                  {item.title}
                </h3>
                <p className="mt-2 text-[14.5px] leading-[1.6] text-[#475569]">{item.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Honest Expansion Roadmap */}
        <section
          id="roadmap"
          className="border-t border-[#E5EAF0] bg-[#F7F9FC] px-5 py-20 sm:px-8 lg:py-24"
        >
          <div className="max-w-[650px]">
            <h2 className="text-[clamp(1.75rem,3vw,2.4rem)] font-semibold leading-[1.12] tracking-[-0.025em] text-[#0F172A]">
              Pilot first, platform second.{' '}
              <span className="text-[#64748B]">Our 5&#8209;phase build roadmap.</span>
            </h2>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-5">
            {ROADMAP_PHASES.map((p) => (
              <div
                key={p.phase}
                className={`flex flex-col rounded-2xl border p-5 ${
                  p.active
                    ? 'border-[#0E8A4D]/40 bg-white shadow-xs'
                    : 'border-[#E5EAF0] bg-white/80'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold text-[#64748B]">{p.phase}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                      p.active
                        ? 'bg-[#E7F8EE] text-[#0E8A4D]'
                        : 'bg-[#F1F5F9] text-[#64748B]'
                    }`}
                  >
                    {p.status}
                  </span>
                </div>
                <h3 className="mt-3 text-[15px] font-semibold leading-snug text-[#0F172A]">
                  {p.title}
                </h3>
                <p className="mt-2 text-[12.5px] leading-[1.55] text-[#475569]">{p.detail}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Final Conversion Band */}
        <section className="border-t border-[#E5EAF0] bg-white px-5 py-20 sm:px-8">
          <div className="rounded-2xl border border-[#E5EAF0] bg-[#F7F9FC] p-8 sm:p-12 soft-grid-bg">
            <div className="flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-center">
              <div className="max-w-[580px]">
                <h2 className="text-[clamp(1.65rem,2.8vw,2.25rem)] font-semibold leading-[1.15] tracking-[-0.025em] text-[#0F172A]">
                  Ready to run the rice mill demo?{' '}
                  <span className="text-[#64748B]">
                    Open the workspace and try a Telugu order end-to-end.
                  </span>
                </h2>
                <p className="mt-3 text-[14px] text-[#475569]">
                  Default testing passcode:{' '}
                  <code className="rounded border border-[#E5EAF0] bg-white px-2 py-0.5 font-mono text-[12.5px] text-[#0F172A]">
                    demo123
                  </code>{' '}
                  (configurable via <code className="font-mono text-[12px]">DASHBOARD_PASSCODE</code>).
                </p>
              </div>

              <Link
                href="/dashboard"
                className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-[#0E8A4D] px-6 py-3.5 text-[14px] font-medium text-white shadow-xs transition hover:bg-[#0B733F]"
              >
                Enter Dashboard &amp; Simulator
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* Clean Minimal Footer */}
      <footer className="border-t border-[#E5EAF0] bg-white">
        <div className="mx-auto flex max-w-[1220px] flex-col items-start justify-between gap-6 px-5 py-10 sm:flex-row sm:items-center sm:px-8">
          <div className="space-y-1.5">
            <BrandMark />
            <p className="text-[12.5px] text-[#64748B]">
              Multi-tenant WhatsApp Agents Platform · Hyderabad Pilot Edition (Phase 1 &amp; 2).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-[13px] font-medium text-[#475569]">
            <a href="#live-preview" className="hover:text-[#0F172A]">
              Live Preview
            </a>
            <a href="#features" className="hover:text-[#0F172A]">
              Capabilities
            </a>
            <a href="#roadmap" className="hover:text-[#0F172A]">
              Roadmap
            </a>
            <Link href="/dashboard" className="text-[#0E8A4D] hover:underline">
              Dashboard →
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
