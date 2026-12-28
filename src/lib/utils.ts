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
