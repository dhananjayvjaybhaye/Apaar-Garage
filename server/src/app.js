// Assembles HTTP middleware and mounts the store's public and admin routes.
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { errorHandler, HttpError } from './utils/http-error.js';
import { createAuthRouter } from './routes/auth.js';
import { createCartRouter } from './routes/cart.js';
import { readOrderRetentionDays } from './config/store-policy.js';
import { createSettingsService, settingsDefaults } from './services/store-settings.js';
import { createStoreSettingsRouter, storeInfo } from './routes/store-settings.js';
import { createCouponInitializer } from './services/discounts.js';
import { createCouponsRouter } from './routes/coupons.js';
import { createBlockedContactsRouter } from './routes/blocked-contacts.js';
import { readAppOptions } from './utils/config.js';
import { createOrdersRouter, createAdminOrdersRouter } from './routes/orders.js';
import { createAdminSupportRouter, createSupportRouter } from './routes/support.js';
import { createAdminNewsletterRouter, createNewsletterRouter } from './routes/newsletter.js';
import { createReviewsRouter } from './routes/reviews.js';
import { productsRouter } from './routes/products.js';
import { createShopper } from './middleware/shopper.js';
import { deliveryHandler } from './controllers/delivery.js';
import { identifyRequest, noStore, protectWrites, requestLimit } from './middleware/http.js';
import { createShopAccountRouter } from './routes/shop-account.js';
import { createAdminProductMediaRouter } from './routes/admin-product-media.js';
import { cleanUnusedMedia } from './services/product-media-cleanup.js';
import { createProductMedia } from './services/product-media.js';
import { createAdminProductImportsRouter } from './routes/admin-product-imports.js';
import { configuredProductExtractor } from './services/product-extraction.js';
import { createAdminProductsRouter } from './routes/admin-products.js';
import { createAdminSessions } from './middleware/admin-session.js';
import { createAdminAuthRouter } from './routes/admin-auth.js';
import { createAdminOverviewRouter } from './routes/admin-overview.js';
import { createAdminFulfillmentRouter } from './routes/admin-fulfillment.js';
import { createSession } from './middleware/session.js';
import { requirePermission } from './middleware/administrator.js';
import { adminPermission } from './config/admin-permissions.js';
import { pincodeDirectoryPath } from './services/pincode-directory.js';
import { createBuyerOtp } from './services/buyer-otp.js';
import { createGoogleLink } from './services/google-link.js';
import { createGoogleIdentity } from './services/google-identity.js';
import { storefrontDirectory } from './config/deployment.js';
import { createStorefront } from './middleware/storefront.js';

