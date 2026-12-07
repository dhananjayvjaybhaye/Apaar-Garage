import { Product } from '../models/product.js';
import { Order } from '../models/order.js';
import { ReturnRequest } from '../models/return-request.js';
import { SupportRequest } from '../models/support-request.js';
import { hasStoreOwner, noOwnerWarning } from './admin-access.js';
import { dashboardAnalytics } from './admin-dashboard-analytics.js';
import { dashboardPeriod } from './admin-dashboard-period.js';
import {
  defaultLowStock,
  ticketDueSoonHours,
  topSellerLimit,
} from '../config/admin-panel.js';

const openOrderStates = ['placed', 'confirmed'];
const openReturnStates = ['requested', 'approved', 'received'];

export const lowStockFilter = (threshold = defaultLowStock) => ({
  stock: { $gt: 0 },
  $expr: { $lte: ['$stock', { $ifNull: ['$lowStockThreshold', threshold] }] },
});

async function orderMetrics({ start, end }, financial) {
  const [counts, top] = await Promise.all([
    Order.aggregate([
      { $match: { status: { $in: ['placed', 'confirmed', 'delivered', 'undelivered'] } } },
      {
        $group: {
          _id: null,
          ordersToConfirm: { $sum: { $cond: [{ $eq: ['$status', 'placed'] }, 1, 0] } },
          ...(financial && { codToCollect: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$status', 'delivered'] },
                    { $eq: ['$paymentStatus', 'pending'] },
                    { $eq: ['$paymentMethod', 'cod'] },
                  ],
                },
                1,
                0,
              ],
            },
          } }),
          riskOrders: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $in: ['$status', openOrderStates] },
                    { $eq: ['$needsConfirmation', true] },
                    { $ne: ['$customerConfirmation.status', 'confirmed'] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          undelivered: { $sum: { $cond: [{ $eq: ['$status', 'undelivered'] }, 1, 0] } },
        },
      },
      { $project: { _id: 0 } },
    ]),
    financial ? Order.aggregate([
      { $match: { createdAt: { $gte: start, $lt: end }, paymentStatus: 'collected' } },
      { $unwind: '$items' },
      { $group: {
        _id: '$items.slug',
        name: { $last: '$items.name' },
        quantity: { $sum: '$items.quantity' },
      } },
      { $sort: { quantity: -1, _id: 1 } },
      { $limit: topSellerLimit },
    ]) : [],
  ]);
  return {
    counts: { ordersToConfirm: 0, ...(financial && { codToCollect: 0 }), riskOrders: 0, undelivered: 0, ...counts[0] },
    topSellers: top.map(({ _id, ...item }) => ({ slug: _id, ...item })),
  };
}

export async function adminDashboard(now = new Date(), threshold, query = {}, financial = false) {
  const selection = dashboardPeriod(query, now);
  const deadline = new Date(+now + ticketDueSoonHours * 60 * 60_000);
  const inventory = { status: 'published', trashedAt: null };
  const [orders, analytics, openReturns, ticketsDueSoon, lowStock, soldOut, hasOwner] = await Promise.all([
    orderMetrics(selection.period, financial),
    dashboardAnalytics(selection, financial, threshold),
    ReturnRequest.countDocuments({ status: { $in: openReturnStates } }),
    SupportRequest.countDocuments({
      anonymizedAt: { $exists: false },
      $or: [
        { status: 'open', acknowledgeBy: { $lte: deadline } },
        { status: { $in: ['open', 'acknowledged'] }, dueAt: { $lte: deadline } },
      ],
    }),
    Product.countDocuments({ ...inventory, ...lowStockFilter(threshold) }),
    Product.countDocuments({ ...inventory, stock: 0 }),
    hasStoreOwner(),
  ]);
  return {
    ...orders,
    analytics,
    ...(financial && { sales: analytics.trend.map(({ date, sales }) => ({ date, totalPaise: sales })) }),
    ownerWarning: hasOwner ? null : noOwnerWarning,
    counts: { ...orders.counts, openReturns, ticketsDueSoon, lowStock, soldOut },
  };
}
