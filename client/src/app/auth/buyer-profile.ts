import { ChangeDetectionStrategy, Component, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { apiMessage } from '../api-message';
import { FormActions } from '../ui/button/form-actions';
import { FieldControl, FormField } from '../ui/form-field/form-field';
import { indianPhoneValidator } from '../ui/indian-phone';
import { AuthStore } from './auth-store';

@Component({
  selector: 'app-buyer-profile',
  imports: [ReactiveFormsModule, RouterLink, FormActions, FieldControl, FormField],
  template: `
    <form (submit)="submit($event)" novalidate>
      <app-form-field #nameField controlId="buyer-profile-name" label="Full name" [required]="true"
        [error]="name.touched && name.invalid ? 'Enter your name.' : undefined">
        <input #nameInput [appFieldControl]="nameField" type="text" autocomplete="name" maxlength="80" [formControl]="name" />
      </app-form-field>
      <app-form-field #phoneField controlId="buyer-profile-phone" label="Mobile number" [required]="true"
        hint="We use your number for delivery and Cash on Delivery."
        [error]="phone.touched && phone.invalid ? 'Enter a valid 10-digit Indian mobile number.' : undefined">
        <input #phoneInput [appFieldControl]="phoneField" type="tel" autocomplete="tel" maxlength="32" [formControl]="phone" />
      </app-form-field>
      <label class="profile-terms">
        <input #termsInput type="checkbox" [formControl]="acceptTerms"
          [attr.aria-invalid]="acceptTerms.touched && acceptTerms.invalid || null"
          [attr.aria-describedby]="acceptTerms.touched && acceptTerms.invalid ? 'buyer-terms-error' : null" />
        I accept the store terms.
      </label>
      <p class="profile-links"><a routerLink="/policies/terms" target="_blank" rel="noopener">Store terms</a>
        · <a routerLink="/policies/privacy" target="_blank" rel="noopener">Privacy policy</a></p>
      @if (acceptTerms.touched && acceptTerms.invalid) {
        <p class="error-text" id="buyer-terms-error" role="alert">Accept the store terms to continue.</p>
      }
      @if (error(); as message) { <p class="error-text" role="alert">{{ message }}</p> }
      <app-form-actions>
        <button actionPrimary class="primary-button" type="submit" [disabled]="busy()">
          {{ busy() ? 'Saving profile…' : 'Finish profile' }}
        </button>
      </app-form-actions>
    </form>
  `,
  styles: `
    form { display: grid; gap: .85rem; }
    p { margin: 0; }
    .profile-terms { display: flex; gap: .5rem; align-items: center; min-height: 2rem; }
    .profile-links { font-size: .9rem; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BuyerProfileForm {
  private readonly auth = inject(AuthStore);
  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');
  private readonly phoneInput = viewChild<ElementRef<HTMLInputElement>>('phoneInput');
  private readonly termsInput = viewChild<ElementRef<HTMLInputElement>>('termsInput');
  readonly suggestedName = input('');
  readonly suggestedPhone = input('');
  readonly completed = output<void>();
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly name = new FormControl('', {
    nonNullable: true, validators: [(control) => control.value.trim() ? null : { required: true }],
  });
  protected readonly phone = new FormControl('', {
    nonNullable: true, validators: [Validators.required, indianPhoneValidator],
  });
  protected readonly acceptTerms = new FormControl(false, { nonNullable: true, validators: [Validators.requiredTrue] });

  focus() {
    this.name.setValue(this.suggestedName());
    this.phone.setValue(this.suggestedPhone());
    this.nameInput()?.nativeElement.focus();
  }

  protected async submit(event: Event) {
    event.preventDefault();
    if (this.busy()) return;
    [this.name, this.phone, this.acceptTerms].forEach((field) => field.markAsTouched());
    const invalid = this.name.invalid ? this.nameInput() :
      this.phone.invalid ? this.phoneInput() : this.acceptTerms.invalid ? this.termsInput() : null;
    if (invalid) {
      invalid.nativeElement.focus();
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      await this.auth.saveProfile({ name: this.name.value.trim(), phone: this.phone.value, acceptTerms: this.acceptTerms.value });
      this.completed.emit();
    } catch (error) {
      this.error.set(apiMessage(error, 'Your profile could not be saved. Try again.'));
    } finally {
      this.busy.set(false);
    }
  }
}
