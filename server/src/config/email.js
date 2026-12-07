import { z } from 'zod';
import { isStaging } from './deployment.js';

export const freeDailyLimits = Object.freeze({ resend: 100, backup: 100 });
const flag = (value, fallback) => value == null || !value.trim() ? fallback : z.enum(['true', 'false']).parse(value.trim()) === 'true';

export function readEmailOtpEnabled(env) {
  return flag(env.EMAIL_OTP_ENABLED?.trim() || env.OTP_EMAIL_ENABLED, true);
}

export function readEmailOptions(env = process.env) {
  if (isStaging(env)) return null;
  const local = env.NODE_ENV !== 'production';
  const configured = env.EMAIL_PROVIDER?.trim().toLowerCase();
  const apiKey = env.RESEND_API_KEY?.trim();
  if (!local && !configured && !apiKey) return null;
  const provider = local ? 'local' : z.enum(['resend', 'backup']).parse(configured || 'resend');
  const orders = flag(env.ORDER_EMAIL_ENABLED, true);
  const otp = readEmailOtpEnabled(env);
  if (!orders && !otp) return null;
  const from = z.email().parse(env.EMAIL_FROM?.trim() || (local ? 'mail@apaar.test' : ''));
  const supportEmail = z.email().parse(env.EMAIL_SUPPORT_EMAIL?.trim() || from);
  const site = env.EMAIL_SITE_URL?.trim() || (local ? 'http://localhost:4200' : '');
  const origin = URL.parse(site);
  if (!origin || origin.origin !== site || (local ? !['https:', 'http:'].includes(origin.protocol) : origin.protocol !== 'https:')) {
    throw new Error('Set EMAIL_SITE_URL to the storefront origin without a trailing slash. Use HTTPS for live delivery.');
  }
  const settings = { provider, from, supportEmail, logoUrl: new URL('/logo/header.png', origin).href, orders, otp };
  if (local) return settings;
  if (provider === 'resend' && !apiKey) throw new Error('Set RESEND_API_KEY for the selected EMAIL_PROVIDER.');
  const limit = z.coerce.number().int().min(1).max(freeDailyLimits[provider]).parse(env.EMAIL_DAILY_LIMIT?.trim() || 100);
  return { ...settings, apiKey, limit };
}
