import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { from } from 'rxjs';
import { apiMessage } from '../../api-message';
import { Toasts } from '../../ui/toasts';
import { AdminSessionStore } from '../admin-session-store';
import { productApi } from './admin-products.config';
import { ProductDeleteDialog, type ProductDeletionTarget } from './product-delete-dialog';

interface TrashProduct extends ProductDeletionTarget {
  trashedAt: string;
  expiresAt: string;
}
interface TrashPage {
  items: TrashProduct[];
  page: number;
  pages: number;
}

@Component({
  selector: 'app-admin-product-trash',
  imports: [DatePipe, ProductDeleteDialog, RouterLink],
  styleUrl: './admin-products.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <header class="admin-header">
        <div>
          <a routerLink="/admin/products">Products</a>
          <h1>Product Trash</h1>
        </div>
      </header>
      <p>
        Restore a product within 30 days of deletion. Expired products and their unused uploads are
        removed automatically.
      </p>
      @if (targets().length) {
        <app-product-delete-dialog
          [targets]="targets()"
          [permanent]="true"
          (dismissed)="targets.set([])"
          (changed)="refresh()"
        />
      }
      @if (error()) {
        <p class="error-text" role="alert">{{ error() }}</p>
      }
      @if (listing.isLoading()) {
        <p role="status">Loading Trash…</p>
      } @else if (listing.error()) {
        <p class="error-text" role="alert">Could not load Trash.</p>
        <button type="button" class="secondary-button" (click)="listing.reload()">Retry</button>
      } @else if (listing.hasValue()) {
        @let result = listing.value();
        @if (!result.items.length) {
          <p>Trash is empty.</p>
        }
        <ul class="trash-list">
          @for (item of result.items; track item.slug) {
            <li class="admin-box">
              <h2>{{ item.name }}</h2>
              <p>{{ item.sku }} · Restore before {{ item.expiresAt | date: 'medium' }}</p>
              <div class="admin-tools">
                <button
                  type="button"
                  class="primary-button"
                  [disabled]="busy()"
                  (click)="restore(item.slug)"
                >
                  Restore
                </button>
                <button
                  type="button"
                  class="danger-button"
                  [disabled]="busy()"
                  (click)="targets.set([item])"
                >
                  Delete permanently
                </button>
              </div>
            </li>
          }
        </ul>
        @if (result.pages > 1) {
          <nav class="admin-tools" aria-label="Trash pages">
            <button
              type="button"
              class="secondary-button"
              [disabled]="busy() || result.page <= 1"
              (click)="page.set(result.page - 1)"
            >
              Previous
            </button>
            <span>Page {{ result.page }} of {{ result.pages }}</span>
            <button
              type="button"
              class="secondary-button"
              [disabled]="busy() || result.page >= result.pages"
              (click)="page.set(result.page + 1)"
            >
              Next
            </button>
          </nav>
        }
      }
    </main>
  `,
})
export class AdminProductTrash {
  private readonly api = inject(AdminSessionStore);
  private readonly toasts = inject(Toasts);
  protected readonly page = signal(1);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly targets = signal<ProductDeletionTarget[]>([]);
  protected readonly listing = rxResource({
    params: () => this.page(),
    stream: ({ params }) =>
      from(this.api.request<TrashPage>('GET', productApi + '/trash?page=' + params)),
  });

  protected refresh() {
    if (this.page() > 1 && this.listing.value()?.items.length === 1)
      this.page.update((page) => page - 1);
    else this.listing.reload();
  }

  protected async restore(slug: string) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.request('POST', productApi + '/trash/' + slug + '/restore', {});
      this.toasts.show('Product restored.');
      this.refresh();
    } catch (error) {
      this.error.set(apiMessage(error, 'Could not restore the product.'));
    } finally {
      this.busy.set(false);
    }
  }
}
