import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Order } from '../src/models/order.js';
import { Product } from '../src/models/product.js';
import { ReturnRequest } from '../src/models/return-request.js';
import { StockMovement } from '../src/models/stock-movement.js';
import { SupportRequest } from '../src/models/support-request.js';
import { createOrPromoteAdministrator } from '../src/services/admin-bootstrap.js';
import { dashboardAnalytics } from '../src/services/admin-dashboard-analytics.js';
import { dashboardPeriod } from '../src/services/admin-dashboard-period.js';
import { makeAdmin, shopper, startStore } from './store-fixture.js';

const endpoint = '/admin/overview';
const at = (iso) => new Date(iso);
const now = at('2026-01-08T06:30:00Z');

test('dashboard period uses IST midnight and compares equal elapsed windows', () => {
  const { period, previous, labels, dates } = dashboardPeriod({ range: 'today' }, now);
  assert.equal(period.start.toISOString(), '2026-01-07T18:30:00.000Z');
  assert.equal(period.end.toISOString(), '2026-01-08T06:30:00.001Z');
  assert.equal(previous.start.toISOString(), '2026-01-06T18:30:00.000Z');
  assert.equal(previous.end.toISOString(), '2026-01-07T06:30:00.001Z');
  assert.deepEqual(dates, ['2026-01-08']);
  assert.deepEqual(labels, {
    from: '2026-01-08', to: '2026-01-08', previousFrom: '2026-01-07', previousTo: '2026-01-07',
  });
  assert.equal(dashboardPeriod({ range: '90' }, now).dates.length, 90);
  assert.throws(() => dashboardPeriod({ range: 'custom', from: '2026-01-09', to: '2026-01-08' }, now), { status: 400 });
  assert.throws(() => dashboardPeriod({ range: 'custom', from: '2024-01-01', to: '2026-01-08' }, now), { status: 400 });
  assert.throws(() => dashboardPeriod({ range: '7', from: '2026-01-05' }, now), { status: 400 });
});

