import {
  ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, signal, untracked,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';

const formats = {
  count: new Intl.NumberFormat('en-IN'),
  money: new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }),
  rate: new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 }),
};
export type MetricFormat = keyof typeof formats;

export function formatMetric(value: number, format: MetricFormat) {
  return formats[format].format(format === 'money' ? value / 100 : value) + (format === 'rate' ? '%' : '');
}

@Component({
  selector: 'app-admin-counter',
  template: `
    <span aria-hidden="true">{{ format(display(), kind()) }}</span>
    <span class="visually-hidden">{{ format(value(), kind()) }}</span>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminCounter {
  readonly value = input.required<number>();
  readonly kind = input<MetricFormat>('count');
  protected readonly display = signal(0);
  protected readonly format = formatMetric;
  private readonly browser = inject(DOCUMENT).defaultView;
  private readonly destroy = inject(DestroyRef);

  constructor() {
    const motion = this.browser?.matchMedia?.('(prefers-reduced-motion: reduce)');
    const stopMotion = () => {
      if (motion?.matches) this.display.set(this.value());
    };
    motion?.addEventListener('change', stopMotion);
    this.destroy.onDestroy(() => motion?.removeEventListener('change', stopMotion));
    effect((cleanup) => {
      const target = this.value();
      const from = untracked(this.display);
      const browser = this.browser;
      if (!browser?.requestAnimationFrame || !motion || motion.matches || target === from) {
        this.display.set(target);
        return;
      }
      let started: number | undefined;
      let frame: number;
      const advance = (at: number) => {
        if (motion.matches) return;
        started ??= at;
        const progress = Math.min(1, (at - started) / 440);
        this.display.set(from + (target - from) * (1 - (1 - progress) ** 3));
        if (progress < 1) frame = browser.requestAnimationFrame(advance);
      };
      frame = browser.requestAnimationFrame(advance);
      cleanup(() => browser.cancelAnimationFrame(frame));
    });
  }
}
