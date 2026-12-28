# WhatsApp Agents SaaS Platform — Roadmap

Finalized roadmap & blueprint (after `/grill-me` planning) for building a multi-tenant WhatsApp Agents platform that executes real business workflows — starting with a Hyderabad rice mill pilot and expanding to a diagnostics lab and public SaaS.

---

## Locked Tech Stack (Latest, Fast & Free for Testing)

| Layer | Choice | Why |
|---|---|---|
| Full-Stack Framework | **Next.js (App Router) + TypeScript** | Latest standard, fast UI, native Vercel support |
| API & Webhooks | **Hono** (mounted at `/api/*`) | Ultra-fast, typed, portable webhook & REST API |
| Database & Realtime | **Supabase** (Postgres + Realtime + Storage) | Free tier, multi-tenant SQL, live dashboard, PDF storage |
| ORM | **Drizzle ORM** | Lightweight, type-safe, zero bloat |
| AI Engine | **Vercel AI SDK** + **Google AI Studio Gemini 2.5 Flash** | Free tier, Telugu/Hindi/Tenglish/English, audio voice notes, tool calling |
| UI & Motion | **Tailwind CSS + shadcn-style components + Lucide + Motion** | MNC-grade launch page & crisp dashboard polish |
| WhatsApp | **Built-in Dual Phone Simulator** + **Meta WhatsApp Cloud API** | Instant zero-cost testing + official production webhook |
| Hosting & Domain | **Vercel Hobby Free** (`*.vercel.app` HTTPS) | Free domain/SSL for Meta webhooks; custom domain via Cloudflare Registrar in Phase 5 |
| Async Jobs | Non-blocking webhook handling (`after()`) + DB job log | Zero paid Redis needed in Phase 1–2 |

---

## Active Build Scope

### Phase 1: Product Launch Page + Rice Mill WhatsApp Agent
- **MNC-Style Product Launch Page (`/`)**
  - Clean product introduction (Antigravity / OpenAI / Linear / Stripe caliber) before entering the workspace.
  - Interactive flow preview, bento capabilities, live WhatsApp teaser, multi-industry vision (Rice Mill live → Diagnostics Lab next), and direct CTA into the Live Demo & Dashboard.
- **Customer Flow (WhatsApp & Simulator)**
  - Both **Retail (households)** and **Wholesale (kirana shops / hotels)** with tiered pricing by bag count.
  - **Telugu, English, Tenglish, and Hindi** mixed chat.
  - **Voice notes** (audio transcription/understanding to build orders).
  - **WhatsApp location pins** for Hyderabad delivery addresses.
  - Configurable delivery fee (default: free above 5 bags; otherwise owner confirms fee during approval).
  - Payments: **UPI QR / payment link** and **Cash on Delivery (COD)**.
  - Auto-generated **Simple PDF Bill + UPI QR** (optional `GSTIN` field for later) delivered right inside chat.
- **Owner & Driver Flow**
  - Every order waits for Owner's one-tap **Approve / Edit Price / Reject** on WhatsApp.
  - Optional **driver phone** receives a WhatsApp dispatch alert when an order is dispatched.
  - Owner updates daily rice rates & stock via WhatsApp and checks *today's orders*, *pending payments*, and *low stock*.
- **Live Mini-Dashboard + Split-Screen Dual Phone Simulator (`/dashboard`)**
  - Protected by a simple **passcode gate** (`DASHBOARD_PASSCODE`) for Phase 1–2 testing.
  - Side-by-side **Customer Phone + Owner Phone** simulator with live orders, stock, revenue, and event feed updating in real time.

### Phase 2: SaaS-Ready Multi-Tenant Foundation
- Every table strictly scoped by `tenant_id` (`tenants`, `products`, `customers`, `orders`, `order_items`, `messages`, `conversation_sessions`, `activity_events`, `job_logs`).
- Config-driven agent engine (prompt, languages, greeting, UPI ID, owner/driver phones, delivery rule, `GSTIN`, enabled tools) stored per tenant in Postgres — zero hardcoded rice mill logic in the core runner.
- **Tenant Switcher** in dashboard to verify multi-tenancy readiness.
- **Optional Google Sheets export** (primary source of truth stays Supabase Postgres).
- **Local Demo Resilience:** Works immediately out-of-the-box locally (graceful in-memory/local persistence fallback if Supabase env vars aren't linked yet, plus clear setup badge showing whether live Supabase, Gemini, and Meta Cloud API are connected).

---

## Saved Phases (Build Next — After Pilot Validation)

### Phase 3: The 5-Minute Live Family & Bava Demo
- Connect the official **Meta WhatsApp Cloud API test number** with two real phones + laptop showing the Live Dashboard.
- Run the live Telugu voice-note → location pin → Owner Approve → PDF Bill + UPI QR → live dashboard flow.
- Present the Diagnostics Lab vision to brother-in-law (*bava*): same engine, different tool pack.

### Phase 4: Diagnostics Lab Pilot (Tenant #2 — Platform Proof)
- Add `business_type: "diagnostics_lab"` tenant with swapped domain tools:
  - Test catalog & health packages
  - Prescription image reader (booking assistance **only** — never medical diagnosis or report interpretation)
  - Home sample collection slot booking + address pin
  - Phlebotomist dispatch WhatsApp alert
  - Verified PDF report delivery (phone/OTP verification)
- Strict per-tenant patient data isolation.

### Phase 5: Public Multi-Tenant SaaS Platform
- **Meta Embedded Signup** (businesses connect their own WhatsApp Business number).
- **Custom domain** via Cloudflare Registrar connected to Vercel.
- **Supabase Auth + Role-Based Access Control (RBAC)** (Owner, Staff, Driver accounts per tenant).
- **Industry templates & self-serve onboarding wizard** (Rice/Wholesale, Diagnostics/Clinics, Restaurants/Cloud Kitchens).
- **Durable queue** (Redis/BullMQ or Vercel Queues) for retries & high volume.
- **Billing & usage metering** (monthly SaaS fee + transparent Meta message fee pass-through).
- **Credit/Udhar ledger, automated re-order reminders & daily owner digest** (via approved Meta templates outside the 24-hour window).
