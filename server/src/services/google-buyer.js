import { User } from '../models/user.js';
import { HttpError } from '../utils/http-error.js';

const conflict = () => new HttpError(409, 'This email is already linked to another account. Contact customer care.');
export const needsGoogleEmailProof = 'GOOGLE_EMAIL_PROOF_REQUIRED';

export async function findOrCreateGoogleBuyer({ sub, email, name, picture, authoritativeEmail }) {
  const bySubject = { role: 'customer', googleSub: sub };
  try {
    const buyer = await User.findOneAndUpdate(bySubject, { $set: {
      picture: picture ?? null,
      // A third-party email from Google does not replace our verified inbox.
      ...(authoritativeEmail && { email, googleEmailProof: true }),
    } }, { returnDocument: 'after' }).select('+sessionVersion');
    if (buyer) {
      if (!authoritativeEmail && buyer.email !== email && await User.exists({ email })) throw conflict();
      return buyer;
    }

    if (authoritativeEmail) {
      const linked = await User.findOneAndUpdate(
        { role: 'customer', email, googleSub: { $exists: false } },
        { $set: { googleSub: sub, googleEmailProof: true, picture: picture ?? null },
          $unset: { passwordHash: 1 }, $inc: { sessionVersion: 1 } },
        { returnDocument: 'after' },
      ).select('+sessionVersion');
      if (linked) return linked;
    } else if (await User.exists({ role: 'customer', email, googleSub: { $exists: false } })) {
      throw new HttpError(409, 'Confirm this email with a code to connect your Google sign-in.',
        undefined, needsGoogleEmailProof);
    }

    return await User.create({
      email, name, picture: picture ?? null, googleSub: sub,
      googleEmailProof: authoritativeEmail, profilePending: true,
    });
  } catch (error) {
    if (error.code !== 11000) throw error;
    const existing = await User.findOne(bySubject).select('+sessionVersion');
    if (existing?.email === email) return existing;
    if (!authoritativeEmail && await User.exists({ role: 'customer', email, googleSub: { $exists: false } })) {
      throw new HttpError(409, 'Confirm this email with a code to connect your Google sign-in.',
        undefined, needsGoogleEmailProof);
    }
    throw conflict();
  }
}
