import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  ViewEncapsulation,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, fromEvent, interval, merge, throttleTime } from 'rxjs';
import { AdminIcon } from './admin-icon';
import { AdminCommandPalette } from './admin-command-palette';
import { AdminNotifications } from './admin-notifications';
import { apiMessage } from '../api-message';
import { BrandLogo } from '../ui/brand-logo';
import { AdminProductDrafts } from './products/admin-product-drafts';
import { AdminSessionStore } from './admin-session-store';
import {
  activityThrottleMs,
  adminLoginPath,
  adminProductEditorReturn,
  sessionClockMs,
  warningMs,
} from './admin.config';

@Component({
  selector: 'app-admin-shell',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, BrandLogo, AdminIcon, AdminCommandPalette, AdminNotifications],
  host: { '(document:keydown)': 'shortcuts($event)' },
  templateUrl: './admin-shell.html',
  styleUrls: ['./admin-shell.css', './admin-list.css', './admin-control-room.css', './admin-toolbar.css', './admin-workspace-overlays.css', './admin-room-responsive.css'],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminShell {
  private readonly router = inject(Router);
  private readonly productDrafts = inject(AdminProductDrafts);
  protected readonly sessions = inject(AdminSessionStore);
  protected readonly navigation = this.sessions.sections;
  protected readonly menuOpen = signal(false);
  protected readonly paletteOpen = signal(false);
  private readonly browser = inject(DOCUMENT).defaultView;
  protected readonly collapsed = signal(this.preference('admin-sidebar') === 'icons');
  protected readonly compact = signal(this.preference('admin-density') === 'compact');
  protected readonly role = computed(() => {
    const session = this.sessions.session();
    if (!session) return '';
    if (session.access === 'owner') return 'Owner';
    return session.hasStaff ? 'Staff' : 'Administrator';
  });
  private readonly now = signal(Date.now());
  private readonly remaining = computed(() => this.sessions.remainingMs(this.now()));
  protected readonly absoluteSoon = computed(
    () => this.sessions.absoluteRemainingMs(this.now()) <= warningMs,
  );
  protected readonly warning = computed(() => this.remaining() <= warningMs);
  protected readonly sessionError = signal('');
  protected readonly renewing = signal(false);
  private readonly explicitLogout = signal(false);

  constructor() {
    const document = inject(DOCUMENT);
    interval(sessionClockMs)
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.now.set(Date.now()));
    merge(
      fromEvent(document, 'pointerdown'),
      fromEvent(document, 'keydown'),
      fromEvent(document, 'wheel', { passive: true }),
    )
      .pipe(
        filter(() => document.visibilityState === 'visible' && Boolean(this.sessions.session())),
        throttleTime(activityThrottleMs),
        takeUntilDestroyed(),
      )
      .subscribe(() => void this.staySignedIn());
    effect(() => {
      if (!this.sessions.session() || (!this.renewing() && this.remaining() <= 0)) {
        this.sessions.expire();
        void this.router.navigate([adminLoginPath], {
          queryParams: this.explicitLogout()
            ? {}
            : {
                expired: 1,
                returnTo: adminProductEditorReturn(this.router.url),
              },
          replaceUrl: true,
        });
      }
    });
  }

  protected shortcuts(event: KeyboardEvent) {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k' ||
        !this.sessions.hasPermissions()) return;
    event.preventDefault();
    this.paletteOpen.set(true);
  }

  protected toggleSidebar() {
    this.collapsed.update((value) => !value);
    this.savePreference('admin-sidebar', this.collapsed() ? 'icons' : 'full');
  }

  protected toggleDensity() {
    this.compact.update((value) => !value);
    this.savePreference('admin-density', this.compact() ? 'compact' : 'comfortable');
  }

  private preference(key: string) {
    try { return this.browser?.localStorage.getItem(key); }
    catch { return null; }
  }

  private savePreference(key: string, value: string) {
    try { this.browser?.localStorage.setItem(key, value); }
    catch { /* Keep the preference for this session. */ }
  }

  protected async staySignedIn() {
    if (this.renewing()) return;
    this.renewing.set(true);
    this.sessionError.set('');
    try {
      await this.sessions.activity();
      this.now.set(Date.now());
    } catch (error) {
      this.sessionError.set(apiMessage(error, 'Could not extend your session. Try again.'));
    } finally {
      this.renewing.set(false);
    }
  }

  protected async signOut() {
    this.explicitLogout.set(true);
    try {
      await this.sessions.logout();
      this.productDrafts.clear();
    } catch (error) {
      this.explicitLogout.set(false);
      this.sessionError.set(apiMessage(error, 'Could not sign out. Try again.'));
    }
  }
}
