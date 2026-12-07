import assert from 'node:assert/strict';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import { User } from '../src/models/user.js';
import { BuyerOtp } from '../src/services/buyer-otp.js';
import { otpEmailMessage } from '../src/services/otp-channel.js';
import { readAppOptions } from '../src/utils/config.js';
import { launchBlockers } from '../src/services/launch-check.js';
import { seedProducts } from '../scripts/products.js';
import { googleToken, signInBuyer } from './google-fixture.js';
import { address, makeAdmin, shopper, startStore } from './store-fixture.js';

const post = (body, status = 200) => ({ method: 'POST', body, status });
const put = (body, status = 200) => ({ method: 'PUT', body, status });
const request = (client, email, status = 202) => client('/auth/otp/request', post({ email }, status));
const verify = (client, email, code, status = 200) => client('/auth/otp/verify', post({ email, code }, status));
const profile = { name: 'New Buyer', phone: '+91 98765 43210', acceptTerms: true };
const minute = 60_000;

async function otpStore(t, environment = {}) {
  let time = Date.now();
  const outbox = [];
  const origin = await startStore(t, environment, {
    otpClock: () => time,
    otpChannel: { async send(message) { outbox.push(message); } },
  });
  const code = () => outbox.at(-1).code;
  return { origin, code, outbox, advance: (ms) => { time += ms; } };
}

test('buyer OTP challenges, limits and live account links', async (t) => {
  const { origin, code, outbox, advance } = await otpStore(t);
  const fresh = () => shopper(origin);

  await t.test('request is neutral, codes are hashed and bound to the browser, and legacy buyers can sign in', async () => {
    const email = 'legacy-otp@example.test';
    const legacy = await User.create({ name: 'Legacy buyer', email, passwordHash: 'old-hash' });
    const legacyToken = jwt.sign({ version: 0 }, process.env.JWT_SECRET, {
      subject: String(legacy._id), issuer: 'apaar-garage', audience: 'apaar-garage-store', expiresIn: 600,
    });
    const oldSession = { headers: { Cookie: 'apaar_session=' + legacyToken }, status: 401 };
    await fresh()('/auth/me', oldSession);
    const known = fresh();
    const receipt = await request(known, ' LEGACY-OTP@example.test ');
    const knownCode = code();
    const unknown = await request(fresh(), 'new-otp@example.test');
    assert.deepEqual(receipt.value, unknown.value);
    assert.equal(receipt.value.retryAfter, 600);
    const records = await BuyerOtp.find().lean();
    assert.equal(records.length, 2);
    assert.match(records[0].digest, /^[a-f0-9]{64}$/);
    assert.doesNotMatch(JSON.stringify(records), /legacy-otp@example|new-otp@example/);
    const delivered = outbox.length;
    advance(minute);
    assert.equal((await request(known, email)).value.retryAfter, 540);
    assert.equal((await request(fresh(), email, 429)).headers.get('Retry-After'), '540');
    assert.equal(outbox.length, delivered);
    assert.ok(records.every((item) => item.digest !== knownCode));
    await verify(fresh(), email, knownCode, 401);
    const { value } = await verify(known, email, knownCode);
    assert.equal(value.id, String(legacy._id));
    assert.equal(value.profileRequired, false);
    assert.equal((await known('/auth/me')).value.id, value.id);
    assert.equal((await User.findById(legacy._id).select('+passwordHash')).passwordHash, undefined);
    await verify(known, email, knownCode, 401);
    await fresh()('/auth/me', oldSession);
  });

  await t.test('expiry and the fifth wrong code lock the challenge, and concurrent verification is single-use', async () => {
    const expired = fresh();
    const address = 'expiry@example.test';
    await request(expired, address);
    const stale = code();
    advance(10 * minute);
    await verify(expired, address, stale, 401);
    const limited = fresh();
    const locked = 'wrong-attempts@example.test';
    await request(limited, locked);
    const correct = code();
    const wrong = correct === '000000' ? '000001' : '000000';
    for (let count = 0; count < 5; count++) await verify(limited, locked, wrong, 401);
    await verify(limited, locked, correct, 401);
    const cannotResend = await request(limited, locked, 429);
    assert.equal(cannotResend.headers.get('Retry-After'), '60');
    advance(minute);
    await request(limited, locked);
    const refreshed = code();
    const outcomes = await Promise.all([
      verify(limited, locked, refreshed, [200, 401]),
      verify(limited, locked, refreshed, [200, 401]),
    ]);
    assert.deepEqual(outcomes.map(({ status }) => status).sort(), [200, 401]);
  });

  await t.test('rolling request budgets are shared across browsers and enforce both email and IP quotas', async () => {
    advance(60 * minute);
    const email = 'throttled@example.test';
    const recipient = fresh();
    for (let count = 0; count < 3; count++) {
      await request(recipient, email);
      await verify(recipient, email, code());
      advance(minute);
    }
    const emailDeliveries = outbox.length;
    assert.equal((await request(fresh(), email, 429)).headers.get('Retry-After'), '720');
    assert.equal(outbox.length, emailDeliveries);
    advance(12 * minute);
    await request(recipient, email);
    advance(60 * minute);
    for (let count = 0; count < 10; count++) {
      await request(fresh(), 'ip-limit-' + count + '@example.test');
    }
    const ipDeliveries = outbox.length;
    const blocked = await request(fresh(), 'ip-limit-extra@example.test', 429);
    assert.equal(blocked.headers.get('Retry-After'), '3600');
    assert.equal(outbox.length, ipDeliveries);
    advance(60 * minute);
    await request(fresh(), 'ip-limit-extra@example.test');
  });

  await t.test('Google and email sign in to the same buyer, with inbox proof for third-party addresses', async () => {
    advance(60 * minute);
    const google = fresh();
    const email = 'linked@example.test';
    const inbox = fresh();
    await request(inbox, email);
    const created = (await verify(inbox, email, code())).value;
    await inbox('/auth/profile', put(profile));
    const challenge = () => google('/auth/google/challenge', post({}));
    const token = googleToken((await challenge()).value.nonce, { email, sub: 'external-linked-sub' });
    const requiresInbox = await google('/auth/google', post({ idToken: token }, 409));
    assert.equal(requiresInbox.value.code, 'GOOGLE_EMAIL_PROOF_REQUIRED');
    await google('/auth/me', { status: 401 });
    advance(minute);
    await request(google, email);
    assert.equal((await verify(google, email, code())).value.id, created.id);
    assert.equal((await User.findById(created.id)).googleSub, 'external-linked-sub');
    const returning = await signInBuyer(fresh(), { email, sub: 'external-linked-sub' });
    assert.equal(returning.value.id, created.id);
    assert.equal(returning.value.name, profile.name);

    const gmail = fresh();
    const trusted = 'combined@gmail.com';
    const signed = (await signInBuyer(gmail, { email: trusted })).value;
    await request(inbox, trusted);
    assert.equal((await verify(inbox, trusted, code())).value.id, signed.id);
    assert.ok((await User.findById(signed.id)).googleSub);
    assert.equal(outbox.at(-1).expiresInMinutes, 10);

    const unproven = fresh();
    const unprovenEmail = 'historical@example.test';
    const historical = await signInBuyer(unproven, { email: unprovenEmail });
    await request(inbox, unprovenEmail);
    assert.equal((await verify(inbox, unprovenEmail, code())).value.id, historical.value.id);
    assert.equal((await User.findById(historical.value.id)).googleSub, undefined);
    await unproven('/auth/me', { status: 401 });
  });
});

