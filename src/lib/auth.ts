import crypto from 'node:crypto';
import { appConfig } from './config';

export const PASSCODE_COOKIE_NAME = 'kf_dash_auth';

function getSigningSecret(): string {
  // Prefer dedicated AUTH_SECRET, fall back to existing server-only secrets so prod never uses a static literal.
  return (
    process.env.AUTH_SECRET ||
    appConfig.supabaseServiceRoleKey ||
    appConfig.whatsappToken ||
    'karyaflow-phase2-local-salt'
  ).trim();
}

function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function signPasscodeToken(passcode: string): string {
  return crypto.createHmac('sha256', getSigningSecret()).update(`dash:${passcode}`).digest('hex');
}

export function verifyPasscodeValue(input: string): boolean {
  const expected = appConfig.dashboardPasscode;
  if (!expected) return true;
  const a = Buffer.from(input.trim());
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function verifyAuthCookie(cookieValue: string | undefined | null): boolean {
  if (!appConfig.dashboardPasscode) return true;
  if (!cookieValue) return false;
  return safeEqualHex(cookieValue, signPasscodeToken(appConfig.dashboardPasscode));
}

export type OrderTokenScope = 'view' | 'driver';

export function signOrderToken(
  orderId: string,
  tenantId: string,
  scope: OrderTokenScope
): string {
  return crypto
    .createHmac('sha256', getSigningSecret())
    .update(`order:${scope}:${tenantId}:${orderId}`)
    .digest('hex')
    .slice(0, 32);
}

export function verifyOrderToken(
  orderId: string,
  tenantId: string,
  token: string | undefined | null,
  allowedScopes: OrderTokenScope[]
): OrderTokenScope | null {
  if (!token) return null;
  for (const scope of allowedScopes) {
    if (safeEqualHex(token, signOrderToken(orderId, tenantId, scope))) {
      return scope;
    }
  }
  return null;
}

export function verifyMetaWebhookSignature(
  rawBody: string,
  signatureHeader: string | undefined | null
): { ok: boolean; enforced: boolean } {
  if (!appConfig.whatsappAppSecret) {
    // Allow until WHATSAPP_APP_SECRET is configured in env so live webhook is never broken silently.
    return { ok: true, enforced: false };
  }
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return { ok: false, enforced: true };
  }
  const expected =
    'sha256=' +
    crypto.createHmac('sha256', appConfig.whatsappAppSecret).update(rawBody).digest('hex');
  return { ok: safeEqualHex(signatureHeader, expected), enforced: true };
}
