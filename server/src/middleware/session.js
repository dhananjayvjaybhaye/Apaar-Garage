import { createHash, randomBytes } from 'node:crypto';
import { BuyerSession } from '../models/buyer-session.js';
import { HttpError } from '../utils/http-error.js';
import { User } from '../models/user.js';

const cookieName = 'apaar_session';
const hour = 60 * 60_000;
const day = 24 * hour;
const rememberedLifetime = 60 * day;
const standardLifetime = 8 * hour;
const tokenFormat = /^[a-zA-Z0-9_-]{43}$/;
const digest = (token) => createHash('sha256').update(token).digest('hex');
export function createSession(secure, clock = Date.now) {
  const cookieOptions = { httpOnly: true, secure, sameSite: 'lax', path: '/' };

  function tokenFrom(req) {
    const token = req.cookies?.[cookieName];
    return typeof token === 'string' && tokenFormat.test(token) ? token : null;
  }

  function writeCookie(res, token, remembered) {
    res.cookie(cookieName, token, { ...cookieOptions, ...(remembered && { maxAge: rememberedLifetime }) });
  }

  async function findUser(req, res) {
    const token = tokenFrom(req);
    if (!token) return null;
    const now = clock();
    const record = await BuyerSession.findOne({ _id: digest(token), expiresAt: { $gt: new Date(now) } }).lean();
    if (!record) return null;
    const user = await User.findOne({
      _id: record.user, role: 'customer',
      $or: [{ googleSub: { $type: 'string' } }, { emailOtpVerified: true }],
    }).select('name email role phone picture googleSub profilePending +sessionVersion').lean();
    if (!user || (user.sessionVersion ?? 0) !== record.version) return null;

    const renewedExpiry = new Date(now + rememberedLifetime);
    if (res && record.remembered && +record.expiresAt < +renewedExpiry) {
      const renewed = await BuyerSession.updateOne(
        { _id: record._id, expiresAt: { $lt: renewedExpiry, $gt: new Date(now) } },
        { $set: { expiresAt: renewedExpiry } },
      );
      if (renewed.matchedCount) writeCookie(res, token, true);
    }
    return user;
  }

  async function revoke(req) {
    const token = tokenFrom(req);
    if (token) await BuyerSession.deleteOne({ _id: digest(token) });
  }

  return {
    findUser,
    async start(req, res, user, remembered = false) {
      await revoke(req);
      const token = randomBytes(32).toString('base64url');
      await BuyerSession.create({
        _id: digest(token), user: user._id, version: user.sessionVersion ?? 0, remembered,
        expiresAt: new Date(clock() + (remembered ? rememberedLifetime : standardLifetime)),
      });
      writeCookie(res, token, remembered);
    },
    async clear(req, res) {
      await revoke(req);
      res.clearCookie(cookieName, cookieOptions);
    },
    async requireUser(req, res, next) {
      const user = await findUser(req, res);
      if (!user) throw new HttpError(401, 'Sign in to continue.');
      res.locals.user = user;
      next();
    },
  };
}
