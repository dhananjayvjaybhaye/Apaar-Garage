import { createEmailProvider, createLocalEmailProvider } from './email-providers.js';
import { createEmailQuota } from './email-quota.js';

export function createMailer(config, { fetcher, clock, log } = {}) {
  if (!config) return null;
  const { provider, from, logoUrl, supportEmail, limit } = config;
  const local = provider === 'local';
  const transport = local ? createLocalEmailProvider(log) : createEmailProvider(config, fetcher);
  const quota = local ? null : createEmailQuota(limit, clock);

  return {
    from, logoUrl, supportEmail,
    status: () => quota?.status() ?? null,
    ...(local && { inbox: transport.inbox }),
    async send(message, options) {
      if (!quota) return transport.send(message, options);
      const reservation = await quota.reserve(provider, options?.kind);
      try {
        await transport.send(message);
      } catch (error) {
        // Keep uncertain sends charged to the quota so a timeout cannot exhaust the free plan.
        if (error.rejected) await quota.settle(reservation, false);
        throw error;
      }
      // Once the provider accepts a message, its reservation still counts even if settlement fails.
      await quota.settle(reservation, true).catch(() => { console.error('Email accepted but its quota reservation could not be settled.'); });
    },
  };
}
