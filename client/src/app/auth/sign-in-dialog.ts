import { HttpErrorResponse } from '@angular/common/http';
import {
  afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, ElementRef, inject, Injector, signal, viewChild,
} from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { apiMessage } from '../api-message';
import { FormActions } from '../ui/button/form-actions';
import { FormField, FieldControl } from '../ui/form-field/form-field';
import { AuthStore } from './auth-store';
import { BuyerProfileForm } from './buyer-profile';
import { BuyerSignIn } from './buyer-sign-in';
import { GoogleButton } from './google-button';
import { OtpCooldown } from './otp-cooldown';
import { OtpInput } from './otp-input';

@Component({
  selector: 'app-sign-in-dialog',
  imports: [BuyerProfileForm, FieldControl, FormActions, FormField, GoogleButton, OtpInput, ReactiveFormsModule, RouterLink],
  templateUrl: './sign-in-dialog.html',
  styleUrl: './sign-in-dialog.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SignInDialog {
  protected readonly auth = inject(AuthStore);
  protected readonly signIn = inject(BuyerSignIn);
  protected readonly cooldown = new OtpCooldown();
  protected readonly email = new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] });
  protected readonly stage = signal<'email' | 'code' | 'profile'>(this.auth.user()?.profileRequired ? 'profile' : 'email');
  protected readonly busy = signal<'send' | 'verify' | null>(null);
  protected readonly destination = signal('');
  protected readonly code = signal('');
  protected readonly message = signal('');
  protected readonly error = signal('');
  protected readonly linkGoogle = signal(false);
  protected readonly rememberDevice = signal(false);
  protected readonly quotaReached = signal(false);
  private readonly injector = inject(Injector);
  private readonly destroyed = inject(DestroyRef);
  private readonly modal = viewChild.required<ElementRef<HTMLDialogElement>>('modal');
  private readonly emailInput = viewChild<ElementRef<HTMLInputElement>>('emailInput');
  private readonly digits = viewChild(OtpInput);
  private readonly profile = viewChild(BuyerProfileForm);

  constructor() {
    void this.auth.ensureOptions().then(() => {
      if (this.stage() === 'email') this.focus(() => this.emailInput()?.nativeElement.focus());
    });
    afterNextRender(() => {
      this.modal().nativeElement.showModal();
      if (this.stage() === 'profile') this.profile()?.focus();
      else this.emailInput()?.nativeElement.focus();
    });
  }

  protected async send(event?: Event) {
    event?.preventDefault();
    if (this.busy() || !this.auth.emailOtpAvailable()) return;
    this.email.markAsTouched();
    const resend = this.stage() === 'code';
    if ((resend || this.quotaReached()) && this.cooldown.seconds()) return;
    if (!resend && this.email.invalid) {
      this.emailInput()?.nativeElement.focus();
      return;
    }
    const email = resend ? this.destination() : this.email.value.trim().toLowerCase();
    this.error.set('');
    this.busy.set('send');
    try {
      const receipt = await this.auth.requestOtp(email);
      if (this.destroyed.destroyed) return;
      this.cooldown.wait(receipt.retryAfter);
      this.destination.set(email);
      this.stage.set('code');
      this.quotaReached.set(false);
      this.message.set(receipt.message);
      this.digits()?.clear();
      this.focus(() => this.digits()?.focusFirst());
    } catch (error) {
      this.cooldown.useError(error);
      this.quotaReached.set(error instanceof HttpErrorResponse && error.error?.code === 'EMAIL_QUOTA_REACHED');
      this.error.set(apiMessage(error, 'The code could not be sent. Try again.'));
    } finally {
      this.busy.set(null);
    }
  }

  protected async verify(event: Event) {
    event.preventDefault();
    if (this.busy()) return;
    if (this.code().length !== 6) {
      this.error.set('Enter all six digits.');
      this.digits()?.focusFirst();
      return;
    }
    this.busy.set('verify');
    this.error.set('');
    try {
      await this.auth.verifyOtp(this.destination(), this.code(), this.rememberDevice());
      this.signedIn();
    } catch (error) {
      this.cooldown.useError(error);
      this.error.set(apiMessage(error, 'The code could not be verified. Try again.'));
      this.digits()?.clear();
      this.focus(() => this.digits()?.focusFirst());
    } finally {
      this.busy.set(null);
    }
  }

  protected changeEmail() {
    this.stage.set('email');
    this.code.set('');
    if (!this.quotaReached()) this.error.set('');
    this.message.set('');
    this.linkGoogle.set(false);
    this.focus(() => {
      const input = this.emailInput()?.nativeElement;
      input?.focus();
      input?.select();
    });
  }

  protected proveGoogleEmail(email: string) {
    this.email.setValue(email);
    this.linkGoogle.set(true);
    this.focus(() => this.emailInput()?.nativeElement.focus());
  }

  protected signedIn() {
    if (this.destroyed.destroyed) return;
    if (!this.auth.user()?.profileRequired) this.modal().nativeElement.close();
    else {
      this.stage.set('profile');
      this.focus(() => this.profile()?.focus());
    }
  }

  private focus(action: () => void) {
    if (!this.destroyed.destroyed) afterNextRender(action, { injector: this.injector });
  }
}
