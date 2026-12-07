import { FormActions } from '../ui/button/form-actions';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { apiMessage } from '../api-message';
import { FieldControl, FormField } from '../ui/form-field/form-field';
import { indianPhoneValidator } from '../ui/indian-phone';
import { AuthStore } from './auth-store';

@Component({
  selector: 'app-buyer-phone',
  imports: [FormActions, FieldControl, FormField, ReactiveFormsModule],
  template: `
    <form (submit)="save($event, phoneInput)" novalidate>
      <app-form-field #field controlId="account-phone" label="Mobile number" [required]="true"
        hint="We use this number to coordinate Cash on Delivery."
        [error]="phone.touched && phone.invalid ? 'Enter a valid 10-digit Indian mobile number.' : undefined">
        <input #phoneInput [appFieldControl]="field" type="tel" autocomplete="tel" maxlength="32" [formControl]="phone" />
      </app-form-field>
      @if (error(); as message) { <p class="error-text" role="alert">{{ message }}</p> }
      <app-form-actions><button actionPrimary class="primary-button" type="submit" [disabled]="saving()">{{ saving() ? 'Saving…' : 'Save mobile number' }}</button></app-form-actions>
    </form>
  `,
  styles: 'form { display: grid; gap: 1rem; justify-items: start; }',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BuyerPhone {
  private readonly auth = inject(AuthStore);
  protected readonly phone = new FormControl('', { nonNullable: true, validators: [Validators.required, indianPhoneValidator] });
  protected readonly saving = signal(false);
  protected readonly error = signal('');

  protected async save(event: Event, input: HTMLInputElement) {
    event.preventDefault();
    if (this.saving()) return;
    this.phone.markAsTouched();
    if (this.phone.invalid) {
      input.focus();
      return;
    }
    this.saving.set(true);
    this.error.set('');
    try {
      await this.auth.savePhone(this.phone.value);
    } catch (error) {
      this.error.set(apiMessage(error, 'Your mobile number could not be saved. Try again.'));
    } finally {
      this.saving.set(false);
    }
  }
}
