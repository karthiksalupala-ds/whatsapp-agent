import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatTimeShort(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

export function formatDateShort(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function buildUpiLink(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  note: string;
}): string {
  const qs = new URLSearchParams({
    pa: params.upiId,
    pn: params.payeeName,
    am: String(Math.max(1, Math.round(params.amount))),
    cu: 'INR',
    tn: params.note,
  });
  return `upi://pay?${qs.toString()}`;
}

export function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function csvEscape(value: string | number | null | undefined): string {
  const s = value == null ? '' : String(value);
  if (/[",\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function formatIndianPhone(phone?: string | null): string {
  if (!phone) return '';
  const digits = phone.replace(/[^\d]/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  return phone.startsWith('+') ? phone : `+${digits}`;
}

export function cleanDriverLabel(name?: string | null): string {
  if (!name) return 'Delivery Driver';
  return name.replace(/\s*\([^)]*\)\s*/g, ' ').trim() || 'Delivery Driver';
}

export function cleanProductDisplayName(name: string, unitLabel: string): string {
  const size = unitLabel.replace(/\s*bag$/i, '').trim();
  const base = name.replace(/\s*\(Old\)/i, ' (Old)').trim();
  return `${base} · ${size}`;
}

export function escapeWaText(text: string): string {
  return text.replace(/[*_~`]/g, '');
}

export function sanitizeWhatsAppMarkdown(text: string): string {
  let out = text
    .replace(/\bprod_[a-z0-9_]+\b/gi, '')
    .replace(/\*\*([^*\n]+)\*\*/g, '*$1*')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\bcard\s*\/\s*/gi, '')
    .replace(/\s*\/\s*card\b/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  // Fix unbalanced stray asterisks so WhatsApp never renders literal "*Name*"
  const starCount = (out.match(/\*/g) || []).length;
  if (starCount % 2 !== 0) {
    out = out.replace(/\*/g, '');
  }
  return out;
}

export const HYDERABAD_LOCATIONS = [
  { label: 'Kukatpally Housing Board (KPHB)', lat: 17.4948, lng: 78.3996 },
  { label: 'Miyapur Main Road', lat: 17.4968, lng: 78.3614 },
  { label: 'Madhapur, HITEC City', lat: 17.4483, lng: 78.3915 },
  { label: 'Banjara Hills Road No. 12', lat: 17.4126, lng: 78.4342 },
  { label: 'Secunderabad, Begumpet', lat: 17.4435, lng: 78.4691 },
  { label: 'LB Nagar Circle', lat: 17.3457, lng: 78.5522 },
  { label: 'Ameerpet Metro Station', lat: 17.4375, lng: 78.4482 },
  { label: 'Gachibowli Financial District', lat: 17.4401, lng: 78.3489 },
];