export function createApp({
  orderEmailEnabled = false,
  options = readAppOptions(),
  settings = createSettingsService(settingsDefaults(options.payment)),
  productMedia = options.productMedia,
  productExtractor = configuredProductExtractor(),
  googleVerifier,
  otpChannel,
  otpClock,
  sessionClock,
  mailer,
  storefrontRoot = storefrontDirectory,
} = {}) {
  const app = express();
  const api = express.Router();
  const { production, origins, secret, businessSecret, staging, payment: paymentOptions } = options;
  const session = createSession(production, sessionClock);
  const admin = createAdminSessions(options.adminSecurity, session);
  const media = createProductMedia(staging ? { ...productMedia, localDirectory: null } : productMedia);
  if (options.proxyHops) app.set('trust proxy', options.proxyHops);
  else if (options.adminSecurity.trustLoopbackProxy) app.set('trust proxy', 'loopback');
  if (staging) {
    app.use((_req, res, next) => { res.set('X-Robots-Tag', 'noindex, nofollow'); next(); });
    app.get('/robots.txt', noStore, (_req, res) => res.type('text/plain').send('User-agent: *\nDisallow: /\n'));
  }
  app.get('/health', noStore, (_req, res) => res.json({ status: 'ok' }));
  app.use(identifyRequest);
  api.use(['/admin', '/auth/admin'], noStore);
  const shopper = createShopper(session, secret, production);
  const google = createGoogleIdentity({ clientId: options.googleLoginEnabled ? options.googleClientId : undefined,
    secure: production, verifier: googleVerifier });
  const otp = createBuyerOtp({ secret, secure: production,
    channel: !staging && options.emailOtpEnabled !== false ? otpChannel : undefined, clock: otpClock });
  const googleLink = createGoogleLink(secret, production);
  const initializeCoupons = createCouponInitializer(paymentOptions.couponDefaults);
  const payment = {
    ...paymentOptions,
    onlineEnabled: !staging && paymentOptions.onlineEnabled,
    settings,
    initializeCoupons,
    orderEmailEnabled: !staging && orderEmailEnabled,
    riskSecret: businessSecret,
  };

  api.use(
    helmet({
      strictTransportSecurity: production ? undefined : false,
    }),
  );
  api.use(cors({ origin: origins, credentials: true }));
  api.use(requestLimit({ limit: 300, message: 'Too many requests. Try again later.' }));
  api.use(protectWrites(origins));
  const parseJson = express.json({ limit: '16kb' });
  api.use((req, res, next) => {
    // Settings can include 500 delivery rules and have a dedicated parser after owner verification.
    if (req.method === 'PUT' && /^\/admin\/settings\/?$/i.test(req.path)) return next();
    parseJson(req, res, next);
  });
  api.use(cookieParser());
  api.use('/products', createReviewsRouter(session.requireUser), productsRouter);
  api.use('/newsletter', createNewsletterRouter(session, businessSecret));
  api.use('/admin/newsletter', createAdminNewsletterRouter(admin.requireAdmin, businessSecret));
  api.use('/support', createSupportRouter(session));
  api.use('/admin/support', createAdminSupportRouter(admin.requireAdmin));
  api.use('/auth/admin', createAdminAuthRouter(options.adminSecurity, admin));
  api.use('/auth', createAuthRouter({ session, google, otp, googleLink, mergeGuestCart: shopper.mergeGuestCart }));
  api.use('/admin/overview', createAdminOverviewRouter(admin.requireAdmin, settings, staging ? null : mailer));
  api.use('/cart', createCartRouter(shopper.identify, payment));
  api.use('/account', createShopAccountRouter(session, google, otp, readOrderRetentionDays()));
  api.get('/store-info', storeInfo(settings));
  api.use('/admin/settings', createStoreSettingsRouter(admin.requireAdmin, settings));
  api.use('/admin/coupons', createCouponsRouter(admin.requireAdmin, initializeCoupons));
  api.use('/admin/blocked-contacts', createBlockedContactsRouter(admin.requireAdmin));
  api.get('/delivery', deliveryHandler(payment));
  api.get('/locations/pincodes.json', (_req, res) => res.sendFile(pincodeDirectoryPath, { maxAge: '1d' }));
  api.use('/orders', createOrdersRouter(session.requireUser, payment));
  if (media.localDirectory)
    api.use('/uploads', express.static(media.localDirectory, { index: false, redirect: false }));
  api.use('/admin/media', createAdminProductMediaRouter(admin.requireAdmin, media));
  api.use(
    '/admin/product-imports',
    createAdminProductImportsRouter(admin.requireAdmin, {
      media,
      secret: businessSecret,
      extractor: productExtractor,
      settings,
    }),
  );
  api.use('/admin/products', createAdminProductsRouter(admin.requireAdmin, settings, () => cleanUnusedMedia(media)));
  api.use('/admin/orders', createAdminOrdersRouter(admin.requireAdmin, payment));
  api.use('/admin', createAdminFulfillmentRouter(admin.requireAdmin));
  api.use('/admin', admin.requireAdmin, requirePermission(adminPermission.adminUsers));
  const notFound = () => { throw new HttpError(404, 'Route not found.'); };
  api.use(notFound);
  app.use('/api', api);
  if (options.serveStorefront) {
    // The storefront still reads the catalog through the original /products URLs.
    app.use((req, res, next) => /^\/products(?:\/|$)/i.test(req.path) ? api(req, res, next) : next());
    app.use(createStorefront(storefrontRoot, options));
  } else {
    app.use(api);
  }
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
