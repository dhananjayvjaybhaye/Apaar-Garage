import { Order } from '../models/order.js';
import { Product } from '../models/product.js';
import { ReturnRequest } from '../models/return-request.js';
import { StockMovement } from '../models/stock-movement.js';
import { defaultLowStock, indiaTimeZone, topSellerLimit } from '../config/admin-panel.js';
import { orderStatuses } from '../config/business.js';

const openOrderStates = ['placed', 'confirmed'];
const byDate = (date) => ({ $dateToString: { date, format: '%Y-%m-%d', timezone: indiaTimeZone } });
const window = ({ start, end }) => ({ $gte: start, $lt: end });
const sumIf = (condition, value = 1) => ({ $sum: { $cond: [condition, value, 0] } });
const collected = { $eq: ['$paymentStatus', 'collected'] };
const awaiting = { $and: [
  { $in: ['$status', openOrderStates] },
  { $eq: ['$needsConfirmation', true] },
  { $ne: ['$customerConfirmation.status', 'confirmed'] },
] };
const codPending = { $and: [
  { $eq: ['$status', 'delivered'] },
  { $eq: ['$paymentMethod', 'cod'] },
  { $eq: ['$paymentStatus', 'pending'] },
] };
const shippedStates = ['shipped', 'delivered', 'undelivered', 'returned_to_seller', 'returned'];
const reached = (statuses) => ({ $or: [
  { $in: ['$status', statuses] },
  { $gt: [{ $size: { $setIntersection: [{ $ifNull: ['$statusHistory.status', []] }, statuses] } }, 0] },
] });
const shipped = reached(shippedStates);
const delivered = reached(['delivered', 'returned']);
const packed = reached(['packed', ...shippedStates]);
const confirmed = reached(['confirmed', 'packed', ...shippedStates]);
const orderFields = {
  number: 1, status: 1, statusHistory: 1, createdAt: 1,
  needsConfirmation: 1, customerConfirmation: 1, items: 1, 'shipment.undeliveredReason': 1,
};
const productItems = [
  { $match: { status: { $ne: 'cancelled' } } },
  { $unwind: '$items' },
];

function summary(financial) {
  return [
    { $lookup: {
      from: ReturnRequest.collection.name, localField: 'number', foreignField: 'orderNumber',
      pipeline: [{ $limit: 1 }, { $project: { _id: 1 } }], as: 'returns',
    } },
    { $group: {
      _id: null, orders: { $sum: 1 },
      awaiting: sumIf(awaiting),
      confirmed: sumIf(confirmed),
      packed: sumIf(packed),
      shipped: sumIf(shipped),
      delivered: sumIf(delivered),
      returned: sumIf({ $gt: [{ $size: '$returns' }, 0] }),
      refused: sumIf({ $eq: ['$shipment.undeliveredReason', 'refused'] }),
      ...(financial && {
        sales: sumIf(collected, { $ifNull: ['$totalPaise', 0] }),
        paidOrders: sumIf(collected),
        cod: sumIf(codPending, { $ifNull: ['$totalPaise', 0] }),
      }),
    } },
  ];
}

async function ordersFor(period, financial, charts = false) {
  const [data] = await Order.aggregate([
    { $match: { createdAt: window(period) } },
    { $project: {
      ...orderFields, ...(financial && { paymentStatus: 1, paymentMethod: 1, totalPaise: 1 }),
    } },
    { $facet: {
      summary: summary(financial),
      ...(charts && {
        daily: [{ $group: {
          _id: byDate('$createdAt'), orders: { $sum: 1 }, awaiting: sumIf(awaiting),
          ...(financial && {
            sales: sumIf(collected, { $ifNull: ['$totalPaise', 0] }),
            paidOrders: sumIf(collected),
            cod: sumIf(codPending, { $ifNull: ['$totalPaise', 0] }),
          }),
        } }],
        statuses: [{ $group: { _id: '$status', value: { $sum: 1 } } }],
        products: [
          ...productItems,
          { $group: { _id: '$items.slug', name: { $last: '$items.name' }, value: { $sum: '$items.quantity' } } },
          { $sort: { value: -1, _id: 1 } },
          { $limit: topSellerLimit },
        ],
        categories: [
          ...productItems,
          { $group: { _id: { product: '$items.product', category: '$items.category' }, value: { $sum: '$items.quantity' } } },
          { $lookup: {
            from: Product.collection.name, localField: '_id.product', foreignField: '_id',
            pipeline: [{ $project: { category: 1 } }], as: 'product',
          } },
          { $group: { _id: { $ifNull: ['$_id.category', { $first: '$product.category' }, 'other'] }, value: { $sum: '$value' } } },
          { $sort: { value: -1, _id: 1 } },
        ],
        heatmap: [{ $group: {
          _id: {
            day: { $isoDayOfWeek: { date: '$createdAt', timezone: indiaTimeZone } },
            hour: { $hour: { date: '$createdAt', timezone: indiaTimeZone } },
          },
          value: { $sum: 1 },
        } }],
      }),
    } },
  ]);
  return data ?? {};
}

