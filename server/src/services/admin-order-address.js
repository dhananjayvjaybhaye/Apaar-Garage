import { Order } from '../models/order.js';
import { deliveryFor } from './delivery.js';
import { assessCod, codIdentity, holdCodLocks, prepareCodLocks } from './cod-risk.js';
import { priceOrderTax } from './order-tax.js';
import { recordAudit } from './audit.js';
import { transaction } from './transaction.js';
import { HttpError } from '../utils/http-error.js';

const editable = ['placed', 'confirmed'];

export function canEditOrderAddress(order) {
  return editable.includes(order.status) && !order.invoiceNumber && !order.anonymizedAt;
}

export async function correctOrderAddress(number, address, options, audit) {
  const keys = codIdentity(address, options.riskSecret);
  await prepareCodLocks(keys);
  return transaction(async (session) => {
    const order = await Order.findOne({ number }).session(session).lean();
    if (!order) throw new HttpError(404, 'Order not found.');
    if (!canEditOrderAddress(order))
      throw new HttpError(409, 'The address can only be changed before packing.');
    const fields = Object.keys({ ...order.address, ...address }).filter(
      (key) => order.address?.[key] !== address[key],
    );
    if (!fields.length) return;
    const delivery = deliveryFor(options, address.pincode);
    if (order.paymentMethod === 'cod' && !delivery.cod)
      throw new HttpError(409, 'Cash on Delivery is unavailable for this pincode.');
    await holdCodLocks(keys, session);
    const risk =
      order.paymentMethod === 'cod'
        ? await assessCod({
            user: order.user,
            input: { address },
            keys,
            totalPaise: order.totalPaise,
            policy: options.risk,
            session,
            excludeOrder: order._id,
          })
        : {};
    const tax =
      order.seller?.gstRegistered && Array.isArray(order.taxBreakup)
        ? priceOrderTax(
            { ...order, discountPaise: order.discountPaise ?? 0 },
            order.seller,
            address.state,
          )
        : {};
    await Order.updateOne(
      { _id: order._id },
      {
        $set: {
          address,
          ...risk,
          ...tax,
          ...(order.address.pincode !== address.pincode && { deliveryEstimate: delivery.estimate }),
        },
        $unset: { customerConfirmation: 1 },
      },
      { session, runValidators: true },
    );
    await recordAudit(
      'order.address_updated',
      { ...audit, target: number, after: { fields } },
      session,
    );
  });
}
