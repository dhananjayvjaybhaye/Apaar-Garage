import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emailMessage } from '../src/services/order-email.js';
import { otpEmailMessage } from '../src/services/otp-channel.js';
import { readEmailOptions } from '../src/config/email.js';

const order = {
  number: 'AG-123',
  emailAddress: 'buyer@example.test',
  totalPaise: 31400,
  deliveryEstimate: '3 < 7 days',
};
const settings = readEmailOptions({
  NODE_ENV: 'production', EMAIL_FROM: 'orders@example.test', RESEND_API_KEY: 'example',
  EMAIL_SITE_URL: 'https://shop.example.test', EMAIL_SUPPORT_EMAIL: 'help@example.test',
});
const otp = (purpose) => otpEmailMessage({
  destination: order.emailAddress, code: '001234', purpose, expiresInMinutes: 10,
}, settings);

test('transactional email HTML contains only the store logo and first-party branding', () => {
  const orders = ['placed', 'shipped', 'delivered', 'cancelled'].map((kind) =>
    emailMessage(order, kind, settings.from, settings.logoUrl, settings.supportEmail));
  for (const { html, text, from } of [...orders, otp('sign-in'), otp('account-deletion')]) {
    assert.equal(from.name, 'Apaar Garage');
    assert.match(html, /<strong>Apaar Garage<\/strong>/);
    assert.match(html, /alt="Apaar Garage"/);
    assert.match(html, /<p>Apaar Garage · help@example.test<\/p>/);
    assert.match(text, /Apaar Garage · help@example.test$/);
    assert.deepEqual([...html.matchAll(/\b(?:href|src|action|background|srcset)\s*=\s*"([^"]*)"/gi)].map((match) => match[1]), [
      'https://shop.example.test/logo/header.png',
    ]);
    assert.doesNotMatch(html, /resend|brevo|sent via|powered by|<a\b|<iframe\b|url\(|tracking.pixel/i);
    assert.doesNotMatch(text, /resend|brevo|sent via|powered by/i);
  }
  assert.match(orders[0].html, /3 &lt; 7 days/);
});

test('code emails show the code, expiry and ignore instruction without marketing or an unsubscribe link', () => {
  for (const purpose of ['sign-in', 'account-deletion']) {
    const { text, html } = otp(purpose);
    for (const body of [text, html]) {
      assert.match(body, /001234/);
      assert.match(body, /expires in 10 minutes/);
      assert.match(body, /didn’t request this code, you can ignore this email/i);
      assert.doesNotMatch(body, /unsubscribe|newsletter|offers/i);
    }
  }
});