async function inventoryAt({ period, previous }, threshold) {
  const [result] = await Product.aggregate([
    { $match: { status: 'published', trashedAt: null } },
    { $lookup: {
      from: StockMovement.collection.name, localField: '_id', foreignField: 'product',
      pipeline: [
        { $match: { at: { $gte: previous.end } } },
        { $group: {
          _id: null,
          previous: { $sum: '$delta' },
          current: sumIf({ $gte: ['$at', period.end] }, '$delta'),
        } },
      ],
      as: 'movements',
    } },
    { $project: {
      threshold: { $ifNull: ['$lowStockThreshold', threshold ?? defaultLowStock] },
      current: { $subtract: ['$stock', { $ifNull: [{ $first: '$movements.current' }, 0] }] },
      previous: { $subtract: ['$stock', { $ifNull: [{ $first: '$movements.previous' }, 0] }] },
    } },
    { $group: {
      _id: null,
      current: sumIf({ $and: [{ $gt: ['$current', 0] }, { $lte: ['$current', '$threshold'] }] }),
      previous: sumIf({ $and: [{ $gt: ['$previous', 0] }, { $lte: ['$previous', '$threshold'] }] }),
    } },
  ]);
  return result ?? { current: 0, previous: 0 };
}

const rate = (count = 0, total = 0) => total ? 100 * count / total : 0;
const average = ({ sales = 0, paidOrders = 0 }) => paidOrders ? Math.round(sales / paidOrders) : 0;
const comparison = (current = 0, previous = 0) => ({ current, previous });
const named = ({ _id, value }) => ({ name: _id, value });

export async function dashboardAnalytics(selection, financial, threshold) {
  const { period, previous, dates, labels } = selection;
  const [current, prior, stock, returns] = await Promise.all([
    ordersFor(period, financial, true),
    ordersFor(previous, financial),
    inventoryAt(selection, threshold),
    ReturnRequest.aggregate([
      { $match: { createdAt: window(period) } },
      { $group: { _id: byDate('$createdAt'), value: { $sum: 1 } } },
    ]),
  ]);
  const now = current.summary?.[0] ?? {};
  const before = prior.summary?.[0] ?? {};
  const daily = new Map((current.daily ?? []).map(({ _id, ...data }) => [_id, data]));
  const returnDays = new Map(returns.map(({ _id, value }) => [_id, value]));
  const statusCounts = new Map((current.statuses ?? []).map(({ _id, value }) => [_id, value]));
  return {
    period: labels,
    kpis: {
      orders: comparison(now.orders, before.orders),
      awaiting: comparison(now.awaiting, before.awaiting),
      returnRate: comparison(rate(now.returned, now.orders), rate(before.returned, before.orders)),
      refusedRate: comparison(rate(now.refused, now.shipped), rate(before.refused, before.shipped)),
      lowStock: comparison(stock.current, stock.previous),
      ...(financial && {
        sales: comparison(now.sales, before.sales),
        averageOrderValue: comparison(average(now), average(before)),
        cod: comparison(now.cod, before.cod),
      }),
    },
    trend: dates.map((date) => {
      const recorded = daily.get(date) ?? {};
      return {
        date, orders: recorded.orders ?? 0, awaiting: recorded.awaiting ?? 0, returns: returnDays.get(date) ?? 0,
        ...(financial && { sales: recorded.sales ?? 0, averageOrderValue: average(recorded), cod: recorded.cod ?? 0 }),
      };
    }),
    statuses: orderStatuses.map((name) => ({ name, value: statusCounts.get(name) ?? 0 })),
    categories: (current.categories ?? []).map(named),
    products: (current.products ?? []).map(({ _id, name, value }) => ({ slug: _id, name: name ?? _id, value })),
    funnel: ['orders', 'confirmed', 'packed', 'shipped', 'delivered'].map((name) => ({ name, value: now[name] ?? 0 })),
    heatmap: (current.heatmap ?? []).map(({ _id, value }) => ({ day: _id.day, hour: _id.hour, value })),
  };
}
