import { User } from '../models/user.js';
import { addressView } from '../utils/delivery-address.js';
import { HttpError } from '../utils/http-error.js';

export async function readAddresses(user) {
  const account = await User.findById(user).select('savedAddresses').lean();
  return (account?.savedAddresses ?? []).map(({ _id, ...address }) => ({
    ...addressView(address, { withPhone: true }),
    id: _id,
  }));
}

export async function addSavedAddress(user, address, session = null) {
  const exact = { ...address, landmark: address.landmark ?? { $exists: false } };
  const result = await User.updateOne(
    {
      _id: user,
      'savedAddresses.9': { $exists: false },
      savedAddresses: { $not: { $elemMatch: exact } },
    },
    { $push: { savedAddresses: address } },
    { session },
  );
  return result.modifiedCount > 0;
}

export async function updateSavedAddress(user, id, address) {
  const result = await User.updateOne(
    { _id: user, 'savedAddresses._id': id },
    { $set: { 'savedAddresses.$': { ...address, _id: id } } },
  );
  if (!result.matchedCount) throw new HttpError(404, 'Saved address not found.');
}

export async function removeSavedAddress(user, id) {
  const result = await User.updateOne(
    { _id: user, 'savedAddresses._id': id },
    { $pull: { savedAddresses: { _id: id } } },
  );
  if (!result.matchedCount) throw new HttpError(404, 'Saved address not found.');
}
