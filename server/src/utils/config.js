// Validates environment settings at the boundary that uses them.
import { z } from 'zod';
import { readAdminSecurity } from '../config/admin-security.js';
import { readDeployment } from '../config/deployment.js';
import { readEmailOtpEnabled } from '../config/email.js';
import { readProductMedia } from '../config/product-media.js';
import { readPaymentOptions } from './payment-options.js';

const defaultPort = 3000;
const minimumSecretBytes = 32;

export function readPort(env = process.env) {
  const port = Number(env.PORT || defaultPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Set PORT to an integer from 1 to 65535.');
  }
  return port;
}

function readOrigins(value) {
  const origins = (value ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  for (const origin of origins) {
    const url = new URL(origin);
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin) {
      throw new Error(
        'CORS_ORIGINS must contain exact HTTP or HTTPS origins without trailing slashes.',
      );
    }
  }
  return origins;
}

export function readAppOptions(env = process.env) {
  const deployment = readDeployment(env);
  const originList = [env.CORS_ORIGINS, deployment.staging && env.RENDER_EXTERNAL_URL].filter(Boolean).join(',');
  const origins = readOrigins(originList);
  const secret = env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret) < minimumSecretBytes) {
    throw new Error('Set JWT_SECRET in server/.env to a random secret at least 32 bytes long.');
  }
  const businessSecret = env.BUSINESS_KEY_SECRET || secret;
  if (Buffer.byteLength(businessSecret) < minimumSecretBytes)
    throw new Error('Set BUSINESS_KEY_SECRET to at least 32 bytes.');
  const production = env.NODE_ENV === 'production';
  const googleClientId = env.GOOGLE_CLIENT_ID?.trim();
  const googleFlag = env.GOOGLE_LOGIN_ENABLED?.trim();
  return {
    ...deployment,
    adminSecurity: readAdminSecurity(env, secret, production),
    businessSecret,
    emailOtpEnabled: !deployment.staging && readEmailOtpEnabled(env),
    googleClientId,
    googleLoginEnabled: googleFlag ? z.enum(['true', 'false']).parse(googleFlag) === 'true' : Boolean(googleClientId),
    origins,
    secret,
    production,
    productMedia: readProductMedia(env),
    payment: readPaymentOptions(env),
  };
}

export function readDatabaseUri(env = process.env) {
  if (!env.MONGODB_URI) throw new Error('Set MONGODB_URI in server/.env.');
  return env.MONGODB_URI;
}
