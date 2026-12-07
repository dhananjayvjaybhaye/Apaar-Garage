import { isIP } from 'node:net';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

export const storefrontDirectory = fileURLToPath(new URL('../../../client/dist/apaar-garage/browser/', import.meta.url));
export const isStaging = (env) => env.APP_ENV === 'staging';

export function readDeployment(env) {
  const staging = isStaging(env);
  if (env.APP_ENV) z.enum(['development', 'production', 'staging']).parse(env.APP_ENV);
  const bindAddress = env.BIND_ADDRESS?.trim() || '127.0.0.1';
  if (!isIP(bindAddress)) throw new Error('Set BIND_ADDRESS to an IP address.');
  const proxy = env.APP_TRUST_PROXY_HOPS?.trim();
  const proxyHops = proxy ? z.coerce.number().int().min(1).max(10).parse(proxy) : undefined;
  const serve = env.SERVE_STOREFRONT?.trim();
  const serveStorefront = serve ? z.enum(['true', 'false']).parse(serve) === 'true' : staging;
  return { staging, bindAddress, proxyHops, serveStorefront };
}
