import assert from 'node:assert/strict';
import { test } from 'node:test';
import { disableResendTracking } from '../src/services/resend-tracking.js';

const domainId = 'd91cd9bd-1176-453e-8fc1-35364d380206';
const settings = { domainId, apiKey: 'test-domain-key', from: 'orders@example.test' };

test('Resend setup turns off open and click tracking and reads back both flags', async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({ url, ...options });
    return Response.json({
      name: 'example.test', open_tracking: calls.length === 1, click_tracking: calls.length === 1,
    });
  };
  await disableResendTracking(settings, fetcher);
  assert.deepEqual(calls.map((call) => call.method ?? 'GET'), ['GET', 'PATCH', 'GET']);
  assert.ok(calls.every((call) => call.url === 'https://api.resend.com/domains/' + domainId));
  assert.equal(calls[1].headers.Authorization, 'Bearer test-domain-key');
  assert.deepEqual(JSON.parse(calls[1].body), { open_tracking: false, click_tracking: false });
});

test('Resend tracking setup rejects a sender-domain mismatch and any enabled flag', async () => {
  await assert.rejects(disableResendTracking(settings, async (_url, options) => {
    assert.equal(options.method, undefined);
    return Response.json({ name: 'other.example' });
  }), /must identify the domain/);
  await assert.rejects(disableResendTracking(settings, async () =>
    Response.json({ name: 'example.test', open_tracking: false, click_tracking: true }),
  ), /did not confirm/);
});
