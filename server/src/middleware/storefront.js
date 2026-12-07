import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, dirname, join, posix, resolve } from 'node:path';
import { Router, static as serveStatic } from 'express';
import helmet from 'helmet';
import { noStore } from './http.js';

const testBanner = '<aside aria-label="Staging store" style="margin:0;padding:.5rem 1rem;text-align:center;background:#ffcb75;color:#1f160e;font:700 1rem system-ui">Test store, orders are not real</aside>';
const hashedAsset = /-[A-Za-z0-9_-]{8}\.[a-z\d]+$/;

export class StorefrontBuildError extends Error {}

export function createStorefront(root, { staging, production, googleLoginEnabled }) {
  let index;
  try {
    index = readFileSync(join(root, 'index.html'), 'utf8').replace(/\r\n?/g, '\n');
  } catch {
    throw new StorefrontBuildError('The Angular storefront build is missing. Run npm run build in client before starting the server.');
  }
  if (staging) index = index.replace(/<body\b[^>]*>/i, (body) => body + testBanner);
  // Angular inlines a small critical stylesheet loader in production builds.
  const scriptHashes = Array.from(index.matchAll(/<script>([\s\S]*?)<\/script>/gi), ([, script]) =>
    "'sha256-" + createHash('sha256').update(script).digest('base64') + "'",
  );
  const google = 'https://accounts.google.com/gsi/';
  const router = Router();
  router.use(helmet({
    strictTransportSecurity: production ? undefined : false,
    crossOriginOpenerPolicy: { policy: googleLoginEnabled ? 'same-origin-allow-popups' : 'same-origin' },
    contentSecurityPolicy: {
      directives: {
        scriptSrc: ["'self'", ...scriptHashes, ...(googleLoginEnabled ? [google + 'client'] : [])],
        ...(googleLoginEnabled && { frameSrc: [google] }),
        styleSrc: ["'self'", "'unsafe-inline'", ...(googleLoginEnabled ? [google + 'style'] : [])],
        connectSrc: ["'self'", 'https://res.cloudinary.com', ...(googleLoginEnabled ? [google] : [])],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        workerSrc: ["'self'", 'blob:'],
        upgradeInsecureRequests: production ? [] : null,
      },
    },
  }));
  router.get(['/', '/index.html'], noStore, (_req, res) => res.type('html').send(index));

  const outputDirectories = new Set([resolve(root), resolve(root, 'media')]);
  const assets = serveStatic(root, {
    index: false,
    redirect: false,
    setHeaders(res, path) {
      if (outputDirectories.has(dirname(path)) && hashedAsset.test(basename(path))) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    },
  });
  router.use((req, res, next) => {
    // Keep HTML on the index handler so every document gets the same caching and staging banner.
    if (posix.extname(decodeURIComponent(req.path)).toLowerCase() === '.html') return next();
    return assets(req, res, next);
  });
  router.get('/{*path}', (req, res, next) => {
    if (posix.extname(decodeURIComponent(req.path)) || !req.accepts('html')) return next();
    res.set('Cache-Control', 'no-store').type('html').send(index);
  });
  return router;
}
