import { disableResendTracking } from '../src/services/resend-tracking.js';

try {
  await disableResendTracking({
    apiKey: process.env.RESEND_SETUP_API_KEY,
    domainId: process.env.RESEND_DOMAIN_ID,
    from: process.env.EMAIL_FROM,
  });
  process.stdout.write('Resend open tracking and click tracking are off.\n');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
