import {
  afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, inject,
  output, signal, viewChild,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { debounceTime, switchMap, timer } from 'rxjs';
import { AdminIcon } from './admin-icon';
import { AdminSessionStore } from './admin-session-store';
import type { WorkspaceLink } from './admin-workspace.types';

@Component({
  selector: 'app-admin-command-palette',
  imports: [AdminIcon],
  template: `
    <dialog #dialog class="admin-command" aria-labelledby="admin-command-title" (close)="closed.emit()">
      <header>
        <h2 id="admin-command-title">Search workspace</h2>
        <button type="button" class="admin-icon-button" aria-label="Close search" (click)="dialog.close()">
          <app-admin-icon name="close" />
        </button>
      </header>
      <label class="visually-hidden" for="workspace-search">Find pages, orders or products</label>
      <input #search id="workspace-search" type="search" role="combobox"
        placeholder="Page, order number, product name or SKU" autocomplete="off" autofocus maxlength="100"
        aria-autocomplete="list" [attr.aria-expanded]="items().length > 0"
        aria-controls="admin-command-results" [attr.aria-activedescendant]="items().length ? 'admin-command-' + active() : null"
        (input)="change(search.value)" (keydown)="keys($event)" />
      <ul id="admin-command-results" role="listbox" aria-label="Workspace results">
        @for (item of items(); track item.path; let index = $index) {
          <li [id]="'admin-command-' + index" role="option" [attr.aria-selected]="active() === index"
            (pointermove)="active.set(index)" (click)="open(item.path)">
            <span>{{ item.label }}</span><small>{{ item.detail }}</small>
          </li>
        }
      </ul>
      @if (results.isLoading()) { <p role="status">Searching…</p> }
      @else if (results.error()) { <p role="status">Search is unavailable. You can still jump to a page.</p> }
      @else if (!items().length) { <p role="status">No results.</p> }
    </dialog>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminCommandPalette {
  readonly closed = output<void>();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly search = viewChild.required<ElementRef<HTMLInputElement>>('search');
  private readonly api = inject(AdminSessionStore);
  private readonly router = inject(Router);
  protected readonly query = signal('');
  protected readonly active = signal(0);
  protected readonly results = rxResource({
    params: () => this.api.can('dashboard.read') && this.query().length >= 2 ? this.query() : undefined,
    stream: ({ params }) => timer(180).pipe(
      switchMap(() => this.api.request<{ items: WorkspaceLink[] }>('GET',
        '/api/admin/overview/search?' + new URLSearchParams({ q: params }))),
    ),
  });
  protected readonly items = computed<WorkspaceLink[]>(() => [
    ...this.api.sections()
      .filter(({ label }) => label.toLowerCase().includes(this.query().toLowerCase()))
      .map(({ path, label }) => ({ path, label, detail: 'Page' })),
    ...(this.results.hasValue() ? this.results.value().items : []),
  ]);

  constructor() {
    afterNextRender(() => {
      this.dialog().nativeElement.showModal();
      this.search().nativeElement.focus();
    });
  }

  protected change(value: string) {
    this.query.set(value.trim());
    this.active.set(0);
  }

  protected keys(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.dialog().nativeElement.close();
      return;
    }
    const items = this.items();
    if (!items.length) return;
    const index = Math.min(this.active(), items.length - 1);
    const direction = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (direction) {
      event.preventDefault();
      this.active.set((index + direction + items.length) % items.length);
      this.dialog().nativeElement.querySelector('#admin-command-' + this.active())?.scrollIntoView?.({ block: 'nearest' });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.open(items[index].path);
    }
  }

  protected open(path: string) {
    this.dialog().nativeElement.close();
    void this.router.navigateByUrl(path);
  }
}
