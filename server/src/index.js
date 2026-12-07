// Validates startup settings, connects MongoDB, and starts the API.
import { createApp } from './app.js';
import { StorefrontBuildError } from './middleware/storefront.js';
import { connectDatabase, DatabaseConnectionError } from './services/database.js';
import mongoose from 'mongoose';
import { startOrderEmailWorker } from './services/order-email.js';
import { AdminLoginLimit, AdminSession, AuditLog } from './models/admin-security.js';
import { Coupon, CouponRedemption } from './models/coupon.js';
import { BlockedContact, CodLock } from './models/cod-risk.js';
import { StoreSettings } from './models/store-settings.js';
import { NewsletterSubscriber } from './models/newsletter-subscriber.js';
import { SupportRequest } from './models/support-request.js';
import { InvoiceCounter } from './models/invoice-counter.js';
import { Product } from './models/product.js';
import { ReturnRequest } from './models/return-request.js';
import { StockMovement } from './models/stock-movement.js';
import { Order } from './models/order.js';
import { CartItem } from './models/cart-item.js';
import { Review } from './models/review.js';
import { User } from './models/user.js';
import { assertProductionReady, LaunchCheckError } from './services/launch-check.js';
import { createSettingsService, settingsDefaults } from './services/store-settings.js';
import { hasStoreOwner, noOwnerWarning } from './services/admin-access.js';
import { BuyerOtp, BuyerOtpLimit } from './services/buyer-otp.js';
import { readEmailOptions } from './config/email.js';
import { createMailer } from './services/mailer.js';
import { EmailDay, EmailProviderGate, EmailReservation } from './services/email-quota.js';
import { BuyerSession } from './models/buyer-session.js';
import { emailOtpChannel } from './services/otp-channel.js';
import { GoogleChallenge } from './services/google-identity.js';
import { createProductMedia } from './services/product-media.js';
import { cleanUnusedMedia } from './services/product-media-cleanup.js';
import { purgeExpiredProducts } from './services/product-trash.js';
import { readAppOptions, readPort } from './utils/config.js';

try {
  const port = readPort();

  const email = readEmailOptions();
  const mailer = createMailer(email);
  const otpChannel = email?.otp ? emailOtpChannel(mailer) : null;
  const options = readAppOptions();
  const { bindAddress, production, staging } = options;
  if (!options.production && !options.googleClientId) {
    process.stdout.write('Google buyer sign-in is hidden. Set GOOGLE_LOGIN_ENABLED=true and GOOGLE_CLIENT_ID to enable it.\n');
  }
  const settings = createSettingsService(settingsDefaults(options.payment));
  const app = createApp({ options, settings, orderEmailEnabled: Boolean(email?.orders), otpChannel, mailer });
  await connectDatabase();
  await Promise.all([
    User.init(),
    GoogleChallenge.init(),
    BuyerOtp.init(),
    BuyerOtpLimit.init(),
    BuyerSession.init(),
    EmailDay.init(),
    EmailProviderGate.init(),
    EmailReservation.init(),
    AdminLoginLimit.init(),
    AdminSession.init(),
    AuditLog.init(),
    CartItem.init(),
    Order.init(),
    Review.init(),
    Product.init(),
    InvoiceCounter.init(),
    ReturnRequest.init(),
    StockMovement.init(),
    Coupon.init(),
    CouponRedemption.init(),
    BlockedContact.init(),
    CodLock.init(),
    StoreSettings.init(),
    NewsletterSubscriber.init(),
    SupportRequest.init(),
  ]);

  if (!(await hasStoreOwner())) console.warn(noOwnerWarning);
  if (production || staging) await assertProductionReady(await settings.read(), options);

  app.listen(port, bindAddress, (error) => {
    if (error) {
      console.error('Could not start the API. Check that PORT is available.');
      process.exitCode = 1;
      void mongoose.disconnect().catch(() => undefined);
      return;
    }
    process.stdout.write(`Apaar Garage API listening at http://${bindAddress}:${port}\n`);
    if (email?.orders) startOrderEmailWorker(mailer);
    const media = createProductMedia(options.productMedia);
    const sweep = async () => {
      try {
        await purgeExpiredProducts();
        await cleanUnusedMedia(media);
      } catch (error) {
        console.error('Product Trash cleanup will retry.', error.message);
      } finally {
        setTimeout(sweep, 60 * 60_000).unref();
      }
    };
    void sweep();
  });
} catch (error) {
  console.error(
    error instanceof DatabaseConnectionError || error instanceof LaunchCheckError || error instanceof StorefrontBuildError
      ? error.message
      : 'Could not start the API. Check the server environment settings and database access.',
  );
  await mongoose.disconnect().catch(() => undefined);
  process.exitCode = 1;
}
