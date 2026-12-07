import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
  ElementRef,
} from '@angular/core';
import { FormField, FieldControl } from '../../ui/form-field/form-field';
import { FormActions } from '../../ui/button/form-actions';
import { apiMessage } from '../../api-message';
import { Toasts } from '../../ui/toasts';
import { AdminSessionStore } from '../admin-session-store';
import { productApi, type ProductStatus } from './admin-products.config';

export interface ProductDeletionTarget {
  slug: string;
  name: string;
  sku?: string;
  status?: ProductStatus;
  deletionReason?: string | null;
}

@Component({
  selector: 'app-product-delete-dialog',
  imports: [FormActions, FormField, FieldControl],
  template: `
    <dialog
      #dialog
      class="admin-box product-delete-dialog"
      aria-labelledby="product-delete-title"
      (cancel)="cancel($event)"
      (close)="dismissed.emit()"
    >
      <form (submit)="submit($event)">
        <h2 id="product-delete-title">
          {{
            permanent()
              ? 'Delete permanently'
              : targets().length === 1
                ? 'Delete product'
                : 'Delete products'
          }}
        </h2>
        @if (blocked()) {
          <ul>
            @for (item of targets(); track item.slug) {
              @if (reason(item); as reason) {
                <li>
                  <strong>{{ item.name }}</strong> · {{ reason }}
                </li>
              }
            }
          </ul>
          @if (archivable().length) {
            <p>Archive hides these products from the shop and keeps their history.</p>
          }
        } @else {
          <p>
            {{
              permanent()
                ? 'This permanently removes the product and its unused uploads. It cannot be restored.'
                : 'Trash keeps products for 30 days. Deleting removes them from carts and wishlists.'
            }}
          </p>
          @for (item of targets(); track item.slug; let index = $index) {
            <app-form-field
              #field
              [controlId]="'delete-sku-' + index"
              [label]="'Type SKU ' + item.sku + ' for ' + item.name"
              [required]="true"
            >
              <input
                #sku
                [appFieldControl]="field"
                type="text"
                autocomplete="off"
                spellcheck="false"
                [disabled]="busy()"
                (input)="type(item.slug, sku.value)"
              />
            </app-form-field>
          }
        }
        @if (error()) {
          <p class="error-text" role="alert">{{ error() }}</p>
        }
        <app-form-actions>
          <button
            type="button"
            class="secondary-button"
            autofocus
            [disabled]="busy()"
            (click)="dialog.close()"
          >
            Close
          </button>
          @if (blocked()) {
            @if (archivable().length) {
              <button actionPrimary type="submit" class="primary-button" [disabled]="busy()">
                Archive
              </button>
            }
          } @else {
            <button
              actionPrimary
              type="submit"
              class="danger-button"
              [disabled]="!ready() || busy()"
            >
              {{ permanent() ? 'Delete permanently' : 'Move to Trash' }}
            </button>
          }
        </app-form-actions>
      </form>
    </dialog>
  `,
  styleUrl: './admin-products.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductDeleteDialog {
  readonly targets = input.required<ProductDeletionTarget[]>();
  readonly permanent = input(false);
  readonly dismissed = output<void>();
  readonly changed = output<'deleted' | 'archived'>();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly api = inject(AdminSessionStore);
  private readonly toasts = inject(Toasts);
  private readonly confirmations = signal<Record<string, string>>({});
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly blocked = computed(() => this.targets().some((item) => this.reason(item)));
  protected readonly archivable = computed(() =>
    this.targets().filter((item) =>
      Boolean(item.deletionReason && item.status && item.status !== 'archived'),
    ),
  );
  protected readonly ready = computed(() =>
    this.targets().every(({ slug, sku }) => Boolean(sku && sku === this.confirmations()[slug])),
  );

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  protected reason(item: ProductDeletionTarget) {
    return item.deletionReason || (!item.sku ? 'Assign a SKU before deleting this product.' : '');
  }

  protected type(slug: string, sku: string) {
    this.confirmations.update((value) => ({ ...value, [slug]: sku }));
  }

  protected cancel(event: Event) {
    if (this.busy()) event.preventDefault();
  }

  protected async submit(event: Event) {
    event.preventDefault();
    if (this.busy() || (this.blocked() ? !this.archivable().length : !this.ready())) return;
    this.busy.set(true);
    this.error.set('');
    try {
      if (this.blocked()) {
        await this.api.request('PATCH', productApi + '/bulk-status', {
          slugs: this.archivable().map(({ slug }) => slug),
          status: 'archived',
        });
        this.toasts.show('Products archived.');
        this.changed.emit('archived');
      } else {
        const items = this.targets().map(({ slug }) => ({ slug, sku: this.confirmations()[slug] }));
        const [{ slug, sku }] = items;
        if (items.length > 1)
          await this.api.request('POST', productApi + '/bulk-delete', { items });
        else
          await this.api.request(
            'DELETE',
            productApi + (this.permanent() ? '/trash/' : '/') + slug,
            { sku },
          );
        this.toasts.show(this.permanent() ? 'Product permanently deleted.' : 'Moved to Trash.');
        this.changed.emit('deleted');
      }
      this.dialog().nativeElement.close();
    } catch (error) {
      this.error.set(apiMessage(error, 'Could not update the products.'));
    } finally {
      this.busy.set(false);
    }
  }
}
