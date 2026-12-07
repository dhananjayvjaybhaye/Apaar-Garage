import { Product } from '../models/product.js';
import { hasStoreOwner } from './admin-access.js';

const requiredSettings = [
  ['seller', 'legalName', 'Seller legal name'],
  ['seller', 'address', 'Seller business address'],
  ['customerCare', 'phone', 'Customer care phone'],
  ['customerCare', 'email', 'Customer care email'],
  ['grievanceOfficer', 'name', 'Grievance officer name'],
  ['grievanceOfficer', 'email', 'Grievance officer email'],
  ['grievanceOfficer', 'phone', 'Grievance officer phone'],
];

function hasSetting(value) {
  return (
    typeof value === 'string' &&
    Boolean(value.trim()) &&
    !/^(?:replace with\b|to be supplied\b|your (?:legal |seller |business )?address\b)/i.test(
      value.trim(),
    )
  );
}

export async function launchBlockers(settings, { googleLoginEnabled, googleClientId } = {}) {
  const blockers = requiredSettings
    .filter(([group, field]) => !hasSetting(settings[group]?.[field]))
    .map(([, , label]) => label + ' is missing.');
  if (googleLoginEnabled && !googleClientId) blockers.push('Set GOOGLE_CLIENT_ID to enable Google buyer sign-in.');
  if (!settings.invoicePrefix) blockers.push('Invoice prefix is unset.');
  if (!(await hasStoreOwner())) blockers.push('The store must have an owner.');
  const placeholders = await Product.countDocuments({ placeholder: true, status: 'published', trashedAt: null });
  if (placeholders) {
    blockers.push('Hide or archive published placeholder products (' + placeholders + ').');
  }
  return blockers;
}

export class LaunchCheckError extends Error {
  constructor(blockers) {
    super(
      'Production launch blocked. Resolve these items and restart:\n' +
        blockers.map((blocker) => '- ' + blocker).join('\n'),
    );
    this.name = 'LaunchCheckError';
  }
}

export const stagingLaunchWarning = 'Staging mode. Production launch checks are bypassed. Orders are test records, online payments and email delivery are disabled.';

export async function assertProductionReady(settings, options) {
  if (options?.staging) {
    console.warn(stagingLaunchWarning);
    return;
  }
  const blockers = await launchBlockers(settings, options);
  if (blockers.length) throw new LaunchCheckError(blockers);
}
