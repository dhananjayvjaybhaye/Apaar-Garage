import { z } from 'zod';
import { googleToken } from '../services/google-identity.js';
import { otpCode } from '../services/buyer-otp.js';
import { deleteAccount, exportAccount } from '../services/account-privacy.js';
import { HttpError, validate } from '../utils/http-error.js';

const confirmed = z.literal(true, 'Confirm that you want to close the account.');
const closure = z.union([
  z.strictObject({ idToken: googleToken, confirm: confirmed }),
  z.strictObject({ code: otpCode, confirm: confirmed }),
]);
const empty = z.strictObject({});

export function accountPrivacy(session, google, otp, retentionDays) {
  return {
    async export(_req, res) {
      res.attachment('apaar-garage-account.json');
      res.json(await exportAccount(res.locals.user._id));
    },
    async challenge(_req, res) {
      res.json(await google.challenge(res, 'account-deletion'));
    },
    async emailCode(req, res) {
      validate(empty, req.body);
      const user = res.locals.user;
      res.status(202).json(await otp.request(req, res, user.email, 'account-deletion', String(user._id)));
    },
    async close(req, res) {
      const proof = validate(closure, req.body);
      const user = res.locals.user;
      let identity;
      if ('code' in proof) {
        await otp.verify(req, res, user.email, proof.code, 'account-deletion', String(user._id));
        identity = { email: user.email };
      } else {
        const { sub } = await google.verify(req, res, proof.idToken, 'account-deletion');
        if (sub !== user.googleSub) throw new HttpError(401, 'Confirm with your linked Google account.');
        identity = { googleSub: sub };
      }
      await deleteAccount(user._id, retentionDays, identity);
      await session.clear(req, res);
      res.sendStatus(204);
    },
  };
}
