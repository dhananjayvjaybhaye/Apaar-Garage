import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { ipKeyGenerator } from 'express-rate-limit';
import mongoose from 'mongoose';
import { z } from 'zod';
import { HttpError } from '../utils/http-error.js';
import { EmailQuotaError } from './email-quota.js';
import { transaction } from './transaction.js';

export const otpCode = z.string().regex(/^\d{6}$/, 'Enter the six-digit code.');
const lifetime = 10 * 60_000;
const hour = 60 * 60_000;
const quarterHour = hour / 4;
const cooldown = 60_000;
const wrongAttempts = 5;
const budgets = { request: [[3, quarterHour], [10, hour]], verify: [[25, hour], [100, hour]] };
const neutral = 'If the message can be delivered, a code will arrive shortly.';
const browserToken = /^[a-zA-Z0-9_-]{43}$/;
const challengeSchema = new mongoose.Schema({
  _id: String,
  emailKey: { type: String, index: true },
  digest: { type: String, required: true },
  binding: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  sentAt: { type: Date, required: true },
  consumed: { type: Boolean, default: false },
  expiresAt: { type: Date, required: true, expires: 0 },
});
const limitSchema = new mongoose.Schema({
  _id: String,
  events: [Date],
  expiresAt: { type: Date, required: true, expires: 0 },
});

export const BuyerOtp = mongoose.model('BuyerOtp', challengeSchema);
export const BuyerOtpLimit = mongoose.model('BuyerOtpLimit', limitSchema);
export const invalidOtp = () => new HttpError(401, 'That code is invalid or expired. Check it or request a new one.');

function otpTransaction(action) {
  return transaction(action).catch((error) => {
    // Two requests may try to insert the same first-use counter.
    if (error.code !== 11000) throw error;
    return transaction(action);
  });
}

function waitError(res, ms, active = false) {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  res.set('Retry-After', String(seconds));
  return new HttpError(429, (active ? 'A code is already active. Use the original browser or try again in ' :
    'Too many code attempts. Try again in ') + seconds + ' seconds.', { retryAfter: seconds });
}

export function createBuyerOtp({ secret, secure, channel, clock = Date.now }) {
  const digest = (...parts) => createHmac('sha256', secret).update(JSON.stringify(parts)).digest('hex');
  const cookie = { httpOnly: true, sameSite: 'lax', secure, path: '/' };
  const cookieName = (purpose) => 'apaar_otp_' + purpose;
  const key = (email, purpose, account) => digest('otp-key', email, purpose, account ?? '');
  const codeDigest = (id, binding, code) => digest('otp-code', id, binding, code);

  async function charge(req, res, email, operation, now, session) {
    const ids = [
      digest('otp-limit', operation, 'email', email),
      digest('otp-limit', operation, 'ip', ipKeyGenerator(req.ip ?? req.socket.remoteAddress ?? 'unknown')),
    ];
    for (const [i, _id] of ids.entries()) {
      const current = await BuyerOtpLimit.findById(_id).session(session).lean();
      const [budget, window] = budgets[operation][i];
      const events = (current?.events ?? []).filter((time) => +time > now - window);
      if (events.length >= budget) throw waitError(res, +events[0] + window - now);
      await BuyerOtpLimit.updateOne({ _id }, {
        $set: { events: [...events, new Date(now)], expiresAt: new Date(now + window) },
      }, { upsert: true, session });
    }
  }

  function requireChannel() {
    if (!channel) throw new HttpError(503, 'Email codes are unavailable.');
  }

  return {
    enabled: Boolean(channel),
    async request(req, res, email, purpose = 'sign-in', account = undefined) {
      requireChannel();
      const id = key(email, purpose, account);
      const binding = randomBytes(32).toString('base64url');
      const code = String(randomInt(1_000_000)).padStart(6, '0');
      const emailKey = digest('otp-email', email);
      const proof = digest('otp-binding', binding);
      const waiting = await otpTransaction(async (session) => {
        const now = clock();
        const active = await BuyerOtp.findOne({
          $or: [{ _id: id }, { emailKey }], consumed: false,
          attempts: { $lt: wrongAttempts }, expiresAt: { $gt: new Date(now) },
        }).session(session).lean();
        if (active) {
          const remaining = +active.expiresAt - now;
          const browser = req.cookies[cookieName(purpose)];
          if (active._id === id && typeof browser === 'string' && browserToken.test(browser) &&
              active.binding === digest('otp-binding', browser)) return Math.ceil(remaining / 1000);
          throw waitError(res, remaining, true);
        }
        const last = await BuyerOtp.findById(id).session(session).lean();
        if (last && +last.sentAt + cooldown > now) throw waitError(res, +last.sentAt + cooldown - now);
        // The shared email counter serializes concurrent sends, including across purposes.
        await charge(req, res, email, 'request', now, session);
        await BuyerOtp.updateOne({ _id: id }, { $set: {
          emailKey, digest: codeDigest(id, binding, code), binding: proof,
          attempts: 0, consumed: false, sentAt: new Date(now), expiresAt: new Date(now + lifetime),
        } }, { upsert: true, session });
        return 0;
      });
      if (waiting) return { message: 'Your code is still active. Check the last email.', retryAfter: waiting };
      try {
        await channel.send({ destination: email, code, purpose, expiresInMinutes: lifetime / 60_000 });
      } catch (error) {
        await BuyerOtp.deleteOne({ _id: id, binding: proof });
        if (error instanceof EmailQuotaError) {
          res.set('Retry-After', String(error.details.retryAfter));
          throw error;
        }
        throw new HttpError(503, 'The email code could not be sent. Try again shortly.');
      }
      res.cookie(cookieName(purpose), binding, { ...cookie, maxAge: lifetime });
      return { message: neutral, retryAfter: lifetime / 1000 };
    },

    async verify(req, res, email, code, purpose = 'sign-in', account = undefined) {
      requireChannel();
      const id = key(email, purpose, account);
      const candidate = req.cookies[cookieName(purpose)];
      const binding = typeof candidate === 'string' && browserToken.test(candidate) ? candidate : '';
      const matches = await otpTransaction(async (session) => {
        const now = clock();
        await charge(req, res, email, 'verify', now, session);
        const record = await BuyerOtp.findOne({
          _id: id, binding: digest('otp-binding', binding), expiresAt: { $gt: new Date(now) },
          consumed: false, attempts: { $lt: wrongAttempts },
        }).session(session).lean();
        const actual = codeDigest(id, binding, code);
        const expected = record?.digest ?? digest('otp-invalid', id);
        const same = timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(expected, 'hex'));
        if (!record) return false;
        await BuyerOtp.updateOne({ _id: id }, same ? { $set: { consumed: true } } : { $inc: { attempts: 1 } }, { session });
        if (!same && record.attempts === wrongAttempts - 1) {
          return { retryAfter: Math.max(0, Math.ceil((+record.sentAt + cooldown - now) / 1000)) };
        }
        return same;
      });
      if (matches && typeof matches === 'object') {
        throw new HttpError(401, 'Too many incorrect codes. Request a new code when the timer ends.', matches, 'OTP_LOCKED');
      }
      if (!matches) throw invalidOtp();
      res.clearCookie(cookieName(purpose), cookie);
    },
  };
}
