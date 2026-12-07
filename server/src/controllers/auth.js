import { z } from 'zod';
import { HttpError, validate } from '../utils/http-error.js';
import { accountEmail } from '../utils/auth-input.js';
import { findOrCreateGoogleBuyer, needsGoogleEmailProof } from '../services/google-buyer.js';
import { findOrCreateEmailBuyer } from '../services/email-buyer.js';
import { otpCode } from '../services/buyer-otp.js';
import { User } from '../models/user.js';
import { indianPhone } from '../utils/indian-phone.js';
import { googleToken } from '../services/google-identity.js';
import { checkoutPolicyVersion } from '../config/store-policy.js';

const rememberDevice = z.boolean().default(false);
const credential = z.strictObject({ idToken: googleToken, rememberDevice });
const otpRequest = z.strictObject({ email: accountEmail });
const otpVerify = otpRequest.extend({ code: otpCode, rememberDevice });
const phoneInput = z.strictObject({ phone: indianPhone });
const profileInput = phoneInput.extend({
  name: z.string().trim().min(1, 'Enter your name.').max(80),
  acceptTerms: z.literal(true, 'Accept the store terms to finish your profile.'),
});
const empty = z.strictObject({});

function publicUser(user) {
  return {
    id: user._id.toString(), name: user.name, email: user.email,
    picture: user.picture ?? null, phone: user.phone ?? null,
    profileRequired: user.profilePending === true,
    googleLinked: Boolean(user.googleSub),
  };
}

export function createAuthController({ session, google, otp, googleLink, mergeGuestCart }) {
  async function signIn(req, res, user, remember) {
    await mergeGuestCart(req, res, user);
    await session.start(req, res, user, remember);
    googleLink.clear(res);
    res.json(publicUser(user));
  }

  async function updateProfile(res, changes) {
    const user = await User.findOneAndUpdate(
      { _id: res.locals.user._id, role: 'customer' }, { $set: changes }, { returnDocument: 'after' },
    );
    if (!user) throw new HttpError(401, 'Sign in to continue.');
    res.json(publicUser(user));
  }

  return {
    options(_req, res) { res.json({ googleEnabled: google.enabled, emailOtpEnabled: otp.enabled }); },
    async challenge(req, res) {
      validate(empty, req.body);
      res.json(await google.challenge(res, 'sign-in'));
    },
    async login(req, res) {
      const { idToken, rememberDevice } = validate(credential, req.body);
      googleLink.clear(res);
      const identity = await google.verify(req, res, idToken, 'sign-in');
      let user;
      try {
        user = await findOrCreateGoogleBuyer(identity);
      } catch (error) {
        if (error.code === needsGoogleEmailProof) {
          if (!otp.enabled) throw new HttpError(409, 'This account needs email verification to link Google. Email codes are unavailable on this store.');
          googleLink.start(res, identity);
          error.details = { email: identity.email };
        }
        throw error;
      }
      await signIn(req, res, user, rememberDevice);
    },
    async requestOtp(req, res) {
      const { email } = validate(otpRequest, req.body);
      try {
        res.status(202).json(await otp.request(req, res, email));
      } catch (error) {
        if (error.code === 'EMAIL_QUOTA_REACHED') {
          error.message = google.enabled
            ? 'Email codes are busy right now. Continue with Google or try again tomorrow.'
            : 'Email codes are busy right now. Try again tomorrow.';
        }
        throw error;
      }
    },
    async verifyOtp(req, res) {
      const { email, code, rememberDevice } = validate(otpVerify, req.body);
      await otp.verify(req, res, email, code);
      await signIn(req, res, await findOrCreateEmailBuyer(email, google.enabled ? googleLink.read(req, email) : undefined), rememberDevice);
    },
    async profile(req, res) {
      const { name, phone } = validate(profileInput, req.body);
      await updateProfile(res, {
        name, phone, profilePending: false, profileTerms: { version: checkoutPolicyVersion, at: new Date() },
      });
    },
    async phone(req, res) {
      await updateProfile(res, validate(phoneInput, req.body));
    },
    async me(req, res) {
      const user = await session.findUser(req, res);
      if (!user && req.query.optional !== 'true') throw new HttpError(401, 'Sign in to continue.');
      res.json(user ? publicUser(user) : null);
    },
    async logout(req, res) {
      validate(empty, req.body);
      await session.clear(req, res);
      googleLink.clear(res);
      res.sendStatus(204);
    },
  };
}
