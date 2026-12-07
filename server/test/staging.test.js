import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { v2 as cloudinary } from 'cloudinary';
import sharp from 'sharp';
import { createApp } from '../src/app.js';
import { readEmailOptions } from '../src/config/email.js';
import { Order } from '../src/models/order.js';
import { assertProductionReady, stagingLaunchWarning } from '../src/services/launch-check.js';
import { readAppOptions } from '../src/utils/config.js';
import { seedProducts } from '../scripts/products.js';
import { address, makeAdmin, shopper, startStore } from './store-fixture.js';
import { signInBuyer } from './google-fixture.js';

const secret = 'dummy-signing-secret-for-deployment-tests';
const ingress = 'https://apaar-stage.onrender.com';
const script = "document.querySelector('app-root');";

async function storefront(t) {
  const root = await mkdtemp(join(tmpdir(), 'apaar-storefront-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'logo'));
  await Promise.all([
    writeFile(join(root, 'index.html'), '<!doctype html><body><app-root></app-root><script>' + script + '</script></body>'),
    writeFile(join(root, 'main-ABCD1234.js'), 'export {};'),
    writeFile(join(root, 'chunk-_Ab-456Z.js'), 'export {};'),
    writeFile(join(root, 'logo', 'header-example1.webp'), 'fixture'),
    writeFile(join(root, 'robots.txt'), 'User-agent: *\nAllow: /\n'),
    writeFile(join(root, 'local.webp'), 'fixture'),
  ]);
  return root;
}

async function listen(t, options) {
  const server = createApp(options).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

test('combined production hosting serves deep links and preserves /api routing and caching', async (t) => {
  const storefrontRoot = await storefront(t);
  const options = readAppOptions({ NODE_ENV: 'production', JWT_SECRET: secret, SERVE_STOREFRONT: 'true' });
  const site = await listen(t, { storefrontRoot, options });
  for (const path of ['/', '/index.html', '/product/test', '/admin/orders', '/account/addresses']) {
    const response = await fetch(site + path, { headers: { Accept: 'text/html' } });
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-robots-tag'), null);
    const hash = createHash('sha256').update(script).digest('base64');
    assert.ok(response.headers.get('content-security-policy').includes("'sha256-" + hash + "'"));
    const html = await response.text();
    assert.match(html, /<app-root>/);
    assert.doesNotMatch(html, /Test store/);
  }
  for (const path of ['/main-ABCD1234.js', '/chunk-_Ab-456Z.js']) {
    const asset = await fetch(site + path, { method: 'HEAD' });
    assert.equal(asset.status, 200);
    assert.equal(asset.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  }
  for (const path of ['/local.webp', '/logo/header-example1.webp']) {
    const image = await fetch(site + path);
    assert.doesNotMatch(image.headers.get('cache-control'), /immutable/);
  }
  assert.match(await (await fetch(site + '/robots.txt')).text(), /Allow: \//);
  for (const path of ['/api/missing', '/missing.js', '/missing-folder/index.html']) {
    const response = await fetch(site + path, { headers: { Accept: 'text/html' } });
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { message: 'Route not found.' });
  }
  assert.equal((await fetch(site + '/unknown', { headers: { Accept: 'application/json' } })).status, 404);
  assert.equal((await fetch(site + '/api/admin/orders')).status, 401);
  assert.equal((await fetch(site + '/api/orders')).status, 401);
  const health = await fetch(site + '/health');
  assert.deepEqual(await health.json(), { status: 'ok' });
  assert.equal(health.headers.get('cache-control'), 'no-store');
});

test('staging disables live features even when supplied with production credentials and writes a startup warning', async (t) => {
  const env = {
    APP_ENV: 'staging', NODE_ENV: 'production', JWT_SECRET: secret, BIND_ADDRESS: '0.0.0.0',
    APP_TRUST_PROXY_HOPS: '1', RENDER_EXTERNAL_URL: ingress, PAYMENT_ONLINE_ENABLED: 'true',
    EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 'should-not-be-used', EMAIL_OTP_ENABLED: 'true',
  };
  const options = readAppOptions(env);
  assert.equal(options.production, true);
  assert.equal(options.adminSecurity.require2fa, true);
  assert.equal(options.staging, true);
  assert.equal(options.bindAddress, '0.0.0.0');
  assert.equal(options.proxyHops, 1);
  assert.equal(options.serveStorefront, true);
  assert.deepEqual(options.origins, [ingress]);
  assert.equal(options.payment.onlineEnabled, false);
  assert.equal(options.emailOtpEnabled, false);
  assert.equal(readEmailOptions(env), null);
  assert.equal(readAppOptions({ ...env, APP_ENV: 'production' }).payment.onlineEnabled, true);
  assert.equal(readAppOptions({ ...env, APP_ENV: 'development', NODE_ENV: 'development' }).productMedia.localDirectory !== null, true);
  assert.equal(readAppOptions({ ...env, NODE_ENV: 'development' }).productMedia.localDirectory, null);
  assert.equal(readEmailOptions({ NODE_ENV: 'development', EMAIL_OTP_ENABLED: 'false' }).otp, false);
  assert.equal(readEmailOptions({ NODE_ENV: 'development', OTP_EMAIL_ENABLED: 'false' }).otp, false);
  const warning = t.mock.method(console, 'warn', () => {});
  await assertProductionReady({}, options);
  assert.deepEqual(warning.mock.calls.map(({ arguments: args }) => args), [[stagingLaunchWarning]]);
});

test('staging shares one origin for Google, checkout and admin, and sends responsive uploads to Cloudinary', async (t) => {
  const storefrontRoot = await storefront(t);
  const uploadCalls = [];
  t.mock.method(cloudinary.uploader, 'upload_stream', (options, callback) => ({
    end(bytes) {
      uploadCalls.push({ ...options, bytes });
      callback(null, { secure_url: 'https://res.cloudinary.com/staging/image/upload/v1/apaar-garage/products/' + options.public_id + '.webp' });
    },
  }));
  const origin = await startStore(t, {
    APP_ENV: 'staging', RENDER_EXTERNAL_URL: ingress, PAYMENT_ONLINE_ENABLED: 'true',
    EMAIL_OTP_ENABLED: 'false', APP_TRUST_PROXY_HOPS: '1',
    CLOUDINARY_CLOUD_NAME: 'staging', CLOUDINARY_API_KEY: 'key', CLOUDINARY_API_SECRET: 'secret',
  }, {
    storefrontRoot,
    orderEmailEnabled: true,
    otpChannel: { async send() { assert.fail('Staging must never send email.'); } },
  });
  const home = await fetch(origin + '/checkout');
  assert.match(await home.text(), /Test store, orders are not real/);
  assert.equal(home.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(home.headers.get('cross-origin-opener-policy'), 'same-origin-allow-popups');
  assert.match(home.headers.get('content-security-policy'), /frame-src https:\/\/accounts\.google\.com\/gsi\//);
  const robot = await fetch(origin + '/robots.txt');
  assert.equal(await robot.text(), 'User-agent: *\nDisallow: /\n');
  assert.equal(robot.headers.get('x-robots-tag'), 'noindex, nofollow');
  const browser = shopper(origin);
  const api = (path, options) => browser('/api' + path, options);
  const post = (body, status = 200) => ({ method: 'POST', body, status, headers: { Origin: ingress } });
  const auth = await api('/auth/options');
  assert.equal(auth.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.deepEqual(auth.value, { googleEnabled: true, emailOtpEnabled: false });
  await api('/auth/otp/request', post({ email: 'staging@example.test' }, 503));
  await api('/auth/otp/verify', post({ email: 'staging@example.test', code: '123456' }, 503));
  const { slug } = seedProducts[0];
  await browser('/products/' + slug);
  await api('/products/' + slug);
  await api('/cart/items', post({ slug, quantity: 1 }));
  await api('/orders', post({ address, acceptPolicies: true }, 401));
  await signInBuyer((path, options) => api(path, { ...options, headers: { Origin: ingress } }));
  await api('/orders', post({ address, acceptPolicies: true, paymentMethod: 'online' }, 400));
  const placed = await api('/orders', post({ address, acceptPolicies: true }, 201));
  const order = await Order.findOne({ number: placed.value.orderNumber }).lean();
  assert.equal(order.paymentMethod, 'cod');
  assert.deepEqual(order.emailEvents, []);
  await browser('/api/uploads/missing.webp', { status: 404 });

  const admin = await makeAdmin(origin, '/api');
  await admin('/api/admin/orders');
  const bytes = await sharp({ create: { width: 900, height: 100, channels: 3, background: 'orange' } }).png().toBuffer();
  const upload = await admin('/api/admin/media/image', {
    method: 'POST', status: 201, headers: { 'Content-Type': 'image/png', Origin: ingress }, raw: bytes,
  });
  assert.match(upload.value.url, /^https:\/\/res\.cloudinary\.com\/staging\//);
  assert.deepEqual(uploadCalls.map(({ public_id }) => Number(public_id.split('-w').at(-1))), [320, 640, 900]);
  assert.ok(uploadCalls.every((upload) => upload.cloud_name === 'staging' && upload.bytes.subarray(8, 12).toString() === 'WEBP'));
});
