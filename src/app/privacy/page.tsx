import React from 'react';
import Link from 'next/link';
import { BrandMark } from '@/components/brand-mark';

export const metadata = {
  title: 'Privacy Policy — KaryaFlow WhatsApp Agents',
};

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-[#F7F9FC] text-[#0F172A]">
      <header className="border-b border-[#E5EAF0] bg-white">
        <div className="mx-auto flex h-16 max-w-[820px] items-center justify-between px-6">
          <Link href="/">
            <BrandMark />
          </Link>
          <Link href="/" className="text-[13px] font-medium text-[#0E8A4D] hover:underline">
            Back to Home
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-[820px] px-6 py-12">
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-8 space-y-6">
          <div>
            <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Privacy Policy</h1>
            <p className="mt-1 text-[13px] text-[#64748B]">Last updated: December 28, 2026</p>
          </div>

          <section className="space-y-2 text-[14.5px] leading-relaxed text-[#475569]">
            <h2 className="text-[16px] font-semibold text-[#0F172A]">1. Data We Process</h2>
            <p>
              KaryaFlow WhatsApp Agents processes messages, phone numbers, delivery locations, and
              order details solely to fulfill customer inquiries, generate order bills, and notify
              the respective business owner and delivery staff via the official Meta WhatsApp Cloud
              API.
            </p>
          </section>

          <section className="space-y-2 text-[14.5px] leading-relaxed text-[#475569]">
            <h2 className="text-[16px] font-semibold text-[#0F172A]">2. How Data Is Used</h2>
            <p>
              Information is isolated per business tenant and used strictly for order processing,
              pricing quotes, invoice generation, and delivery coordination. We do not sell personal
              information to third parties.
            </p>
          </section>

          <section className="space-y-2 text-[14.5px] leading-relaxed text-[#475569]">
            <h2 className="text-[16px] font-semibold text-[#0F172A]">3. Data Deletion &amp; Contact</h2>
            <p>
              Users may request deletion of their WhatsApp messages or order contact details at any
              time. See our{' '}
              <Link href="/data-deletion" className="text-[#0E8A4D] underline">
                Data Deletion Instructions
              </Link>{' '}
              or contact <span className="font-medium text-[#0F172A]">karthiksalupala@gmail.com</span>.
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}
