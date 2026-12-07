import { ChangeDetectionStrategy, Component, input } from '@angular/core';

const paths: Record<string, string> = {
  dashboard: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  products: 'M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10 M8 5l9 4',
  orders: 'M5 4h14v17l-3-2-4 2-4-2-3 2z M8 8h8 M8 12h8 M8 16h4',
  returns: 'M9 8H4l4-4 M4 8h10a5 5 0 0 1 0 10h-3',
  support: 'M4 5h16v11H9l-5 4z M8 9h8 M8 12h5',
  customers: 'M15 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0z M5 20v-2a7 7 0 0 1 14 0v2',
  coupons: 'M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4z M15 7v2m0 3v1m0 3v1',
  blocked: 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0z M6 6l12 12',
  newsletter: 'M3 5h18v14H3z M3 6l9 7 9-7',
  settings: 'M4 6h16 M4 12h16 M4 18h16 M8 4v4 M16 10v4 M10 16v4',
  users: 'M12 3l8 4v5c0 4-3 7-8 9-5-2-8-5-8-9V7z M9 12l2 2 4-4',
  store: 'M4 9h16v11H4z M3 9l2-5h14l2 5 M9 20v-6h6v6',
  panel: 'M3 4h18v16H3z M9 4v16 M15 9l-3 3 3 3',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  search: 'M15 10a5 5 0 1 1-10 0 5 5 0 0 1 10 0z M14 14l5 5',
  bell: 'M6 17h12l-2-3V9a4 4 0 0 0-8 0v5z M10 20h4',
  density: 'M5 6h14 M5 12h14 M5 18h14 M3 6h0m0 6h0m0 6h0',
  exit: 'M12 5H4v14h8 M9 12h11 M16 8l4 4-4 4',
  close: 'M6 6l12 12 M18 6L6 18',
  refresh: 'M19 10a7 7 0 1 0 0 5 M19 5v5h-5',
};

@Component({
  selector: 'app-admin-icon',
  template: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path [attr.d]="path(name())" />
  </svg>`,
  styles: ':host { display: inline-grid; place-items: center; flex: none; line-height: 0; }',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminIcon {
  readonly name = input.required<string>();
  protected readonly path = (name: string) => paths[name] ?? paths['dashboard'];
}
