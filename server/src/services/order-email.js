import { randomUUID } from 'node:crypto';
import { EmailQuotaError, isOrderConfirmation, receiptKinds } from './email-quota.js';
import { Order } from '../models/order.js';
import { brandedEmail, escapeHtml, storeName } from './email-brand.js';
import { addressLines } from '../utils/delivery-address.js';

const statuses = {
  placed: 'Order received',
  shipped: 'Order shipped',
  delivered: 'Order delivered',
  cancelled: 'Order cancelled',
};
const retryLimit = 6;
const minute = 60_000;

export function startOrderEmailWorker(mailer) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await deliverOrderEmails(mailer);
    } catch {
      console.error('Order email queue could not be processed. The worker will retry.');
    } finally {
      running = false;
    }
  };
  setInterval(tick, 15_000).unref();
  void tick();
}

function claimEmail(kind, now, lease) {
  return Order.findOneAndUpdate(
    { emailEvents: { $elemMatch: { kind, nextAttemptAt: { $lte: now } } } },
    {
      $set: {
        'emailEvents.$.lease': lease,
        'emailEvents.$.nextAttemptAt': new Date(now.getTime() + 3 * minute),
      },
      $inc: { 'emailEvents.$.attempts': 1 },
    },
    { returnDocument: 'after', sort: { 'emailEvents.nextAttemptAt': 1 }, timestamps: false },
  )
    .select('number totalPaise deliveryEstimate address +emailAddress emailEvents')
    .lean();
}

export async function deliverOrderEmails({ from, logoUrl, supportEmail, send }) {
  for (let count = 0; count < 12; count++) {
    const now = new Date();
    const lease = randomUUID();
    const order = await claimEmail({ $in: receiptKinds }, now, lease) ??
      await claimEmail({ $nin: receiptKinds }, now, lease);
    if (!order) return;
    const event = order.emailEvents.find((entry) => entry.lease === lease);
    const filter = { _id: order._id, 'emailEvents.lease': lease };
    if (!order.emailAddress || !(await Order.exists(filter))) continue;
    // Old orders may have both a receipt and a separate confirmation queued.
    const duplicate = event.kind === 'confirmed' && order.emailEvents.some((entry) =>
      entry.kind === 'placed' && (entry.sentAt || entry.nextAttemptAt));
    if (duplicate) {
      await Order.updateOne(filter, {
        $set: { 'emailEvents.$.skippedAt': now },
        $unset: { 'emailEvents.$.lease': 1, 'emailEvents.$.nextAttemptAt': 1 },
      }, { timestamps: false });
      continue;
    }
    const kind = event.kind === 'confirmed' ? 'placed' : event.kind;
    try {
      await send(emailMessage(order, kind, from, logoUrl, supportEmail), { kind });
    } catch (error) {
      if (error instanceof EmailQuotaError) {
        const confirmation = isOrderConfirmation(kind);
        await Order.updateOne(filter, {
          $set: confirmation ? { 'emailEvents.$.nextAttemptAt': error.retryAt } : { 'emailEvents.$.skippedAt': now },
          $unset: { 'emailEvents.$.lease': 1, ...(!confirmation && { 'emailEvents.$.nextAttemptAt': 1 }) },
          ...(confirmation && { $inc: { 'emailEvents.$.attempts': -1 } }),
        }, { timestamps: false });
        continue;
      }
      if (event.attempts < retryLimit) {
        await Order.updateOne(
          filter,
          {
            $set: {
              'emailEvents.$.nextAttemptAt': new Date(
                Date.now() + minute * 2 ** (event.attempts - 1),
              ),
            },
            $unset: { 'emailEvents.$.lease': 1 },
          },
          { timestamps: false },
        );
      } else {
        await Order.updateOne(
          filter,
          {
            $set: { 'emailEvents.$.failedAt': new Date() },
            $unset: { 'emailEvents.$.lease': 1, 'emailEvents.$.nextAttemptAt': 1 },
          },
          { timestamps: false },
        );
        console.error('An order email reached the retry limit.');
      }
      continue;
    }
    await Order.updateOne(
      filter,
      {
        $set: { 'emailEvents.$.sentAt': new Date() },
        $unset: { 'emailEvents.$.lease': 1, 'emailEvents.$.nextAttemptAt': 1 },
      },
      { timestamps: false },
    );
  }
}

export function emailMessage(order, kind, from, logoUrl, supportEmail = from) {
  const title = statuses[kind];
  const total = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(
    order.totalPaise / 100,
  );
  const status = {
    placed:
      'We received your order. Pay ' +
      total +
      ' in cash when it arrives. ' +
      order.deliveryEstimate,
    cancelled: 'Your order has been cancelled. Contact customer care if you need help.',
    shipped: 'Your order is on its way. ' + order.deliveryEstimate,
    delivered:
      'Your order has been marked delivered. If you need help, use the Contact us form and include your order number.',
  };
  const address = kind === 'cancelled' ? [] : addressLines(order.address);
  const addressText = address.length ? '\n\nDelivery address\n' + address.join('\n') : '';
  const addressHtml = address.length ? '<p><strong>Delivery address</strong><br>' + address.map(escapeHtml).join('<br>') + '</p>' : '';
  const content = `<p>Order: ${escapeHtml(order.number)}</p><p>${escapeHtml(status[kind])}</p>${addressHtml}`;
  return {
    from: { name: storeName, address: from },
    to: order.emailAddress,
    subject: title + ' · ' + order.number,
    text: `${storeName}\n${title}\nOrder: ${order.number}\n\n${status[kind]}${addressText}\n\n${storeName} · ${supportEmail}`,
    html: brandedEmail(title, content, { logoUrl, supportEmail }),
    messageId: '<' + order.number + '.' + kind + '@' + from.split('@').at(-1) + '>',
  };
}
