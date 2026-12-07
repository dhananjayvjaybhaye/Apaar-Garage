import { createHash } from 'node:crypto';
import { storeName } from './email-brand.js';

/**
 * @typedef {object} EmailProvider
 * @property {string} name
 * @property {(message: {from: {name: string, address: string}, to: string, subject: string,
 *   text: string, html?: string, messageId?: string}) => Promise<void>} send
 */
export class EmailProviderError extends Error {
  constructor(status) {
    super('The email provider rejected the request.');
    // A timeout or upstream failure may still have accepted the email.
    this.rejected = status >= 400 && status < 500 && status !== 408 && status !== 409;
  }
}

function createResendProvider({ apiKey, from: sender }, fetcher) {
  const url = 'https://api.resend.com/emails';
  /** @type {EmailProvider} */
  return {
    name: 'resend',
    async send(message) {
      const { from, to, subject, text, html, messageId } = message;
      const headers = { Authorization: 'Bearer ' + apiKey };
      const body = {
        from: storeName + ' <' + sender + '>', to: [to], subject, text, ...(html && { html }),
      };
      if (from.address !== sender) throw new Error('The message must use the configured sender.');
      if (messageId) headers['Idempotency-Key'] = createHash('sha256').update(messageId).digest('hex');
      const response = await fetcher(url, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
        body: JSON.stringify(body),
      });
      await response.body?.cancel().catch(() => undefined);
      if (!response.ok) throw new EmailProviderError(response.status);
    },
  };
}

const adapters = {
  resend: createResendProvider,
  backup() { throw new Error('The backup email provider slot needs an adapter before it can send.'); },
};

export function createEmailProvider(config, fetcher = fetch) {
  if (!Object.hasOwn(adapters, config.provider)) throw new Error('Unknown email provider.');
  return adapters[config.provider](config, fetcher);
}

export function createLocalEmailProvider(log = (line) => process.stdout.write(line + '\n')) {
  const inbox = [];
  return {
    name: 'local',
    inbox: () => [...inbox].reverse(),
    async send(message, { kind, code } = {}) {
      if (code) log('Local email code for ' + message.to + ': ' + code);
      // Avoid rendering arbitrary mail HTML in the local admin inbox.
      inbox.push({ at: new Date(), kind, to: message.to, subject: message.subject, text: message.text });
      if (inbox.length > 100) inbox.shift();
    },
  };
}
