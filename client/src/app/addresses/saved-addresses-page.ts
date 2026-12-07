import { HttpClient, httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { FormActions } from '../ui/button/form-actions';
import { apiMessage } from '../api-message';
import { AuthStore } from '../auth/auth-store';
import { AddressDisplay } from './address-display';
import { AddressEditor } from './address-editor';
import type { AddressView, SavedAddress, ShippingAddress } from './address';

const url = '/api/account/addresses';

@Component({
  imports: [AddressDisplay, AddressEditor, FormActions, RouterLink],
  template: `
    <main class="container saved">
      <h1>Saved addresses</h1>
      <a routerLink="/orders">Order history</a> · <a routerLink="/checkout">Go to checkout</a>
      @if (message()) { <p role="status">{{ message() }}</p> }
      @if (error()) { <p class="error-text" role="alert">{{ error() }}</p> }
      @if (draft(); as item) {
        <section class="saved-card">
          <h2>{{ item.id ? 'Edit address' : 'Add an address' }}</h2>
          <app-address-editor [initial]="item.address" prefix="saved-address" [busy]="busy()"
            (saved)="save($event)" (cancelled)="close()" />
        </section>
      } @else {
        <p><button type="button" class="primary-button" [disabled]="busy()" (click)="add()">Add an address</button></p>
        @if (addresses.isLoading()) {
          <p role="status">Loading saved addresses…</p>
        } @else if (addresses.hasValue()) {
          @if (!addresses.value().length) { <p>No addresses saved yet.</p> }
          <div class="saved-list">
            @for (entry of addresses.value(); track entry.id) {
              <section class="saved-card">
                <app-address-display [address]="entry" />
                @if (removing() === entry.id) {
                  <p>Remove this saved address?</p>
                  <app-form-actions>
                    <button class="danger-button" actionDanger type="button" [disabled]="busy()" (click)="remove(entry.id)">Remove address</button>
                    <button class="primary-button" actionPrimary type="button" [disabled]="busy()" (click)="removing.set(null)">Keep address</button>
                  </app-form-actions>
                } @else {
                  <app-form-actions>
                    <button class="primary-button" actionPrimary type="button" [disabled]="busy()" (click)="edit(entry)">Edit</button>
                    <button class="danger-button" actionDanger type="button" [disabled]="busy()" (click)="removing.set(entry.id)">Remove</button>
                  </app-form-actions>
                }
              </section>
            }
          </div>
        } @else if (addresses.error()) {
          <p class="error-text" role="alert">Saved addresses couldn’t load.</p>
          <button type="button" class="secondary-button" (click)="addresses.reload()">Retry</button>
        }
      }
    </main>
  `,
  styles: `
    .saved { max-width: 54rem; padding-block: 2rem 4rem; }
    .saved-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr)); gap: 1rem; }
    .saved-card { border: 1px solid var(--line); border-radius: var(--radius); padding: 1rem; margin-block-start: 1rem; background: var(--panel); }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SavedAddressesPage {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthStore);
  protected readonly addresses = httpResource<SavedAddress[]>(() => url);
  protected readonly draft = signal<{ address: AddressView; id?: string } | null>(null);
  protected readonly removing = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly message = signal('');

  protected add() {
    const user = this.auth.user();
    this.edit({ fullName: user?.name, phone: user?.phone ?? undefined });
  }

  protected edit(address: AddressView & { id?: string }) {
    this.error.set('');
    this.message.set('');
    this.removing.set(null);
    this.draft.set({ address, id: address.id });
  }

  protected close() {
    this.draft.set(null);
    this.error.set('');
  }

  protected save(address: ShippingAddress) {
    const id = this.draft()?.id;
    const request = id ? this.http.put(url + '/' + encodeURIComponent(id), address) : this.http.post(url, address);
    return this.submit(firstValueFrom(request), 'Address saved.');
  }

  protected remove(id: string) {
    return this.submit(firstValueFrom(this.http.delete(url + '/' + encodeURIComponent(id))), 'Address removed.');
  }

  private async submit(request: Promise<unknown>, message: string) {
    this.busy.set(true);
    this.error.set('');
    this.message.set('');
    try {
      await request;
      this.close();
      this.removing.set(null);
      this.message.set(message);
      this.addresses.reload();
    } catch (error) {
      this.error.set(apiMessage(error, 'Could not update saved addresses. Try again.'));
    } finally {
      this.busy.set(false);
    }
  }
}
