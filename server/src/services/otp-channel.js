import { brandedEmail, escapeHtml, storeName } from './email-brand.js';

/**
 * @typedef {object} OtpChannel
 * @property {(message: {destination: string, code: string, purpose: string, expiresInMinutes: number}) => Promise<unknown>} send
 */

export function otpEmailMessage({ destination, code, purpose, expiresInMinutes }, { from, logoUrl, supportEmail = from }) {
  const title = purpose === 'account-deletion' ? 'Confirm account closure' : 'Your sign-in code';
  const expiry = 'This code expires in ' + expiresInMinutes + ' minutes.';
  const ignored = 'If you didn’t request this code, you can ignore this email.';
  return {
    from: { name: storeName, address: from }, to: destination, subject: title + ' · ' + storeName,
    text: [storeName, title, code, expiry, ignored, storeName + ' · ' + supportEmail].join('\n\n'),
    html: brandedEmail(title, `<p style="font:700 32px monospace;letter-spacing:.18em">${escapeHtml(code)}</p>
      <p>${escapeHtml(expiry)}</p><p>${escapeHtml(ignored)}</p>`, { logoUrl, supportEmail }),
  };
}

/** @returns {OtpChannel | null} */
export function emailOtpChannel(mailer) {
  return mailer && { send: (message) => mailer.send(otpEmailMessage(message, mailer), { kind: message.purpose, code: message.code }) };
}

/** @type {OtpChannel} */
export const smsOtpChannel = {
  async send() { throw new Error('SMS code delivery is not enabled.'); },
};

/** @type {OtpChannel} */
export const whatsAppOtpChannel = {
  async send() { throw new Error('WhatsApp code delivery is not enabled.'); },
};
