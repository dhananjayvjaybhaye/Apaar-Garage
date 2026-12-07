import assert from 'node:assert/strict';
import { test } from 'node:test';
import { convertDirectory } from '../scripts/build-pincode-directory.js';
import { seedProducts } from '../scripts/products.js';
import { AuditLog } from '../src/models/admin-security.js';
import { Order } from '../src/models/order.js';
import { User } from '../src/models/user.js';
import { migrateAddresses } from '../src/services/legacy-addresses.js';
import { emailMessage } from '../src/services/order-email.js';
import { addressLines } from '../src/utils/delivery-address.js';
import { lookupPincode } from '../src/services/pincode-directory.js';
import { address, makeAdmin, makeBuyer, shopper, startStore } from './store-fixture.js';

const send = (method, body, status) => ({ method, body, status });

test('directory conversion keeps post offices grouped by region and supports the Taluk export', async () => {
  const csv = [
    'Office Name,PinCode,DistrictName,StateName,Taluk',
    'First SO,411001,PUNE,MAHARASHTRA,PUNE',
    'Second B.O,411001,PUNE,MAHARASHTRA,PUNE',
    'Second B.O,411001,PUNE,MAHARASHTRA,PUNE',
    'Elsewhere,000000,PUNE,MAHARASHTRA,PUNE',
  ].join('\n');
  const { regions, pins, stats } = convertDirectory(csv);
  assert.deepEqual(regions, [['Maharashtra', 'Pune', 'Pune']]);
  assert.deepEqual(pins, { 411001: [[0, ['First', 'Second']]] });
  assert.equal(stats.skipped, 1);
  const [pune] = await lookupPincode('411001');
  assert.equal(pune.state, 'Maharashtra');
  assert.ok(pune.localities.length > 2);
  assert.equal((await lookupPincode('110001'))[0].city, 'Delhi');
  assert.equal((await lookupPincode('194101'))[0].state, 'Ladakh');
});

test('checkout, saved addresses and admin corrections use the shared structured validation', async (t) => {
  const origin = await startStore(t, {
    DELIVERY_PINCODE_RULES: JSON.stringify([
      { prefix: '411009', estimate: 'Unavailable', cod: false },
    ]),
  });
  const admin = await makeAdmin(origin);
  const visitor = shopper(origin);
  const buyer = await makeBuyer(origin);
  const other = await makeBuyer(origin);
  const savedPath = '/account/addresses';
  const directory = (await visitor('/locations/pincodes.json')).value;
  assert.ok(Object.keys(directory.pins).length > 19_000);
  await visitor(savedPath, send('POST', address, 401));

  const edited = {
    ...address,
    district: 'Custom district',
    city: 'Custom city',
    locality: 'Custom locality',
    landmark: '<Near park>',
  };
  await buyer(savedPath, send('POST', { ...edited, district: '' }, 400));
  await buyer(savedPath, send('POST', { ...edited, apartment: 'unused' }, 400));
  await buyer(savedPath, send('POST', { ...edited, state: 'Kerala' }, 400));
  await buyer(savedPath, send('POST', edited, 201));
  const [saved] = (await buyer(savedPath)).value;
  assert.deepEqual(saved, { ...edited, id: saved.id });
  const dest = savedPath + '/' + saved.id;
  await other(dest, send('PUT', edited, 404));
  await buyer(dest, send('PUT', { ...edited, landmark: '' }, 204));
  assert.equal((await buyer(savedPath)).value[0].landmark, undefined);
  await buyer(dest, { method: 'DELETE', status: 204 });
  assert.deepEqual((await buyer(savedPath)).value, []);

  await buyer('/cart/items', send('POST', { slug: seedProducts[0].slug, quantity: 1 }, 200));
  const place = (address, status) =>
    buyer('/orders', send('POST', { address, acceptPolicies: true }, status));
  const mismatch = await place({ ...address, state: 'Kerala' }, 400);
  assert.match(mismatch.value.message, /does not match/);
  await place({ ...address, pincode: '999999' }, 400);
  await place({ ...address, pincode: '411009' }, 409);
  const {
    value: { orderNumber },
  } = await place(address, 201);
  const orderPath = '/admin/orders/' + orderNumber;
  await buyer(orderPath + '/address', send('PATCH', edited, 403));
  await admin(orderPath + '/address', send('PATCH', { ...edited, pincode: '411009' }, 409));
  await admin(orderPath + '/address', send('PATCH', edited, 204));
  assert.deepEqual((await admin(orderPath)).value.address, edited);
  assert.equal(
    await AuditLog.countDocuments({ action: 'order.address_updated', target: orderNumber }),
    1,
  );
  const order = await Order.findOne({ number: orderNumber }).lean();
  const email = emailMessage(
    { ...order, emailAddress: 'buyer@example.test' },
    'placed',
    'store@example.test',
  );
  assert.match(email.text, /Landmark: <Near park>/);
  assert.match(email.html, /Landmark: &lt;Near park&gt;/);
  assert.equal((await admin(orderPath + '/packing-slip')).value.address.phone, undefined);
  for (const status of ['confirmed', 'packed', 'shipped']) {
    await admin(orderPath + '/status', send('PATCH', { status }, 200));
  }
  const invoice = (await buyer('/orders/' + orderNumber + '/invoice')).value;
  assert.equal(invoice.address.locality, edited.locality);
  assert.equal(invoice.address.landmark, edited.landmark);
  await admin(orderPath + '/address', send('PATCH', address, 409));
});

