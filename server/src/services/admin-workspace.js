import { Order } from '../models/order.js';
import { Product } from '../models/product.js';
import { SupportRequest } from '../models/support-request.js';
import { ticketDueSoonHours } from '../config/admin-panel.js';
import { adminPermission as p, hasAdminPermission } from '../config/admin-permissions.js';

const can = (user, permission) => hasAdminPermission(user, permission);
const ignored = Promise.resolve([]);
const limit = 6;

export async function searchWorkspace(user, query) {
  const match = new RegExp(RegExp.escape(query), 'i');
  const [orders, products] = await Promise.all([
    can(user, p.orders) ? Order.find({ number: match }).select('number -_id')
      .sort({ createdAt: -1 }).limit(limit).lean() : ignored,
    can(user, p.productRead) ? Product.find({
      trashedAt: null, $or: ['name', 'sku', 'slug'].map((field) => ({ [field]: match })),
    }).select('name sku slug -_id').sort({ name: 1, slug: 1 }).limit(limit).lean() : ignored,
  ]);
  return [
    ...orders.map(({ number }) => ({
      label: number, detail: 'Order', path: '/admin/orders/' + encodeURIComponent(number),
    })),
    ...products.map(({ name, sku, slug }) => ({
      label: name, detail: sku ?? 'Product',
      path: '/admin/products/' + encodeURIComponent(slug) + (can(user, p.productWrite) ? '' : '/view'),
    })),
  ];
}

export async function workspaceNotifications(user, now = new Date()) {
  const cutoff = new Date(+now + ticketDueSoonHours * 60 * 60_000);
  const newSince = new Date(+now - 7 * 24 * 60 * 60_000);
  const [orders, tickets] = await Promise.all([
    can(user, p.orders) ? Order.find({ createdAt: { $gte: newSince } })
      .select('number createdAt -_id').sort({ createdAt: -1 }).limit(limit).lean() : ignored,
    can(user, p.support) ? SupportRequest.aggregate([
      { $match: {
        anonymizedAt: { $exists: false }, ticketNumber: { $type: 'string' },
        $or: [
          { status: 'open', acknowledgeBy: { $lte: cutoff } },
          { status: { $in: ['open', 'acknowledged'] }, dueAt: { $lte: cutoff } },
        ],
      } },
      { $project: {
        _id: 0, ticketNumber: 1,
        acknowledgement: { $and: [
          { $eq: ['$status', 'open'] }, { $ne: [{ $ifNull: ['$acknowledgeBy', null] }, null] },
          { $or: [{ $eq: [{ $ifNull: ['$dueAt', null] }, null] }, { $lte: ['$acknowledgeBy', '$dueAt'] }] },
        ] },
        acknowledgeBy: 1, dueAt: 1,
      } },
      { $set: { at: { $cond: ['$acknowledgement', '$acknowledgeBy', '$dueAt'] } } },
      { $sort: { at: 1, ticketNumber: 1 } },
      { $limit: limit },
    ]) : ignored,
  ]);
  return [
    ...tickets.map(({ ticketNumber, acknowledgement, at }) => ({
      id: 'ticket:' + ticketNumber + ':' + at.toISOString(),
      label: ticketNumber, detail: acknowledgement ? 'Acknowledgement deadline' : 'Resolution deadline',
      at, path: '/admin/support/' + encodeURIComponent(ticketNumber), urgent: +at <= +now,
    })),
    ...orders.map(({ number, createdAt }) => ({
      id: 'order:' + number, label: number, detail: 'New order', at: createdAt,
      path: '/admin/orders/' + encodeURIComponent(number), urgent: false,
    })),
  ];
}