test('email-only sign-in can complete a profile, merge the cart, and close accounts while admin login remains separate', async (t) => {
  const { origin, code, advance } = await otpStore(t, { GOOGLE_LOGIN_ENABLED: 'false', GOOGLE_CLIENT_ID: '' });
  const buyer = shopper(origin);
  const email = 'email-only@example.test';
  const { slug } = seedProducts[0];
  assert.deepEqual((await buyer('/auth/options')).value, { googleEnabled: false, emailOtpEnabled: true });
  await buyer('/auth/google/challenge', post({}, 503));
  await buyer('/auth/register', post({}, 404));
  await buyer('/auth/login', post({}, 404));
  await buyer('/cart/items', post({ slug, quantity: 1 }));
  await buyer('/orders', post({ address, acceptPolicies: true }, 401));
  await request(buyer, email);
  const { value: created } = await verify(buyer, email, code());
  assert.equal(created.profileRequired, true);
  assert.equal((await buyer('/cart')).value.totalQuantity, 1);
  await buyer('/auth/profile', put({ ...profile, phone: '123' }, 400));
  await buyer('/auth/profile', put({ ...profile, acceptTerms: false }, 400));
  const { value } = await buyer('/auth/profile', put(profile));
  assert.equal(value.profileRequired, false);
  assert.equal(value.phone, address.phone);
  assert.equal((await User.findById(value.id)).profileTerms.at instanceof Date, true);
  advance(minute);
  const oldBrowser = shopper(origin);
  await request(oldBrowser, email);
  await buyer('/account/delete/otp/request', post({}, 429));
  await verify(oldBrowser, email, code());
  await buyer('/account/delete/otp/request', post({}, 202));
  const closure = code();
  await verify(buyer, email, closure, 401);
  await buyer('/account/delete', post({ code: closure, confirm: true }, 204));
  await buyer('/auth/me', { status: 401 });

  const admin = await makeAdmin(origin);
  await admin('/admin/settings');
  const other = shopper(origin);
  await request(other, 'admin@example.test');
  await verify(other, 'admin@example.test', code(), 401);
  await other('/auth/me', { status: 401 });
  await admin('/admin/settings');

  const missing = 'Set GOOGLE_CLIENT_ID to enable Google buyer sign-in.';
  const blockers = async (googleLoginEnabled, googleClientId) => launchBlockers({}, { googleLoginEnabled, googleClientId });
  assert.ok((await blockers(true, undefined)).includes(missing));
  assert.ok(!(await blockers(false, undefined)).includes(missing));
  assert.ok(!(await blockers(true, 'a-client-id')).includes(missing));
  const settings = { ...process.env, GOOGLE_LOGIN_ENABLED: undefined, GOOGLE_CLIENT_ID: 'configured-client-id' };
  assert.equal(readAppOptions(settings).googleLoginEnabled, true);
  assert.equal(readAppOptions({ ...settings, GOOGLE_LOGIN_ENABLED: 'false' }).googleLoginEnabled, false);
});

test('the email channel has plain-text branding, the short code and expiry', () => {
  const email = otpEmailMessage({
    destination: 'buyer@example.test', code: '001234', purpose: 'sign-in', expiresInMinutes: 10,
  }, { from: 'store@example.test', logoUrl: 'https://example.test/logo/header.png' });
  assert.match(email.text, /Apaar Garage.*001234.*10 minutes.*didn’t request/s);
  assert.match(email.html, /alt="Apaar Garage"/);
  assert.doesNotMatch(email.subject, /001234/);
});
