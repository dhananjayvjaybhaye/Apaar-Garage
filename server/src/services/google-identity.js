import { createHash, randomBytes } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import mongoose from 'mongoose';
import { z } from 'zod';
import { HttpError } from '../utils/http-error.js';
import { accountEmail } from '../utils/auth-input.js';

const lifetime = 10 * 60 * 1000;
const noncePattern = /^[A-Za-z0-9_-]{43}$/;
const digest = (value) => createHash('sha256').update(value).digest('hex');
const random = () => randomBytes(32).toString('base64url');
const cookieName = (nonce) => 'apaar_google_' + nonce;
const invalid = () => new HttpError(401, 'Google could not verify this sign-in. Try again.');
export const googleToken = z.string().min(1).max(8192);
const claims = z.object({
  sub: z.string().min(1).max(255),
  name: z.string().trim().max(512).optional(),
  email: accountEmail,
  email_verified: z.literal(true),
  picture: z.url({ protocol: /^https$/ }).max(2048).optional(),
  hd: z.string().optional(),
  aud: z.string(),
  iss: z.enum(['accounts.google.com', 'https://accounts.google.com']),
  exp: z.number().int(),
  nonce: z.string().regex(noncePattern),
});

const challengeSchema = new mongoose.Schema({
  _id: String,
  binding: { type: String, required: true },
  purpose: { type: String, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});
export const GoogleChallenge = mongoose.model('GoogleChallenge', challengeSchema);

export function createGoogleIdentity({ clientId, secure, verifier = new OAuth2Client() }) {
  const cookie = { httpOnly: true, secure, sameSite: 'lax', path: '/' };

  function requireConfiguration() {
    if (!clientId) throw new HttpError(503, 'Google sign-in is not configured.');
  }

  return {
    enabled: Boolean(clientId),
    async challenge(res, purpose) {
      requireConfiguration();
      const nonce = random();
      const binding = random();
      await GoogleChallenge.create({
        _id: digest(nonce), binding: digest(binding), purpose, expiresAt: new Date(Date.now() + lifetime),
      });
      res.cookie(cookieName(nonce), binding, { ...cookie, maxAge: lifetime });
      return { nonce, clientId };
    },

    async verify(req, res, idToken, purpose) {
      requireConfiguration();
      let ticket;
      try {
        ticket = await verifier.verifyIdToken({ idToken, audience: clientId });
      } catch {
        throw invalid();
      }
      const parsed = claims.safeParse(ticket.getPayload());
      if (!parsed.success || parsed.data.aud !== clientId || parsed.data.exp * 1000 <= Date.now())
        throw invalid();

      const { nonce, sub, email, name, picture, hd } = parsed.data;
      const binding = req.cookies[cookieName(nonce)];
      if (typeof binding !== 'string' || !noncePattern.test(binding)) throw invalid();
      const consumed = await GoogleChallenge.findOneAndDelete({
        _id: digest(nonce), binding: digest(binding), purpose, expiresAt: { $gt: new Date() },
      });
      if (!consumed) throw invalid();
      res.clearCookie(cookieName(nonce), cookie);
      return {
        sub, email, name: (name || email.split('@')[0]).slice(0, 80), picture,
        authoritativeEmail: email.endsWith('@gmail.com') || Boolean(hd),
      };
    },
  };
}
