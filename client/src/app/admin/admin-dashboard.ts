import { DatePipe, JsonPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { apiMessage } from '../api-message';
import { FormField, FieldControl } from '../ui/form-field/form-field';
import { AppSelect } from '../ui/select/select';
import { SelectOption } from '../ui/select/select-option';
import { AdminChart } from './admin-chart';
import { AdminCounter, formatMetric, type MetricFormat } from './admin-counter';
import { dashboardCharts, sparkline } from './admin-dashboard-charts';
import { AdminIcon } from './admin-icon';
import { AdminSessionStore } from './admin-session-store';
import { AdminTotpSetup } from './admin-totp-setup';
import { type AdminMetrics, type AuditEntry, type DashboardComparison, type DashboardMetric, auditActionLabel } from './admin-dashboard-types';

const ranges = [
  { key: 'today', label: 'Today' }, { key: '7', label: 'Last 7 days' },
  { key: '30', label: 'Last 30 days' }, { key: '90', label: 'Last 90 days' },
  { key: 'custom', label: 'Custom range' },
];
const cards: { key: DashboardMetric; label: string; format: MetricFormat; icon: string; financial?: boolean }[] = [
  { key: 'sales', label: 'Collected sales', format: 'money', icon: 'orders', financial: true },
  { key: 'orders', label: 'Orders placed', format: 'count', icon: 'dashboard' },
  { key: 'averageOrderValue', label: 'Average order value', format: 'money', icon: 'orders', financial: true },
  { key: 'cod', label: 'COD to collect', format: 'money', icon: 'orders', financial: true },
  { key: 'awaiting', label: 'Awaiting confirmation', format: 'count', icon: 'customers' },
  { key: 'returnRate', label: 'Return request rate', format: 'rate', icon: 'returns' },
  { key: 'refusedRate', label: 'Refused parcel rate', format: 'rate', icon: 'blocked' },
  { key: 'lowStock', label: 'Low stock', format: 'count', icon: 'products' },
];
const queues = [
  { key: 'ordersToConfirm', label: 'Orders to confirm', path: '/admin/orders', params: { status: 'placed' } },
  { key: 'riskOrders', label: 'Need customer confirmation', path: '/admin/orders', params: { needsConfirmation: '1' } },
  { key: 'undelivered', label: 'Undelivered parcels', path: '/admin/orders', params: { status: 'undelivered' } },
  { key: 'openReturns', label: 'Open returns', path: '/admin/returns', params: {} },
  { key: 'ticketsDueSoon', label: 'Tickets due soon', path: '/admin/support', params: {} },
  { key: 'soldOut', label: 'Sold-out products', path: '/admin/products', params: { stock: 'out', status: 'published' } },
] as const;
const todayInIndia = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const signed = (value: number) => (value > 0 ? '+' : '') + value.toLocaleString('en-IN', { maximumFractionDigits: 1 });

@Component({
  selector: 'app-admin-dashboard',
  imports: [
    DatePipe, JsonPipe, RouterLink, AppSelect, SelectOption, FormField, FieldControl,
    AdminTotpSetup, AdminChart, AdminCounter, AdminIcon,
  ],
  templateUrl: './admin-dashboard.html',
  styleUrls: ['./admin-dashboard.css', './admin-dashboard-panels.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminDashboard {
  protected readonly sessions = inject(AdminSessionStore);
  protected readonly label = auditActionLabel;
  protected readonly loading = signal(true);
  protected readonly entries = signal<AuditEntry[]>([]);
  protected readonly metrics = signal<AdminMetrics | null>(null);
  protected readonly error = signal('');
  protected readonly auditError = signal('');
  protected readonly rangeError = signal('');
  protected readonly setup = signal(false);
  protected readonly range = signal('30');
  protected readonly ranges = ranges;
  protected readonly endLimit = todayInIndia();
  protected readonly from = signal(this.endLimit);
  protected readonly to = signal(this.endLimit);
  protected readonly queues = queues;
  protected readonly canReadAudit = computed(() => this.sessions.can('audit.read'));
  protected readonly canFinance = computed(() => this.sessions.can('dashboard.finance'));
  protected readonly visibleCards = computed(() => cards.filter(({ financial }) => !financial || this.canFinance()));
  protected readonly charts = computed(() => {
    const data = this.metrics()?.analytics;
    return data ? dashboardCharts(data, this.canFinance()) : [];
  });
  private readonly applied = signal<{ range: string; from?: string; to?: string }>({ range: '30' });
  private request = 0;

  protected readonly indicators = computed(() => {
    const data = this.metrics()?.analytics;
    if (!data) return [];
    return this.visibleCards().flatMap((card) => {
      const metric = data.kpis[card.key];
      if (!metric) return [];
      const values = data.trend.flatMap((day) => {
        const value = day[card.key as keyof typeof day];
        return typeof value === 'number' ? [value] : [];
      });
      return [{ ...card, metric, spark: values.length ? sparkline(values) : null }];
    });
  });

  constructor() {
    void this.refresh();
  }

  protected display(value: number, format: MetricFormat) {
    return formatMetric(value, format);
  }

  protected delta({ current, previous }: DashboardComparison, format: MetricFormat) {
    if (current === previous) return 'No change';
    if (format === 'rate') return signed(current - previous) + ' pp';
    return previous ? signed(100 * (current - previous) / previous) + '%' : 'Up from zero';
  }

  protected chooseRange(value: string) {
    this.range.set(value);
    this.rangeError.set('');
    if (value === 'custom') return;
    this.applied.set({ range: value });
    void this.refresh();
  }

  protected applyCustom(event: Event) {
    event.preventDefault();
    const from = this.from();
    const to = this.to();
    const span = (Date.parse(to) - Date.parse(from)) / 86_400_000;
    if (!from || !to || to > this.endLimit || !(span >= 0 && span < 366)) {
      this.rangeError.set('Choose dates in order, ending today or earlier, for up to 366 days.');
      return;
    }
    this.rangeError.set('');
    this.applied.set({ range: 'custom', from, to });
    void this.refresh();
  }

  protected async refresh() {
    const request = ++this.request;
    this.loading.set(true);
    this.error.set('');
    this.auditError.set('');
    const selected = this.applied();
    const query = selected.range === '30' ? '' : '?' + new URLSearchParams(selected);
    try {
      const [metrics, audit] = await Promise.all([
        this.sessions.request<AdminMetrics>('GET', '/api/admin/overview/dashboard' + query),
        this.canReadAudit()
          ? this.sessions.request<{ items: AuditEntry[] }>('GET', '/api/admin/overview/audit')
              .catch(() => null)
          : Promise.resolve({ items: [] }),
      ]);
      if (request !== this.request) return;
      this.metrics.set(metrics);
      this.entries.set(audit?.items ?? []);
      if (!audit) this.auditError.set('Audit activity could not be loaded.');
    } catch (error) {
      if (request === this.request) this.error.set(apiMessage(error, 'The dashboard could not be loaded.'));
    } finally {
      if (request === this.request) this.loading.set(false);
    }
  }
}
