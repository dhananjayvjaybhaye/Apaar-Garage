import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readEmailOptions } from '../src/config/email.js';
import { Order } from '../src/models/order.js';
import { EmailReservation, emailQuotaDay } from '../src/services/email-quota.js';
import { createMailer } from '../src/services/mailer.js';
import { deliverOrderEmails } from '../src/services/order-email.js';
import { emailOtpChannel } from '../src/services/otp-channel.js';
import { makeAdmin, shopper, startStore } from './store-fixture.js';

const minute = 60_000;
const transportEnv = {
  NODE_ENV: 'production', EMAIL_FROM: 'orders@example.test',
  EMAIL_SITE_URL: 'https://shop.example.test', RESEND_API_KEY: 'test-resend-key',
};
const message = {
  from: { name: 'Apaar Garage', address: transportEnv.EMAIL_FROM },
  to: 'buyer@example.test', subject: 'Your order', text: 'Order received', html: '<p>Order received</p>',
  messageId: '<AG-01.placed@example.test>',
};
const post = (body, status = 202) => ({ method: 'POST', body, status });

test('local development prints codes and keeps mail in a fake inbox without invoking a provider', async (t) => {
  const lines = [];
  const mailer = createMailer(readEmailOptions({ ...transportEnv, NODE_ENV: 'development', EMAIL_PROVIDER: 'resend' }), {
    fetcher: () => { throw new Error('Local development reached a network transport.'); },
    log: (line) => lines.push(line),
  });
  const otp = emailOtpChannel(mailer);
  await otp.send({ destination: message.to, code: '001234', purpose: 'sign-in', expiresInMinutes: 10 });
  await mailer.send(message, { kind: 'placed' });
  assert.match(lines[0], /001234$/);
  assert.equal(lines.length, 1);
  assert.equal(mailer.status(), null);
  assert.equal(mailer.inbox().length, 2);
  const origin = await startStore(t, {}, { mailer });
  await shopper(origin)('/admin/overview/mail-inbox', { status: 401 });
  const admin = await makeAdmin(origin);
  const response = await admin('/admin/overview/mail-inbox');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.match(response.value.items[1].text, /001234/);
});

test('Resend is the default and the backup slot fails closed until configured', () => {
  const defaults = readEmailOptions(transportEnv);
  assert.equal(defaults.provider, 'resend');
  assert.equal(defaults.limit, 100);
  assert.throws(() => readEmailOptions({ ...transportEnv, EMAIL_DAILY_LIMIT: '101' }));
  assert.throws(() => createMailer(readEmailOptions({ ...transportEnv, EMAIL_PROVIDER: 'backup' })), /needs an adapter/);
});

