import { User } from '../models/user.js';
import { invalidOtp } from './buyer-otp.js';
import { transaction } from './transaction.js';

async function useInbox(email, provenSubject, session) {
  const buyer = await User.findOne({ email }).select('+sessionVersion').session(session);
  if (!buyer) {
    const [created] = await User.create([{
      email, name: email.split('@')[0].slice(0, 80), profilePending: true, emailOtpVerified: true,
    }], { session });
    return created;
  }
  if (buyer.role !== 'customer') throw invalidOtp();

  const sameSubject = buyer.googleSub === provenSubject;
  const link = provenSubject && (sameSubject || (!buyer.googleSub && !await User.exists({
    googleSub: provenSubject,
  }).session(session)));
  // Revoke an unproven third-party Google association when the inbox owner signs in alone.
  const revoke = buyer.googleSub && !link && !buyer.googleEmailProof && !email.endsWith('@gmail.com');
  const update = { $set: { emailOtpVerified: true }, $unset: { passwordHash: 1 } };
  if (link) Object.assign(update.$set, { googleSub: provenSubject, googleEmailProof: true });
  if (revoke) {
    Object.assign(update.$unset, { googleSub: 1, googleEmailProof: 1, picture: 1 });
  }
  if (revoke || (!buyer.emailOtpVerified && !buyer.googleSub)) update.$inc = { sessionVersion: 1 };
  return User.findOneAndUpdate({ _id: buyer._id }, update, { session, returnDocument: 'after' })
    .select('+sessionVersion');
}

export async function findOrCreateEmailBuyer(email, provenSubject) {
  const merge = (session) => useInbox(email, provenSubject, session);
  try {
    return await transaction(merge);
  } catch (error) {
    if (error.code !== 11000) throw error;
    return transaction(merge);
  }
}
