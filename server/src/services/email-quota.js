import mongoose from 'mongoose';
import { freeDailyLimits } from '../config/email.js';
import { indiaOffsetMinutes } from '../config/admin-panel.js';
import { millisecondsPerDay as day } from '../config/business.js';
import { Order } from '../models/order.js';
import { HttpError } from '../utils/http-error.js';
import { transaction } from './transaction.js';

const offset = indiaOffsetMinutes * 60_000;
const freeMonthlyResend = 3000;
const monthlyWindow = 31 * day;
const daySchema = new mongoose.Schema({
  _id: String, sent: Number, held: Number,
  expiresAt: { type: Date, expires: 0 },
});
const sendSchema = new mongoose.Schema({
  provider: String, at: Date,
  expiresAt: { type: Date, expires: 0 },
});
sendSchema.index({ provider: 1, at: 1 });
const gateSchema = new mongoose.Schema({ _id: String, revision: Number });
export const EmailDay = mongoose.model('EmailDay', daySchema);
export const EmailReservation = mongoose.model('EmailReservation', sendSchema);
export const EmailProviderGate = mongoose.model('EmailProviderGate', gateSchema);

export function emailQuotaDay(now) {
  const calendar = new Date(now + offset).toISOString().slice(0, 10);
  const next = Date.parse(calendar + 'T00:00:00.000Z') - offset + day;
  return { calendar, next };
}

export const receiptKinds = ['placed', 'confirmed'];
export const isOrderConfirmation = (kind) => receiptKinds.includes(kind);

export class EmailQuotaError extends HttpError {
  constructor(retryAt, now) {
    super(429, 'The email limit has been reached. Try again when sending capacity resets.', {
      retryAfter: Math.max(1, Math.ceil((retryAt - now) / 1000)),
    }, 'EMAIL_QUOTA_REACHED');
    this.retryAt = new Date(retryAt);
  }
}

async function reserve(provider, kind, limit, clock, session) {
  const now = clock();
  const { calendar, next } = emailQuotaDay(now);
  const bucket = await EmailDay.findOneAndUpdate({ _id: calendar }, {
    $inc: { held: 1 },
    $setOnInsert: { sent: 0, expiresAt: new Date(next + 7 * day) },
  }, { returnDocument: 'after', upsert: true, session }).lean();
  const used = bucket.sent + bucket.held;
  if (used > limit) throw new EmailQuotaError(next, now);
  if (used === limit && !isOrderConfirmation(kind)) {
    const pendingReceipt = await Order.exists({ emailEvents: { $elemMatch: {
      kind: { $in: receiptKinds },
      $or: [{ nextAttemptAt: { $lte: new Date(now) } }, { lease: { $exists: true } }],
    } } }).session(session);
    if (pendingReceipt) throw new EmailQuotaError(next, now);
  }

  // Lock the provider as well as the IST day to serialize its rolling windows across midnight.
  await EmailProviderGate.updateOne({ _id: provider }, { $inc: { revision: 1 } }, { upsert: true, session });
  const windows = [[day, freeDailyLimits[provider]]];
  if (provider === 'resend') windows.push([monthlyWindow, freeMonthlyResend]);
  let availableAt = now;
  for (const [length, cap] of windows) {
    const filter = { provider, at: { $gt: new Date(now - length) } };
    if (await EmailReservation.countDocuments(filter).session(session) >= cap) {
      const first = await EmailReservation.findOne(filter).sort({ at: 1 }).select('at').session(session).lean();
      availableAt = Math.max(availableAt, +first.at + length);
    }
  }
  if (availableAt > now) throw new EmailQuotaError(availableAt, now);
  const [entry] = await EmailReservation.create([{
    provider, at: new Date(now), expiresAt: new Date(now + (provider === 'resend' ? monthlyWindow : day) + day),
  }], { session });
  return { calendar, id: entry._id };
}

export function createEmailQuota(limit, clock = Date.now) {
  return {
    async status() {
      const { calendar, next } = emailQuotaDay(clock());
      const record = await EmailDay.findById(calendar).lean();
      const sent = record?.sent ?? 0;
      const held = record?.held ?? 0;
      return { sent, held, limit, resetAt: new Date(next), warning: (sent + held) * 5 >= limit * 4, blocked: sent + held >= limit };
    },
    async reserve(provider, kind) {
      const action = (session) => reserve(provider, kind, limit, clock, session);
      try {
        return await transaction(action);
      } catch (error) {
        if (error.code !== 11000) throw error;
        return transaction(action);
      }
    },
    async settle({ calendar, id }, sent) {
      if (sent) {
        await EmailDay.updateOne({ _id: calendar }, { $inc: { sent: 1, held: -1 } });
      } else {
        await transaction(async (session) => {
          await EmailReservation.deleteOne({ _id: id }, { session });
          await EmailDay.updateOne({ _id: calendar }, { $inc: { held: -1 } }, { session });
        });
      }
    },
  };
}
