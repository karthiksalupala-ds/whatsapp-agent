import React from 'react';
import Link from 'next/link';
import { BrandMark } from '@/components/brand-mark';

export const metadata = {
  title: 'Data Deletion Instructions — KaryaFlow WhatsApp Agents',
};

export default function DataDeletionPage() {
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
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-8 space-y-5">
          <div>
            <h1 className="text-[28px] font-semibold tracking-[-0.02em]">
              User Data Deletion Instructions
            </h1>
            <p className="mt-1 text-[13px] text-[#64748B]">Last updated: December 28, 2026</p>
          </div>

          <p className="text-[14.5px] leading-relaxed text-[#475569]">
            To request deletion of your phone number, chat history, or order records stored by
            KaryaFlow WhatsApp Agents:
          </p>

          <ol className="list-decimal space-y-2 pl-5 text-[14.5px] leading-relaxed text-[#475569]">
            <li>
              Send an email to{' '}
              <span className="font-medium text-[#0F172A]">karthiksalupala@gmail.com</span> with
              the subject <code className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[12.5px]">Delete WhatsApp Data</code>.
            </li>
            <li>Include the WhatsApp phone number (with country code) you want removed.</li>
            <li>
              We will remove all matching chat logs, draft sessions, and personal contact fields
              within 48 hours and send confirmation.
            </li>
          </ol>
        </div>
      </main>
    </div>
  );
}
