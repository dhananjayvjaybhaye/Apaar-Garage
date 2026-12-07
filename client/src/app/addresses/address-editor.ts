import { FormActions } from '../ui/button/form-actions';
import { ChangeDetectionStrategy, Component, inject, input, OnInit, output } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { ReactiveFormsModule } from '@angular/forms';
import { addressForm, addressValues, type AddressView, type ShippingAddress } from './address';
import { DeliveryAddressFields } from './address-fields';

@Component({
  selector: 'app-address-editor',
  imports: [FormActions, DeliveryAddressFields, ReactiveFormsModule],
  template: `
    @if (initial().legacyLine; as legacy) {
      <p>Previous address: {{ legacy }}. Complete the missing fields to save it in the new format.</p>
    }
    <form #editor [formGroup]="form" novalidate (ngSubmit)="submit(editor)">
      <fieldset [disabled]="busy()">
        <app-address-fields [form]="form" [prefix]="prefix()" />
      </fieldset>
      <app-form-actions class="address-actions">
        <button class="primary-button" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save address' }}</button>
        <button class="secondary-button" type="button" [disabled]="busy()" (click)="cancelled.emit()">Cancel</button>
      </app-form-actions>
    </form>
  `,
  styles: 'fieldset { border: 0; padding: 0; margin: 0; min-width: 0; } .address-actions { display: flex; flex-wrap: wrap; gap: .65rem; margin-block: 1rem; }',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AddressEditor implements OnInit {
  readonly initial = input<AddressView>({});
  readonly prefix = input.required<string>();
  readonly busy = input(false);
  readonly saved = output<ShippingAddress>();
  readonly cancelled = output<void>();
  protected readonly form = addressForm();
  private readonly document = inject(DOCUMENT);

  ngOnInit() {
    this.form.reset(addressValues(this.initial()));
  }

  protected submit(editor: HTMLFormElement) {
    if (this.busy()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      this.document.defaultView?.requestAnimationFrame(() => {
        const field = this.form.hasError('addressLocation')
          ? '#' + this.prefix() + '-pincode' : 'input.ng-invalid, select[aria-invalid="true"]';
        editor.querySelector<HTMLElement>(field)?.focus();
      });
      return;
    }
    this.saved.emit(this.form.getRawValue());
  }
}
