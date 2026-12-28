import crypto from 'node:crypto';
import { appConfig } from './config';

export const PASSCODE_COOKIE_NAME = 'kf_dash_auth';

export function signPasscodeToken(passcode: string): string {
  return crypto.createHmac('sha256', 'karyaflow-phase2-local-salt').update(passcode).digest('hex');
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
  const expected = signPasscodeToken(appConfig.dashboardPasscode);
  const a = Buffer.from(cookieValue);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
