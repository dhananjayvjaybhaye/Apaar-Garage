import {
  afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, effect, ElementRef, inject, input, signal,
} from '@angular/core';
import { type EChartsCoreOption, type EChartsType, init, use } from 'echarts/core';
import { BarChart, FunnelChart, HeatmapChart, LineChart, PieChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, VisualMapComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';

use([SVGRenderer, GridComponent, TooltipComponent, VisualMapComponent, BarChart, FunnelChart, HeatmapChart, LineChart, PieChart]);

@Component({
  selector: 'app-admin-chart',
  template: '',
  host: { 'aria-hidden': 'true', '[class.sparkline]': 'small()' },
  styles: ':host { display: block; width: 100%; height: 17rem; } :host(.sparkline) { height: 2.1rem; }',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminChart {
  readonly options = input.required<EChartsCoreOption>();
  readonly small = input(false);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly destroy = inject(DestroyRef);
  private readonly chart = signal<EChartsType | null>(null);
  private readonly reduced = signal(true);

  constructor() {
    afterNextRender(() => {
      const media = this.element.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)');
      const onMotion = () => this.reduced.set(media?.matches ?? true);
      onMotion();
      media?.addEventListener('change', onMotion);
      const resize = () => {
        if (!this.element.clientWidth || !this.element.clientHeight) return;
        const current = this.chart();
        if (current) current.resize({ animation: { duration: 0 } });
        else this.chart.set(init(this.element, undefined, { renderer: 'svg' }));
      };
      const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
      observer?.observe(this.element);
      resize();
      this.destroy.onDestroy(() => {
        observer?.disconnect();
        media?.removeEventListener('change', onMotion);
        this.chart()?.dispose();
      });
    });
    effect(() => {
      const chart = this.chart();
      if (!chart) return;
      chart.setOption({ ...this.options(), animation: !this.reduced() && !this.small() }, { notMerge: true });
    });
  }
}
