import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { BuyerSession } from '../src/models/buyer-session.js';
import { googleToken } from './google-fixture.js';
import { shopper, startStore } from './store-fixture.js';

const day = 86_400_000;
const post = (body, status = 200) => ({ method: 'POST', body, status });
const buyerCookie = (response) => response.headers.getSetCookie().find((value) => value.startsWith('apaar_session='));

test('remembered buyer sessions slide for 60 days and logout or account deletion revoke their tokens', async (t) => {
  let now = Date.now();
  const origin = await startStore(t, {}, { sessionClock: () => now });
  const fresh = () => shopper(origin);
  const login = async (client, rememberDevice) => {
    const { value } = await client('/auth/google/challenge', post({}));
    return client('/auth/google', post({ idToken: googleToken(value.nonce), rememberDevice }));
  };
  const replay = (cookie) => fresh()('/auth/me', {
    status: 401, headers: { Cookie: cookie.split(';')[0] },
  });

  const temporary = fresh();
  const { headers } = await login(temporary, false);
  const short = buyerCookie({ headers });
  assert.doesNotMatch(short, /Max-Age|Expires/i);
  assert.match(short, /HttpOnly/i);

  const buyer = fresh();
  const remembered = await login(buyer, true);
  const cookie = buyerCookie(remembered);
  assert.match(cookie, /Max-Age=5184000/i);
  const token = cookie.split(';')[0].split('=')[1];
  const recordId = createHash('sha256').update(token).digest('hex');
  assert.equal(+((await BuyerSession.findById(recordId)).expiresAt), now + 60 * day);
  assert.equal(await BuyerSession.findById(token), null);

  now += 59 * day;
  await replay(short);
  const renewed = await buyer('/auth/me');
  assert.match(buyerCookie(renewed), /Max-Age=5184000/i);
  assert.equal(+((await BuyerSession.findById(recordId)).expiresAt), now + 60 * day);
  now += 2 * day;
  await buyer('/auth/me');
  const other = fresh();
  const otherCookie = buyerCookie(await login(other, true));
  await buyer('/auth/logout', post({}, 204));
  await replay(cookie);
  await other('/auth/me');

  const third = fresh();
  const thirdCookie = buyerCookie(await login(third, true));
  const challenge = await other('/account/delete/challenge', post({}));
  await other('/account/delete', post({ idToken: googleToken(challenge.value.nonce), confirm: true }, 204));
  await replay(otherCookie);
  await replay(thirdCookie);
  assert.equal(await BuyerSession.countDocuments({ user: remembered.value.id }), 0);

  const idle = fresh();
  const idleCookie = buyerCookie(await login(idle, true));
  now += 60 * day;
  await replay(idleCookie);
});
