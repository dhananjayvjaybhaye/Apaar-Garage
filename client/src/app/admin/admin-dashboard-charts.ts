import type { EChartsCoreOption } from 'echarts/core';
import type { DashboardAnalytics, DashboardPoint, DashboardTrend } from './admin-dashboard-types';

export interface DashboardChart {
  id: string;
  title: string;
  help: string;
  valueLabel: string;
  values: { name: string; value: number | string }[];
  options: EChartsCoreOption;
  hasData: boolean;
}

const ink = '#bdc2ce';
const accent = '#ffbd62';
const colours = [accent, '#f47c88', '#81b9ee', '#77d6bc', '#a6a2f0', '#d99657', '#99a8bd'];
const axis = {
  axisLine: { lineStyle: { color: '#525a6a' } },
  axisTick: { show: false },
  axisLabel: { color: ink, hideOverlap: true, fontSize: 10 },
};
const tooltip = {
  trigger: 'axis', renderMode: 'richText', backgroundColor: '#252b35',
  borderColor: '#656775', textStyle: { color: '#f5f6f7' },
};
const units = new Intl.NumberFormat('en-IN');
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const dateLabel = (date: string) => date.slice(8, 10) + '/' + date.slice(5, 7);
export const humanize = (value: string) => value.replace(/(^|[_ -])(\w)/g, (_all, sep, c: string) => (sep ? ' ' : '') + c.toUpperCase());
const labels = (points: DashboardPoint[]) => points.map(({ name, value }) => ({ name: humanize(name), value }));
const hasValues = (points: DashboardPoint[]) => points.some(({ value }) => value > 0);

function line(dates: string[], values: number[], colour: string, financial = false): EChartsCoreOption {
  return {
    color: [colour],
    grid: { left: 60, right: 15, top: 12, bottom: 32 },
    tooltip: { ...tooltip, valueFormatter: financial ? (value: number) => rupees.format(value) : undefined },
    xAxis: { ...axis, type: 'category', data: dates.map(dateLabel), boundaryGap: false },
    yAxis: { ...axis, type: 'value', splitLine: { lineStyle: { color: '#393d48' } } },
    series: [{
      type: 'line', data: values, showSymbol: values.length === 1, smooth: 0.25,
      lineStyle: { width: 2.5 }, areaStyle: { color: colour, opacity: .1 },
    }],
  };
}

export function sparkline(values: number[]): EChartsCoreOption {
  return {
    color: [accent], grid: { left: 2, top: 4, right: 2, bottom: 4 },
    xAxis: { type: 'category', show: false, data: values.map((_, index) => index), boundaryGap: false },
    yAxis: { type: 'value', show: false, scale: true },
    series: [{ type: 'line', data: values, smooth: .2, showSymbol: values.length === 1, silent: true,
      lineStyle: { width: 1.6 }, areaStyle: { opacity: .1 } }],
  };
}

function trend(
  key: 'sales' | 'returns', title: string, help: string, data: DashboardTrend[],
): DashboardChart {
  const money = key === 'sales';
  const values = data.map((day) => day[key] ?? 0);
  return {
    id: key, title, help, hasData: values.some(Boolean), valueLabel: money ? 'Collected' : 'Requests',
    values: data.map(({ date }, index) => ({ name: date, value: money ? rupees.format(values[index] / 100) : values[index] })),
    options: line(data.map(({ date }) => date), money ? values.map((value) => value / 100) : values,
      money ? accent : '#f47c88', money),
  };
}

function breakdown(
  id: string, title: string, help: string, values: DashboardPoint[], valueLabel: string,
  type: 'pie' | 'bar' | 'funnel',
): DashboardChart {
  const visible = type === 'pie' ? values.filter(({ value }) => value) : values;
  const bars = [...visible].reverse();
  const options = type === 'bar' ? {
    grid: { left: 105, right: 24, top: 10, bottom: 27 },
    tooltip: { ...tooltip, trigger: 'item' },
    xAxis: { ...axis, type: 'value', minInterval: 1, splitLine: { lineStyle: { color: '#393d48' } } },
    yAxis: { ...axis, type: 'category', data: bars.map(({ name }) => name),
      axisLabel: { ...axis.axisLabel, width: 92, overflow: 'truncate' } },
    series: [{ type: 'bar', data: bars.map(({ value }) => value), barMaxWidth: 22, itemStyle: { borderRadius: [0, 4, 4, 0] } }],
  } : {
    tooltip: { ...tooltip, trigger: 'item' },
    series: type === 'pie'
      ? [{ type, radius: ['43%', '72%'], data: visible, label: { color: ink, width: 72, overflow: 'truncate' } }]
      : [{ type, sort: 'none', left: '8%', top: 8, bottom: 8, width: '84%', gap: 4, minSize: '22%',
        data: visible, label: { color: '#17171c', position: 'inside', formatter: '{b}  {c}' } }],
  };
  return { id, title, help, values, valueLabel, options: { color: colours, ...options }, hasData: hasValues(values) };
}

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const hours = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0') + ':00');
function heatmap(data: DashboardAnalytics['heatmap']): DashboardChart {
  const counts = new Map(data.map(({ day, hour, value }) => [(day - 1) * 24 + hour, value]));
  const points = weekdays.flatMap((_, day) => hours.map((__, hour) => [hour, day, counts.get(day * 24 + hour) ?? 0]));
  return {
    id: 'heat', title: 'Order activity', help: 'Orders placed by weekday and hour in IST.', valueLabel: 'Orders',
    hasData: counts.size > 0,
    values: points.filter(([, , value]) => value).map(([hour, day, value]) => ({
      name: weekdays[day] + ' ' + hours[hour], value,
    })),
    options: {
      grid: { left: 40, right: 18, top: 8, bottom: 52 },
      tooltip: { ...tooltip, trigger: 'item',
        formatter: ({ value }: { value: number[] }) => weekdays[value[1]] + ' ' + hours[value[0]] + '\n' + units.format(value[2]) + ' orders' },
      xAxis: { ...axis, type: 'category', data: hours, axisLabel: { ...axis.axisLabel, interval: 3 } },
      yAxis: { ...axis, type: 'category', data: weekdays, inverse: true },
      visualMap: { min: 0, max: Math.max(1, ...data.map(({ value }) => value)), orient: 'horizontal',
        left: 'center', bottom: 0, textStyle: { color: ink }, inRange: { color: ['#303644', '#ad6335', '#ffca76'] } },
      series: [{ type: 'heatmap', data: points, itemStyle: { borderColor: '#252832', borderWidth: 1 } }],
    },
  };
}

export function dashboardCharts(data: DashboardAnalytics, financial: boolean): DashboardChart[] {
  return [
    ...(financial ? [trend('sales', 'Sales trend', 'Collected order totals by order date, before refunds.', data.trend)] : []),
    breakdown('status', 'Orders by status', 'Current status of orders placed in the selected period.', labels(data.statuses), 'Orders', 'pie'),
    breakdown('category', 'Category share', 'Units ordered by category, excluding cancelled orders.', labels(data.categories), 'Units', 'pie'),
    breakdown('products', 'Top products', 'Most ordered by units, excluding cancelled orders.', data.products, 'Units', 'bar'),
    breakdown('funnel', 'Order funnel', 'Stages reached by orders placed in the selected period.', labels(data.funnel), 'Orders', 'funnel'),
    trend('returns', 'Return trend', 'Return requests by the date they were opened.', data.trend),
    heatmap(data.heatmap),
  ];
}
