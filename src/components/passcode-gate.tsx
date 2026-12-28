'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Lock, ArrowRight } from 'lucide-react';
import { BrandMark } from './brand-mark';

export function PasscodeGate({ onSuccess }: { onSuccess: () => void }) {
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || 'Incorrect passcode');
      } else {
        onSuccess();
      }
    } catch {
      setError('Could not connect to server');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F9FC] soft-grid-bg">
      <header className="flex h-16 items-center justify-between border-b border-[#E5EAF0] bg-white/85 px-6 backdrop-blur-md">
        <Link href="/">
          <BrandMark />
        </Link>
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#475569] hover:text-[#0F172A]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to launch page
        </Link>
      </header>

      <div className="flex flex-1 items-center justify-center p-5">
        <div className="w-full max-w-[400px] rounded-2xl border border-[#E5EAF0] bg-white p-8 mock-shadow">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#E5EAF0] bg-[#E7F8EE] text-[#0E8A4D]">
            <Lock className="h-5 w-5" />
          </div>

          <h1 className="mt-5 text-[22px] font-semibold tracking-[-0.02em] text-[#0F172A]">
            Enter Workspace
          </h1>
          <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#64748B]">
            This Phase 1–2 pilot dashboard is protected by a simple testing passcode.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="passcode"
                className="mb-1.5 block text-[12.5px] font-medium text-[#475569]"
              >
                Dashboard Passcode
              </label>
              <input
                id="passcode"
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter passcode"
                autoFocus
                className="h-11 w-full rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] px-3.5 text-[14px] text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0E8A4D] focus:bg-white focus:outline-none"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12.5px] text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#0E8A4D] text-[14px] font-medium text-white transition hover:bg-[#0B733F] disabled:opacity-60"
            >
              {loading ? 'Unlocking…' : 'Unlock Dashboard'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <div className="mt-5 rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] px-3 py-2.5 text-[12px] text-[#64748B]">
            Default local demo passcode:{' '}
            <button
              type="button"
              onClick={() => setPasscode('demo123')}
              className="font-mono font-semibold text-[#0E8A4D] hover:underline"
            >
              demo123
            </button>{' '}
            (click to autofill)
          </div>
        </div>
      </div>
    </div>
  );
}
