'use client';

import React, { useEffect, useRef } from 'react';
import {
  BadgeCheck,
  CheckCheck,
  FileText,
  MapPin,
  Mic,
  Send,
  Sparkles,
  ExternalLink,
} from 'lucide-react';
import { cn, formatTimeShort } from '@/lib/utils';
import type { ChatMessage, InteractiveButton } from '@/lib/types';

function renderRichText(text: string) {
  // Safely render basic WhatsApp *bold* and _italic_ without dangerouslySetInnerHTML
  const lines = text.split('\n');
  return lines.map((line, lineIdx) => {
    const tokens = line.split(/(\*[^*]+\*|_[^_]+_|`[^`]+`)/g);
    return (
      <React.Fragment key={lineIdx}>
        {tokens.map((tok, i) => {
          if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
            return (
              <strong key={i} className="font-semibold text-[#0F172A]">
                {tok.slice(1, -1)}
              </strong>
            );
          }
          if (tok.startsWith('_') && tok.endsWith('_') && tok.length > 2) {
            return (
              <em key={i} className="italic text-[#475569]">
                {tok.slice(1, -1)}
              </em>
            );
          }
          if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
            return (
              <code
                key={i}
                className="rounded bg-black/5 px-1 py-0.5 font-mono text-[11px] text-[#075E54]"
              >
                {tok.slice(1, -1)}
              </code>
            );
          }
          return <React.Fragment key={i}>{tok}</React.Fragment>;
        })}
        {lineIdx < lines.length - 1 && <br />}
      </React.Fragment>
    );
  });
}

export function PhoneMockup({
  label,
  statusLabel,
  avatarText,
  headerTitle,
  headerSubtitle,
  accentDotClass = 'bg-[#25D366]',
  messages,
  isTyping = false,
  onButtonClick,
  onSendText,
  inputPlaceholder = 'Type a message...',
  composerExtra,
  compact = false,
}: {
  label: string;
  statusLabel?: string;
  avatarText: string;
  headerTitle: string;
  headerSubtitle: string;
  accentDotClass?: string;
  messages: ChatMessage[];
  isTyping?: boolean;
  onButtonClick?: (btn: InteractiveButton, msg: ChatMessage) => void;
  onSendText?: (text: string) => void;
  inputPlaceholder?: string;
  composerExtra?: React.ReactNode;
  compact?: boolean;
}) {
  const [draft, setDraft] = React.useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, isTyping]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const val = draft.trim();
    if (!val || !onSendText) return;
    onSendText(val);
    setDraft('');
  };

  return (
    <div className="flex flex-col items-center gap-2.5 w-full">
      {/* Minimal label above frame */}
      <div className="flex w-full max-w-[356px] items-center justify-between px-1">
        <span className="inline-flex items-center gap-2 text-[12px] font-medium text-[#0F172A]">
          <span className={cn('h-2 w-2 rounded-full', accentDotClass)} />
          {label}
        </span>
        {statusLabel && (
          <span className="rounded-full border border-[#E5EAF0] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#64748B] tabular-nums">
            {statusLabel}
          </span>
        )}
      </div>

      {/* Slim matte-slate phone frame */}
      <div className="relative w-full max-w-[356px] rounded-[34px] border border-[#CBD5E1]/90 bg-[#0F172A] p-[7px] mock-shadow">
        <div className="flex flex-col overflow-hidden rounded-[27px] bg-white">
          {/* WhatsApp Authentic Header */}
          <div className="relative flex items-center gap-2.5 bg-[#075E54] px-3.5 pt-3.5 pb-2.5 text-white">
            {/* Subtle Dynamic Island */}
            <div className="pointer-events-none absolute top-1.5 left-1/2 h-[6px] w-16 -translate-x-1/2 rounded-full bg-black/35" />
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15 text-[12px] font-semibold">
              {avatarText}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1 truncate text-[13px] font-semibold leading-tight">
                <span className="truncate">{headerTitle}</span>
                <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#25D366]" />
              </div>
              <div className="truncate text-[11px] text-white/80">
                {isTyping ? 'typing…' : headerSubtitle}
              </div>
            </div>
          </div>

          {/* Chat Thread */}
          <div
            ref={scrollRef}
            className={cn(
              'wa-wallpaper wa-scroll flex flex-col gap-2 overflow-y-auto px-3 py-3',
              compact ? 'h-[310px]' : 'h-[405px]'
            )}
          >
            {messages.length === 0 && (
              <div className="my-auto rounded-xl border border-black/5 bg-white/85 px-3 py-2.5 text-center text-[12px] text-[#64748B]">
                No messages yet. Start a chat to watch live sync.
              </div>
            )}

            {messages.map((msg) => {
              const isOutbound = msg.direction === 'outbound';
              const isAi = msg.role === 'agent';
              return (
                <div
                  key={msg.id}
                  className={cn(
                    'flex flex-col max-w-[88%] transition-all duration-200',
                    isOutbound ? 'self-start' : 'self-end'
                  )}
                >
                  <div
                    className={cn(
                      'rounded-[12px] px-3 py-2 text-[12.5px] leading-[1.45] text-[#0F172A] shadow-[0_1px_1px_rgba(0,0,0,0.06)]',
                      isOutbound
                        ? 'rounded-tl-[2px] bg-[#D9FDD3]'
                        : 'rounded-tr-[2px] bg-white border border-[#E2E8F0]'
                    )}
                  >
                    {/* Optional standalone image (Rate Card Poster / UPI QR) */}
                    {msg.meta?.imageUrl && !msg.meta?.headerImageUrl && (
                      <div className="-mx-1.5 -mt-0.5 mb-2 overflow-hidden rounded-lg border border-black/5 bg-white">
                        <img
                          src={msg.meta.imageUrl}
                          alt={msg.meta.header || 'Catalog poster'}
                          className="w-full object-contain max-h-64"
                        />
                      </div>
                    )}

                    {/* Optional rich WhatsApp Image header */}
                    {msg.meta?.headerImageUrl && (
                      <div className="-mx-1.5 -mt-0.5 mb-2 overflow-hidden rounded-lg border border-black/5 bg-white">
                        <img
                          src={msg.meta.headerImageUrl}
                          alt={msg.meta.header || 'Product'}
                          className="h-32 w-full object-cover"
                        />
                      </div>
                    )}

                    {/* Voice note pill */}
                    {msg.messageType === 'voice' && (
                      <div className="mb-1.5 flex items-center gap-2 rounded-lg bg-[#075E54]/8 px-2 py-1.5 text-[11px] font-medium text-[#075E54]">
                        <Mic className="h-3.5 w-3.5 shrink-0" />
                        <div className="flex items-center gap-[2px]">
                          {[4, 8, 12, 7, 11, 5, 9, 6, 10, 4].map((h, idx) => (
                            <span
                              key={idx}
                              style={{ height: `${h}px` }}
                              className="w-[2px] rounded-full bg-[#0E8A4D]"
                            />
                          ))}
                        </div>
                        <span className="ml-auto tabular-nums text-[10px]">
                          0:0{msg.meta?.voiceDurationSec || 5}
                        </span>
                      </div>
                    )}

                    {/* Location Pin badge */}
                    {msg.meta?.location && (
                      <div className="mb-1.5 flex items-center gap-2 rounded-lg border border-[#E5EAF0] bg-[#F7F9FC] px-2.5 py-1.5 text-[11px]">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#E7F8EE] text-[#0E8A4D]">
                          <MapPin className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-[#0F172A]">
                            {msg.meta.location.label || 'Hyderabad Pin'}
                          </div>
                          <div className="tabular-nums text-[10px] text-[#64748B]">
                            {msg.meta.location.lat.toFixed(4)}, {msg.meta.location.lng.toFixed(4)}
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="break-words">{renderRichText(msg.content)}</div>

                    {/* PDF Invoice Attachment Card */}
                    {msg.meta?.invoiceUrl && (
                      <a
                        href={msg.meta.invoiceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2 flex items-center gap-2.5 rounded-lg border border-[#0E8A4D]/25 bg-white px-2.5 py-2 transition hover:bg-[#F7F9FC]"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-rose-50 text-rose-600">
                          <FileText className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[11.5px] font-semibold text-[#0F172A]">
                            {msg.meta.invoiceFilename || 'Order-Bill.pdf'}
                          </div>
                          <div className="text-[10px] text-[#64748B]">PDF Bill + Scannable UPI QR</div>
                        </div>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#0E8A4D]" />
                      </a>
                    )}

                    {/* Micro timestamp + AI badge + blue ticks */}
                    <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] text-[#64748B] tabular-nums">
                      {isAi && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-[#14532D]/10 px-1 py-[1px] text-[9.5px] font-semibold text-[#14532D]">
                          <Sparkles className="h-2.5 w-2.5" />
                          {msg.meta?.engine === 'gemini'
                            ? 'Gemini AI'
                            : msg.meta?.engine === 'openrouter'
                              ? 'OpenRouter AI'
                              : 'AI'}
                        </span>
                      )}
                      <span suppressHydrationWarning>{formatTimeShort(msg.createdAt)}</span>
                      {!isOutbound && <CheckCheck className="h-3 w-3 text-[#53BDEB]" />}
                    </div>
                  </div>

                  {/* Native Uber-style GPS Location Request hint */}
                  {msg.meta?.requestLocation && (
                    <div className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-[#0E8A4D]/40 bg-white px-3 py-1.5 text-[11.5px] font-semibold text-[#0E8A4D] shadow-xs">
                      <MapPin className="h-3.5 w-3.5" />
                      Send location (GPS Pin)
                    </div>
                  )}

                  {/* Interactive WhatsApp quick-reply buttons */}
                  {msg.meta?.buttons && msg.meta.buttons.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {msg.meta.buttons.map((btn) => (
                        <button
                          key={btn.id}
                          type="button"
                          onClick={() => onButtonClick?.(btn, msg)}
                          disabled={!onButtonClick}
                          className="rounded-lg border border-[#E5EAF0] bg-white px-2.5 py-1.5 text-[11.5px] font-medium text-[#0E8A4D] shadow-xs transition hover:border-[#0E8A4D]/40 hover:bg-[#E7F8EE] disabled:opacity-70"
                        >
                          {btn.title}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Interactive WhatsApp List Menu rows */}
                  {msg.meta?.listMenu && msg.meta.listMenu.sections.length > 0 && (
                    <div className="mt-1.5 w-full overflow-hidden rounded-lg border border-[#E5EAF0] bg-white shadow-xs">
                      <div className="border-b border-[#E5EAF0] bg-[#F7F9FC] px-2.5 py-1.5 text-[11px] font-semibold text-[#0E8A4D]">
                        ☰ {msg.meta.listMenu.buttonLabel}
                      </div>
                      <div className="divide-y divide-[#F1F5F9]">
                        {msg.meta.listMenu.sections[0].rows.slice(0, 6).map((row) => (
                          <button
                            key={row.id}
                            type="button"
                            onClick={() => onButtonClick?.({ id: row.id, title: row.title }, msg)}
                            disabled={!onButtonClick}
                            className="flex w-full flex-col items-start px-2.5 py-1.5 text-left transition hover:bg-[#E7F8EE] disabled:opacity-70"
                          >
                            <span className="text-[11.5px] font-semibold text-[#0F172A]">
                              {row.title}
                            </span>
                            {row.description && (
                              <span className="text-[10px] text-[#64748B]">{row.description}</span>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {isTyping && (
              <div className="self-start rounded-[12px] rounded-tl-[2px] bg-[#D9FDD3] px-3 py-2.5 shadow-[0_1px_1px_rgba(0,0,0,0.06)]">
                <div className="flex items-center gap-1">
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#0E8A4D] [animation-delay:-0.2s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#0E8A4D] [animation-delay:-0.1s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#0E8A4D]" />
                </div>
              </div>
            )}
          </div>

          {/* Composer */}
          {onSendText && (
            <div className="border-t border-[#E5EAF0] bg-[#F0F2F5] px-2.5 py-2">
              {composerExtra && <div className="mb-1.5">{composerExtra}</div>}
              <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={inputPlaceholder}
                  className="h-9 flex-1 rounded-full border border-[#E5EAF0] bg-white px-3.5 text-[12.5px] text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0E8A4D] focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Send message"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0E8A4D] text-white transition hover:bg-[#0B733F]"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
