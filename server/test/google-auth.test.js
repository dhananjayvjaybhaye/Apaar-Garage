import assert from 'node:assert/strict';
import { test } from 'node:test';
import { User } from '../src/models/user.js';
import { CartItem } from '../src/models/cart-item.js';
import { seedProducts } from '../scripts/products.js';
import { address, makeAdmin, shopper, startStore } from './store-fixture.js';
import { googleClientId, googleToken, signInBuyer } from './google-fixture.js';

const post = (body, status = 200) => ({ method: 'POST', body, status });
const challenge = async (client) => (await client('/auth/google/challenge', post({}))).value;
const login = (client, idToken, status) => client('/auth/google', post({ idToken }, status));

test('Google verifies signed tokens, expiry, audience, issuer, email and the one-time browser nonce', async (t) => {
  const origin = await startStore(t);
  const buyer = shopper(origin);
  const { nonce, clientId } = await challenge(buyer);
  assert.equal(clientId, googleClientId);
  const rejected = [
    { exp: Math.floor(Date.now() / 1000) - 1 },
    { aud: 'another-client.apps.googleusercontent.com' },
    { iss: 'https://not-google.example.test' },
    { email_verified: false },
    { nonce: 'a'.repeat(43) },
    { nonce: undefined },
  ];
  for (const claims of rejected) {
    await login(buyer, googleToken(nonce, claims), 401);
    await buyer('/auth/me', { status: 401 });
  }
  const token = googleToken(nonce);
  const parts = token.split('.');
  parts[2] = (parts[2][0] === 'a' ? 'b' : 'a') + parts[2].slice(1);
  await login(buyer, parts.join('.'), 401);
  await login(shopper(origin), token, 401);
  const { value } = await login(buyer, token);
  assert.equal(value.email, 'collector@gmail.com');
  assert.equal(value.phone, null);
  await login(buyer, token, 401);
  assert.equal((await buyer('/auth/me')).value.id, value.id);

  const saved = await User.findById(value.id).select('+passwordHash').lean();
  assert.equal(saved.googleSub, 'buyer-sub');
  assert.equal(saved.picture, value.picture);
  assert.equal(saved.passwordHash, undefined);
  assert.equal(saved.idToken, undefined);
});

test('Google links verified legacy buyers by email once and uses the subject thereafter', async (t) => {
  const origin = await startStore(t);
  const buyer = shopper(origin);
  const email = 'collector@gmail.com';
  const legacy = await User.create({ name: 'Legacy name', email, passwordHash: 'old-password-hash' });
  const profile = { email, sub: 'buyer-sub' };
  assert.equal((await signInBuyer(buyer, profile)).value.id, String(legacy._id));
  assert.equal((await User.findById(legacy._id).select('+passwordHash')).passwordHash, undefined);

  const changed = { ...profile, email: 'renamed@gmail.com' };
  assert.equal((await signInBuyer(buyer, changed)).value.id, String(legacy._id));
  const intruder = shopper(origin);
  const { nonce } = await challenge(intruder);
  await login(intruder, googleToken(nonce, { ...changed, sub: 'different-sub' }), 409);

  const external = 'legacy@example.test';
  await User.create({ name: 'Legacy buyer', email: external });
  await login(intruder, googleToken((await challenge(intruder)).nonce, { email: external }), 409);
  const admin = await makeAdmin(origin);
  await login(intruder, googleToken((await challenge(intruder)).nonce, {
    email: 'admin@example.test', sub: 'admin-email-sub',
  }), 409);
  await admin('/admin/settings');
  await admin('/auth/me', { status: 401 });
});

test('cart works anonymously, merges on login and checkout requires a valid account phone', async (t) => {
  const origin = await startStore(t);
  const buyer = shopper(origin);
  const profile = { email: 'cart@example.test', phone: null };
  const { slug } = seedProducts[0];
  const line = post({ slug, quantity: 1 });
  await signInBuyer(buyer, profile);
  await buyer('/cart/items', line);
  await buyer('/auth/logout', post({}, 204));
  await buyer('/cart/items', line);
  await buyer('/orders', post({ address, acceptPolicies: true }, 401));
  for (const path of ['/orders', '/orders/quote', '/orders/AG-1234567890ABCD',
    '/orders/AG-1234567890ABCD/returns', '/products/' + slug + '/review-access', '/account/addresses']) {
    await buyer(path, { status: 401 });
  }
  await buyer('/products/' + slug + '/reviews', { status: 401 });
  await buyer('/products/' + slug);
  const signed = await signInBuyer(buyer, profile);
  await buyer('/products/' + slug + '/reviews');
  assert.equal(await CartItem.countDocuments({ user: signed.value.id, quantity: 2 }), 1);
  assert.equal((await buyer('/cart')).value.totalQuantity, 2);
  await buyer('/orders', post({ address, acceptPolicies: true }, 422));
  await buyer('/auth/phone', { method: 'PUT', body: { phone: '1234567890' }, status: 400 });
  const { value } = await buyer('/auth/phone', { method: 'PUT', body: { phone: '+91 98765 43210' } });
  assert.equal(value.phone, address.phone);
  await buyer('/orders', post({ address, acceptPolicies: true }, 422));
  await buyer('/auth/profile', { method: 'PUT', body: { name: 'Test Customer', phone: address.phone, acceptTerms: true } });
  const order = (await buyer('/orders', post({ address, acceptPolicies: true }, 201))).value.orderNumber;
  assert.equal((await buyer('/orders/' + order)).value.orderNumber, order);
  await shopper(origin)('/orders/' + order + '?phone=' + address.phone, { status: 401 });
});
