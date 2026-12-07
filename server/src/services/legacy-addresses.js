import { lookupPincode } from './pincode-directory.js';
import { Order } from '../models/order.js';
import { User } from '../models/user.js';
import { deliveryAddress } from '../utils/delivery-address.js';
import { stateKey } from '../utils/indian-states.js';

const clean = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
const key = (value) => clean(value).toLowerCase();

export async function migrateLegacyAddress(address) {
  if (
    !address ||
    (!Object.hasOwn(address, 'addressLine1') && !Object.hasOwn(address, 'addressLine2'))
  )
    return { address, changed: false };
  const { addressLine1, addressLine2, ...fields } = address;
  const line1 = clean(addressLine1);
  const line2 = clean(addressLine2);
  const legacyLine = [fields.legacyLine, line1, line2].filter(Boolean).join(', ');
  const fallback = {
    address: { ...fields, ...(legacyLine && { legacyLine }) },
    changed: true,
    parsed: false,
  };
  if (fields.houseNumber || fields.legacyLine) return fallback;

  const primary =
    /^((?:(?:flat|house|door|plot)\s*(?:no\.?\s*)?)?[\d]+[\p{L}\d/-]*),\s*(.+)$/iu.exec(line1);
  if (!primary || !line2 || !fields.pincode || !fields.state) return fallback;
  const label = /^(?:area|locality):\s*(.+?)(?:,\s*landmark:\s*(.+))?$/i.exec(line2);
  const places = (await lookupPincode(fields.pincode)).filter(
    ({ state, localities }) =>
      stateKey(state) === stateKey(fields.state) &&
      (label || localities.some((place) => key(place) === key(line2))),
  );
  if (places.length !== 1) return fallback;
  const [{ state, district }] = places;
  const result = deliveryAddress.safeParse({
    fullName: fields.fullName,
    phone: fields.phone,
    houseNumber: primary[1],
    street: primary[2],
    locality: label?.[1] ?? line2,
    landmark: label?.[2],
    city: fields.city,
    district,
    state,
    pincode: fields.pincode,
  });
  if (!result.success) return fallback;
  return {
    address: { ...fields, ...result.data },
    changed: true,
    parsed: true,
  };
}

export async function migrateAddresses({ apply = false } = {}) {
  const totals = { orders: 0, saved: 0, parsed: 0, preserved: 0, conflicts: 0 };
  const orders = Order.collection.find(
    {
      $or: [
        { 'address.addressLine1': { $exists: true } },
        { 'address.addressLine2': { $exists: true } },
      ],
    },
    { projection: { address: 1 } },
  );
  for await (const order of orders) {
    const result = await migrateLegacyAddress(order.address);
    if (!result.changed) continue;
    if (
      apply &&
      !(
        await Order.collection.updateOne(
          { _id: order._id, address: order.address },
          { $set: { address: result.address } },
        )
      ).modifiedCount
    ) {
      totals.conflicts++;
      continue;
    }
    totals.orders++;
    totals[result.parsed ? 'parsed' : 'preserved']++;
  }
  const users = User.collection.find(
    {
      $or: [
        { 'savedAddresses.addressLine1': { $exists: true } },
        { 'savedAddresses.addressLine2': { $exists: true } },
      ],
    },
    { projection: { savedAddresses: 1 } },
  );
  for await (const user of users) {
    const results = await Promise.all(user.savedAddresses.map(migrateLegacyAddress));
    const changed = results.filter(({ changed }) => changed);
    if (!changed.length) continue;
    if (
      apply &&
      !(
        await User.collection.updateOne(
          { _id: user._id, savedAddresses: user.savedAddresses },
          { $set: { savedAddresses: results.map(({ address }) => address) } },
        )
      ).modifiedCount
    ) {
      totals.conflicts++;
      continue;
    }
    totals.saved += changed.length;
    for (const result of changed) totals[result.parsed ? 'parsed' : 'preserved']++;
  }
  return totals;
}