test('OTP and order mail share the IST quota and order confirmations have priority', async (t) => {
  let now = emailQuotaDay(Date.now()).next - minute;
  const requests = [];
  let reject = false;
  const dependency = {
    clock: () => now,
    fetcher: async (url, request) => {
      requests.push({ url, ...request, body: JSON.parse(request.body) });
      return new Response('{}', { status: reject ? 400 : 201 });
    },
  };
  const resend = createMailer(readEmailOptions({ ...transportEnv, EMAIL_DAILY_LIMIT: '5' }), dependency);
  const origin = await startStore(t, {}, { mailer: resend, otpChannel: emailOtpChannel(resend) });
  const admin = await makeAdmin(origin);
  const buyer = shopper(origin);
  const dashboard = async () => (await admin('/admin/overview/dashboard')).value.emailQuota;
  await buyer('/auth/otp/request', post({ email: message.to }));
  assert.equal(requests[0].url, 'https://api.resend.com/emails');
  assert.equal(requests[0].headers.Authorization, 'Bearer test-resend-key');
  assert.equal(requests[0].body.from, 'Apaar Garage <orders@example.test>');
  assert.match(requests[0].body.html, /Your sign-in code/);
  assert.deepEqual(requests[0].body.to, [message.to]);

  for (let index = 0; index < 2; index++) await resend.send(message, { kind: 'shipped' });
  assert.equal((await dashboard()).warning, false);
  await resend.send(message, { kind: 'delivered' });
  assert.equal(requests.at(-1).body.text, message.text);
  assert.equal((await dashboard()).sent, 4);
  assert.equal((await dashboard()).warning, true);

  const due = new Date(now - 24 * 60 * minute);
  const queuedOrder = (number, kinds) => ({
    number, status: 'shipped', emailAddress: message.to, totalPaise: 2000,
    emailEvents: kinds.map((kind) => ({ kind, nextAttemptAt: due })),
  });
  await Order.collection.insertOne(queuedOrder('AG-EMAIL-QUOTA', ['shipped', 'confirmed', 'placed']));
  // The last slot is reserved for the receipt, even when a code request arrives first.
  const blocked = await buyer('/auth/otp/request', post({ email: 'next@example.test' }, 429));
  assert.equal(blocked.value.code, 'EMAIL_QUOTA_REACHED');
  assert.equal(blocked.value.message, 'Email codes are busy right now. Continue with Google or try again tomorrow.');
  assert.equal(blocked.headers.get('Retry-After'), '60');
  await buyer('/admin/overview/mail-inbox', { status: 401 });
  await admin('/admin/overview/mail-inbox', { status: 404 });

  await deliverOrderEmails(resend);
  const order = await Order.findOne({ number: 'AG-EMAIL-QUOTA' });
  assert.ok(order.emailEvents[0].skippedAt);
  assert.ok(order.emailEvents[1].skippedAt);
  assert.ok(order.emailEvents[2].sentAt);
  assert.match(requests.at(-1).body.subject, /Order received/);
  assert.equal((await dashboard()).sent, 5);
  assert.equal((await dashboard()).blocked, true);

  await Order.collection.insertOne(queuedOrder('AG-NEXT-DAY', ['confirmed']));
  await deliverOrderEmails(resend);
  const deferred = await Order.findOne({ number: 'AG-NEXT-DAY' });
  assert.equal(+deferred.emailEvents[0].nextAttemptAt, now + minute);
  assert.equal(deferred.emailEvents[0].skippedAt, undefined);

  now += minute;
  assert.equal((await dashboard()).sent, 0);
  assert.equal((await dashboard()).warning, false);
  reject = true;
  await assert.rejects(resend.send(message, { kind: 'sign-in' }));
  assert.equal((await dashboard()).held, 0);
  reject = false;
  await resend.send(message, { kind: 'sign-in' });
  assert.equal((await dashboard()).sent, 1);
  await Order.collection.updateOne({ number: 'AG-NEXT-DAY' }, { $set: { 'emailEvents.0.nextAttemptAt': due } });
  await deliverOrderEmails(resend);
  assert.match(requests.at(-1).body.subject, /^Order received · AG-NEXT-DAY$/);
  assert.equal((await dashboard()).sent, 2);

  now += minute;
  const simultaneous = await Promise.allSettled(Array.from({ length: 4 }, () => resend.send(message, { kind: 'shipped' })));
  assert.equal(simultaneous.filter(({ status }) => status === 'fulfilled').length, 3);
  assert.equal(simultaneous.find(({ status }) => status === 'rejected').reason.code, 'EMAIL_QUOTA_REACHED');
  assert.equal((await dashboard()).sent, 5);

  // Advance the IST counter while the previous sends remain in the provider's rolling window.
  now += 24 * 60 * minute - minute;
  const seeded = new Date(now - 1000);
  const previous = await EmailReservation.countDocuments({ provider: 'resend', at: { $gt: new Date(now - 24 * 60 * minute) } });
  await EmailReservation.insertMany(Array.from({ length: 100 - previous }, () => ({
    provider: 'resend', at: seeded,
  })));
  await assert.rejects(resend.send(message, { kind: 'confirmed' }), { code: 'EMAIL_QUOTA_REACHED' });
  assert.equal((await dashboard()).held, 0);

  now += 2 * 24 * 60 * minute;
  const monthly = await EmailReservation.countDocuments({ provider: 'resend' });
  await EmailReservation.insertMany(Array.from({ length: 3000 - monthly }, () => ({ provider: 'resend', at: seeded })));
  await assert.rejects(resend.send(message, { kind: 'confirmed' }), { code: 'EMAIL_QUOTA_REACHED' });
});
