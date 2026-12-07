import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import jwt from 'jsonwebtoken';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
export const googleClientId = 'test-client.apps.googleusercontent.com';
const keyId = 'test-google-key';

export function fixtureGoogleVerifier() {
  const client = new OAuth2Client();
  client.getFederatedSignonCertsAsync = async () => ({
    certs: { [keyId]: publicKey.export({ type: 'spki', format: 'pem' }) },
  });
  return client;
}

export function googleToken(nonce, overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign({
    iss: 'https://accounts.google.com', aud: googleClientId, iat: now,
    exp: now + 300, nonce, sub: 'buyer-sub', email: 'collector@gmail.com', email_verified: true,
    name: 'Test Customer', picture: 'https://images.example.test/profile.png', ...overrides,
  }, privateKey, { algorithm: 'RS256', keyid: keyId });
}

export async function signInBuyer(client, {
  name = 'Test Customer', email = randomUUID() + '@example.test', sub = 'google:' + email, phone = '9876543210',
} = {}) {
  const { value } = await client('/auth/google/challenge', { method: 'POST', body: {} });
  const signed = await client('/auth/google', {
    method: 'POST', body: { idToken: googleToken(value.nonce, { name, email, sub }) },
  });
  if (phone && signed.value.profileRequired) {
    await client('/auth/profile', { method: 'PUT', body: { name, phone, acceptTerms: true } });
  } else if (phone && !signed.value.phone) {
    await client('/auth/phone', { method: 'PUT', body: { phone } });
  }
  return signed;
}

export async function deleteBuyer(client, { email, status = 204, sub = 'google:' + email }) {
  const { value } = await client('/account/delete/challenge', { method: 'POST', body: {} });
  return client('/account/delete', {
    method: 'POST', body: { idToken: googleToken(value.nonce, { sub }), confirm: true }, status,
  });
}