test('dashboard aggregates order cohorts, event trends and inventory, and gates finances and workspace data', async (t) => {
  const origin = await startStore(t);
  const admin = await makeAdmin(origin);
  const product = await Product.findOne({ category: 'car' }).lean();
  const item = { product: product._id, slug: product.slug, name: product.name, quantity: 2 };
  const order = (number, date, extra) => ({
    number, createdAt: at(date), status: 'delivered', paymentMethod: 'cod',
    paymentStatus: 'collected', totalPaise: 10_000, items: [item], ...extra,
  });

  await Order.collection.insertMany([
    order('dashboard-prior', '2026-01-07T04:00:00Z', { totalPaise: 5600 }),
    order('dashboard-excluded', '2026-01-07T08:00:00Z', { totalPaise: 550_000 }),
    order('dashboard-start', '2026-01-07T18:30:00Z', {
      status: 'placed', needsConfirmation: true, paymentStatus: 'pending', totalPaise: 424_242,
    }),
    order('dashboard-collected', '2026-01-07T19:30:00Z', {
      items: [{ ...item, category: 'truck' }],
    }),
    order('dashboard-cod', '2026-01-08T01:00:00Z', { paymentStatus: 'pending', totalPaise: 26_000 }),
    order('dashboard-refused', '2026-01-08T02:00:00Z', {
      status: 'returned_to_seller', paymentStatus: 'pending', shipment: { undeliveredReason: 'refused' },
    }),
  ]);
  await ReturnRequest.collection.insertMany([
    { orderNumber: 'dashboard-collected', createdAt: at('2026-01-08T03:00:00Z') },
    { orderNumber: 'dashboard-collected', createdAt: at('2026-01-08T04:00:00Z') },
  ]);
  await Product.updateMany({}, { $set: { stock: 10 } });
  await Product.updateOne({ _id: product._id }, { $set: { stock: 2, lowStockThreshold: 3 } });
  await StockMovement.create({ product: product._id, reason: 'adjustment', delta: -5, at: at('2026-01-08T03:00:00Z') });

  const data = await dashboardAnalytics(dashboardPeriod({ range: 'today' }, now), true, 3);
  assert.deepEqual(data.kpis.sales, { current: 10_000, previous: 5600 });
  assert.deepEqual(data.kpis.averageOrderValue, { current: 10_000, previous: 5600 });
  assert.deepEqual(data.kpis.orders, { current: 4, previous: 1 });
  assert.deepEqual(data.kpis.cod, { current: 26_000, previous: 0 });
  assert.deepEqual(data.kpis.awaiting, { current: 1, previous: 0 });
  assert.deepEqual(data.kpis.lowStock, { current: 1, previous: 0 });
  assert.equal(data.kpis.returnRate.current, 25);
  assert.equal(data.kpis.refusedRate.current, 100 / 3);
  assert.deepEqual(data.trend[0], {
    date: '2026-01-08', orders: 4, awaiting: 1, returns: 2, sales: 10_000, averageOrderValue: 10_000, cod: 26_000,
  });
  assert.deepEqual(data.funnel.map(({ value }) => value), [4, 3, 3, 3, 2]);
  assert.deepEqual(data.categories, [{ name: 'car', value: 6 }, { name: 'truck', value: 2 }]);
  assert.deepEqual(data.heatmap.find(({ hour }) => hour === 0), { day: 4, hour: 0, value: 1 });

  const route = endpoint + '/dashboard?range=custom&from=2026-01-08&to=2026-01-08';
  const ownerDashboard = (await admin(route)).value;
  assert.deepEqual(ownerDashboard.analytics.kpis.sales, { current: 10_000, previous: 555_600 });
  const email = 'dashboard-staff@example.test';
  const password = 'sample-password';
  await createOrPromoteAdministrator(email, password, 'staff');
  const staff = shopper(origin);
  const login = await staff('/auth/admin/login', { method: 'POST', body: { email, password } });
  assert.equal(login.value.access, 'staff');
  assert.equal(login.value.environment, 'Local');
  assert.ok(!login.value.permissions.includes('dashboard.finance'));
  const staffDashboard = (await staff(route)).value;
  assert.equal(staffDashboard.analytics.kpis.orders.current, 4);
  assert.ok(!Object.hasOwn(staffDashboard, 'sales'));
  assert.ok(!Object.hasOwn(staffDashboard.counts, 'codToCollect'));
  for (const key of ['sales', 'averageOrderValue', 'cod']) {
    assert.ok(!Object.hasOwn(staffDashboard.analytics.kpis, key));
    assert.ok(!Object.hasOwn(staffDashboard.analytics.trend[0], key));
  }
  await staff(endpoint + '/audit', { status: 403 });

  const invited = shopper(origin);
  for (const suffix of ['/dashboard', '/search?q=dashboard', '/notifications'])
    await invited(endpoint + suffix, { status: 401 });
  const search = (request, q) => request(endpoint + '/search?' + new URLSearchParams({ q }));
  assert.deepEqual((await search(staff, 'dashboard-start')).value.items, [{
    label: 'dashboard-start', detail: 'Order', path: '/admin/orders/dashboard-start',
  }]);
  assert.ok((await search(staff, product.slug)).value.items.some(({ path }) => path.endsWith('/view')));
  assert.ok((await search(admin, product.slug)).value.items.some(({ path }) => path.endsWith('/' + product.slug)));
  assert.deepEqual((await search(staff, '.*')).value.items, []);

  const recent = new Date();
  await Order.collection.insertOne({ ...order('dashboard-new', recent, { status: 'confirmed' }), emailAddress: 'private@example.test' });
  await SupportRequest.collection.insertOne({
    ticketNumber: 'DASH-TICKET', status: 'open', acknowledgeBy: recent,
    dueAt: new Date(+recent + 86_400_000), email: 'private@example.test', message: 'Private details',
  });
  const notifications = (await staff(endpoint + '/notifications')).value.items;
  assert.deepEqual(notifications.map(({ label, detail }) => [label, detail]), [
    ['DASH-TICKET', 'Acknowledgement deadline'], ['dashboard-new', 'New order'],
  ]);
  assert.ok(notifications[0].urgent);
  assert.doesNotMatch(JSON.stringify(notifications), /private@example|Private details/);
});