test('address migration is dry-run by default, conservative and idempotent', async (t) => {
  const origin = await startStore(t);
  const buyer = await makeBuyer(origin, { email: 'legacy-address@example.test' });
  const user = await User.findOne({ email: 'legacy-address@example.test' }).lean();
  const { fullName, phone, city, state, pincode } = address;
  const legacy = {
    fullName,
    phone,
    city,
    state,
    pincode,
    addressLine1: 'Flat 12, River View',
    addressLine2: 'Locality: Pune Camp, Landmark: Station',
  };
  const unclear = {
    fullName,
    phone,
    city,
    state,
    pincode,
    addressLine1: 'A blue house\n near school',
    addressLine2: 'Upstairs',
  };
  await User.updateOne(
    { _id: user._id },
    { $push: { savedAddresses: { $each: [legacy, unclear] } } },
  );
  const stored = (await User.findById(user._id).lean()).savedAddresses;
  await Order.collection.insertOne({ number: 'AG-AB12CD34EF56AB', address: unclear });
  const before = (await buyer('/account/addresses')).value;
  assert.equal(before[1].legacyLine, 'A blue house near school, Upstairs');
  assert.deepEqual(await migrateAddresses(), {
    orders: 1,
    saved: 2,
    parsed: 1,
    preserved: 2,
    conflicts: 0,
  });
  assert.deepEqual((await User.findById(user._id).lean()).savedAddresses, stored);
  assert.deepEqual(await migrateAddresses({ apply: true }), {
    orders: 1,
    saved: 2,
    parsed: 1,
    preserved: 2,
    conflicts: 0,
  });
  const [structured, unparsed] = (await buyer('/account/addresses')).value;
  assert.equal(structured.id, before[0].id);
  assert.equal(structured.houseNumber, 'Flat 12');
  assert.equal(structured.district, 'Pune');
  assert.equal(structured.landmark, 'Station');
  assert.equal(unparsed.legacyLine, before[1].legacyLine);
  assert.equal(unparsed.street, undefined);
  const historical = await Order.findOne({ number: 'AG-AB12CD34EF56AB' }).lean();
  assert.equal(historical.address.legacyLine, before[1].legacyLine);
  assert.equal(historical.address.addressLine1, undefined);
  assert.deepEqual(addressLines(historical.address), [
    fullName,
    'A blue house near school, Upstairs, Pune, Maharashtra, 411001',
  ]);
  assert.deepEqual(await migrateAddresses({ apply: true }), {
    orders: 0,
    saved: 0,
    parsed: 0,
    preserved: 0,
    conflicts: 0,
  });
});
