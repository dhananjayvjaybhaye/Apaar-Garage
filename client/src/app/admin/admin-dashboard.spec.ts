import { expect, test } from 'vitest';
import { AdminDashboard } from './admin-dashboard';
import { mountAdmin } from './admin-component-fixture';

const path = '/api/admin/overview/dashboard';
const analytics = {
  period: { from: '2026-01-08', to: '2026-01-08', previousFrom: '2026-01-07', previousTo: '2026-01-07' },
  kpis: {
    orders: { current: 4, previous: 2 },
    sales: { current: 15_000, previous: 10_000 },
    averageOrderValue: { current: 7500, previous: 5000 },
    cod: { current: 3500, previous: 0 },
    returnRate: { current: 25, previous: 20 },
  },
  trend: [{ date: '2026-01-08', orders: 4, awaiting: 1, returns: 1, sales: 15_000, averageOrderValue: 7500, cod: 3500 }],
  statuses: [{ name: 'placed', value: 2 }], categories: [], products: [], funnel: [], heatmap: [],
};
const metrics = { counts: {}, analytics, topSellers: [] };

test('owners see the financial KPIs and chart table, with prior-period changes', async () => {
  const page = await mountAdmin(AdminDashboard, { permissions: ['dashboard.read', 'dashboard.finance'] });
  expect(page.find('[role="status"]').textContent).toContain('Loading dashboard');
  page.http.expectOne(path).flush(metrics);
  await page.text('Average order value');
  await page.text('Sales trend');
  await page.text('+100%');
  await page.text('+5 pp');
  const table = page.find('table[aria-label], [aria-label="Sales trend data"] table');
  expect(table.textContent).toContain('₹150.00');
  const summary = page.find('details summary');
  expect(summary.textContent).toContain('sales trend');
});

test('staff see operational data and can apply custom dates, including validation and retry', async () => {
  const page = await mountAdmin(AdminDashboard, { permissions: ['dashboard.read'] });
  page.http.expectOne(path).flush(metrics);
  await page.text('Orders placed');
  expect(page.root.textContent).not.toContain('Sales trend');
  expect(page.root.textContent).not.toContain('Average order value');
  expect(page.root.textContent).not.toContain('COD to collect');

  page.field('#dashboard-period', 'custom');
  page.field('#dashboard-from', '2026-01-09');
  page.field('#dashboard-to', '2026-01-08');
  page.button('Apply dates').click();
  await page.text('Choose dates in order');
  page.http.expectNone((request) => request.url.startsWith(path));
  page.field('#dashboard-from', '2026-01-08');
  page.button('Apply dates').click();
  const query = path + '?range=custom&from=2026-01-08&to=2026-01-08';
  page.http.expectOne(query).flush({ message: 'Dashboard unavailable' }, { status: 500, statusText: 'Error' });
  await page.text('Dashboard unavailable');
  page.button('Retry').click();
  page.http.expectOne(query).flush(metrics);
  await page.text('Orders placed');
  page.http.verify();
});

test('shows the email warning at 80 percent and the blocked state at the cap', async () => {
  const page = await mountAdmin(AdminDashboard, { permissions: ['dashboard.read'] });
  const quota = { sent: 80, limit: 100, held: 0, resetAt: '2026-01-08T18:30:00Z', warning: true, blocked: false };
  page.http.expectOne(path).flush({ ...metrics, emailQuota: quota });
  await page.text('80 of 100 emails sent');
  await page.text('Daily email usage is at least 80%');
  page.button('Refresh').click();
  page.http.expectOne(path).flush({ ...metrics, emailQuota: { ...quota, sent: 100, blocked: true } });
  await page.text('Daily email limit reached');
  await page.text('New codes and routine order emails are paused');
  page.http.verify();
});
