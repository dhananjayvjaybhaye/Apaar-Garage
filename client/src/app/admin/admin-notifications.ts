import { DatePipe, DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, filter, from, of, switchMap, timer } from 'rxjs';
import { AdminIcon } from './admin-icon';
import { AdminSessionStore } from './admin-session-store';
import type { WorkspaceNotification } from './admin-workspace.types';

@Component({
  selector: 'app-admin-notifications',
  imports: [AdminIcon, DatePipe, RouterLink],
  template: `
    <div class="admin-notifications" (keydown.escape)="panel.open = false; toggle.focus()">
      <details #panel (toggle)="readWhenOpen(panel.open)">
        <summary #toggle class="admin-icon-button"
          [attr.aria-label]="unread() ? 'Notifications, ' + unread() + ' unread' : 'Notifications'">
          <app-admin-icon name="bell" />
          @if (unread()) { <span class="notification-count" aria-hidden="true">{{ unread() }}</span> }
        </summary>
        <section aria-label="Workspace notifications">
          <h2>Notifications</h2>
          @if (failed()) { <p class="muted" role="status">Notifications are temporarily unavailable.</p> }
          @else if (!loaded()) { <p class="muted" role="status">Checking for updates…</p> }
          @else if (!items().length) { <p class="muted">You’re all caught up.</p> }
          @for (item of items(); track item.id) {
            <a [routerLink]="item.path" (click)="panel.open = false" [class.notification-urgent]="item.urgent">
              <span><strong>{{ item.label }}</strong><small>{{ item.detail }}</small></span>
              <time [attr.datetime]="item.at">{{ item.at | date: 'MMM d, HH:mm' : '+0530' }} IST</time>
            </a>
          }
        </section>
      </details>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminNotifications {
  private readonly api = inject(AdminSessionStore);
  private readonly document = inject(DOCUMENT);
  private readonly open = signal(false);
  private readonly seen = signal(new Set<string>());
  protected readonly items = signal<WorkspaceNotification[]>([]);
  protected readonly failed = signal(false);
  protected readonly loaded = signal(false);
  protected readonly unread = computed(() => this.items().filter(({ id }) => !this.seen().has(id)).length);

  constructor() {
    timer(0, 30_000).pipe(
      filter(() => this.document.visibilityState !== 'hidden' && this.api.can('dashboard.read')),
      switchMap(() => from(this.api.request<{ items: WorkspaceNotification[] }>('GET', '/api/admin/overview/notifications'))
        .pipe(catchError(() => of(null)))),
      takeUntilDestroyed(),
    ).subscribe((result) => {
      this.loaded.set(true);
      this.failed.set(!result);
      if (result) this.items.set(result.items);
      if (this.open()) this.markRead();
    });
  }

  protected readWhenOpen(open: boolean) {
    this.open.set(open);
    if (open) this.markRead();
  }

  private markRead() {
    this.seen.set(new Set(this.items().map(({ id }) => id)));
  }
}
