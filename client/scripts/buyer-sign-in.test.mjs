import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BuyerSession } from '../../server/src/models/buyer-session.js';
import { openAdminPreview } from './admin-preview.mjs';
import { eventually, openFormBrowser } from './form-browser.mjs';

const modal = 'document.querySelector("dialog.sign-in-dialog[open]")';
const header = '[...document.querySelectorAll(".account-nav button")].find(item => item.textContent.trim() === "Sign in")';
const inside = (label) => '[...' + modal + '.querySelectorAll("button")].find(item => item.textContent.trim() === ' + JSON.stringify(label) + ')';
const field = (id) => 'document.getElementById(' + JSON.stringify(id) + ')';

test('the storefront shares a responsive email sign-in dialog and finishes new profiles', { timeout: 110_000 }, async (t) => {
  const outbox = [];
  let now = Date.now();
  const { site } = await openAdminPreview(t, { GOOGLE_LOGIN_ENABLED: 'false', GOOGLE_CLIENT_ID: '' }, {
    otpClock: () => now,
    otpChannel: { async send(message) { outbox.push(message); } },
  });
  const browser = await openFormBrowser(t);
  const run = browser.evaluate;
  const wait = (label, expression) => eventually(label, () => run(expression));
  const content = (value) => modal + '?.innerText.includes(' + JSON.stringify(value) + ')';
  const signIn = (area) => '[...document.querySelectorAll("' + area + ' button")].find(item => item.textContent.trim() === "Sign in")';
  const set = (id, value) => run(`(() => {
    const input = ${field(id)};
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  const paste = (code) => run(`(() => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', ${JSON.stringify(code)});
    ${modal}.querySelector('[autocomplete="one-time-code"]').dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
    );
  })()`);
  const openFrom = async (selector) => {
    await wait('sign-in entry available', '!!' + selector);
    await run(selector + '.focus(); ' + selector + '.click()');
    await wait('shared dialog opened', '!!' + modal);
  };
  const close = async () => {
    await browser.pressKey('Escape');
    await wait('dialog closed', '!' + modal);
  };

  await browser.resize(390, 844);
  await browser.navigate(site);
  await openFrom(header);
  await wait('email field is focused after sign-in options load', 'document.activeElement.id === "buyer-sign-in-email"');
  assert.equal(await run(modal + '.querySelector("h2").textContent'), 'Sign in or create account');
  assert.ok(await run(modal + '.getBoundingClientRect().width <= innerWidth'));
  await browser.pressKey('Tab');
  assert.ok(await run(modal + '.contains(document.activeElement)'));
  assert.equal(await run('!!document.querySelector("app-google-button")'), false);
  await close();
  await wait('focus returns to sign-in trigger', 'document.activeElement === ' + header);

  await browser.navigate(site + '/wishlist');
  await openFrom(signIn('.wishlist'));
  await close();
  await wait('Sign up link', '!!document.querySelector(\'a[href="/signup"]\')');
  await run('document.querySelector(\'a[href="/signup"]\').click()');
  await wait('sign-up route opens the same dialog', '!!' + modal + ' && location.pathname === "/signup"');
  await close();

  await browser.navigate(site + '/checkout');
  await openFrom(signIn('.checkout'));
  await run(inside('Send code') + '.click()');
  await wait('email is validated', content('Enter a valid email address.'));
  await set('buyer-sign-in-email', 'browser-buyer@example.test');
  await run(inside('Send code') + '.click()');
  await wait('one-time-code input', '!!' + modal + '?.querySelector(\'[autocomplete="one-time-code"]\')');
  await wait('resend timer', content('Resend in'));
  assert.equal(outbox.length, 1);
  assert.equal(await run('document.activeElement.getAttribute("aria-label")'), 'Digit 1 of 6');
  assert.equal(await run(modal + '.querySelectorAll(\'[inputmode="numeric"]\').length'), 6);
  await run(`(() => {
    const input = ${modal}.querySelector('input[inputmode="numeric"]');
    input.value = '7';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  assert.equal(await run('document.activeElement.getAttribute("aria-label")'), 'Digit 2 of 6');
  await paste(outbox[0].code === '000000' ? '000001' : '000000');
  await run(inside('Verify code') + '.click()');
  await wait('wrong code shown', content('invalid or expired'));
  await paste(outbox[0].code.slice(0, 3) + ' ' + outbox[0].code.slice(3));
  await run(inside('Verify code') + '.click()');
  await wait('new profile stage', content('Finish your profile'));
  await set('buyer-profile-name', 'Browser Buyer');
  await set('buyer-profile-phone', '1234567890');
  await run(inside('Finish profile') + '.click()');
  await wait('Indian mobile validation', content('Enter a valid 10-digit Indian mobile number.'));
  await set('buyer-profile-phone', '+91 98765 43210');
  await run(modal + '.querySelector(\'input[type="checkbox"]\').click()');
  await run(inside('Finish profile') + '.click()');
  await wait('profile complete', '!' + modal);
  const readAccount = () => run('fetch("/api/auth/me").then(response => response.json())');
  assert.equal((await readAccount()).phone, '9876543210');
  assert.equal((await readAccount()).profileRequired, false);

  const signOut = '[...document.querySelectorAll(".account-nav button")].find(item => item.textContent.trim() === "Sign out")';
  await run(signOut + '.click()');
  now += 60_000;
  await openFrom(header);
  await run(modal + '.querySelector(\'input[type="checkbox"]\').click()');
  await set('buyer-sign-in-email', 'browser-buyer@example.test');
  await run(inside('Send code') + '.click()');
  await wait('code input for returning buyer', '!!' + modal + '?.querySelector(\'[autocomplete="one-time-code"]\')');
  await paste(outbox.at(-1).code);
  await run(inside('Verify code') + '.click()');
  await wait('returning buyer signs in without a profile step', '!' + modal);
  const account = await readAccount();
  assert.equal(account.name, 'Browser Buyer');
  assert.equal(await BuyerSession.countDocuments({ user: account.id, remembered: true }), 1);
});
