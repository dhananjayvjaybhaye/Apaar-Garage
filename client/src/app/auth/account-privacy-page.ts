import { HttpClient } from '@angular/common/http';
import { afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, inject, Injector, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { apiMessage } from '../api-message';
import { FormActions } from '../ui/button/form-actions';
import { AuthStore, type OtpReceipt } from './auth-store';
import { GoogleButton } from './google-button';
import { GoogleIdentity } from './google-identity';
import { OtpCooldown } from './otp-cooldown';
import { OtpInput } from './otp-input';

@Component({
  selector: 'app-account-privacy',
  imports: [FormActions, GoogleButton, OtpInput, RouterLink],
  template: `
    <main class="container account-privacy">
      <h1>Account privacy</h1>
      <section aria-labelledby="download-title">
        <h2 id="download-title">Download your account data</h2>
        <p>Get a copy of your profile, signed-in orders, and saved account information.</p>
        <a class="secondary-button" href="/api/account/export">Download account data</a>
      </section>
      <section aria-labelledby="close-title">
        <h2 id="close-title">Close your account</h2>
        <p>Finish open orders and returns first. Closing removes your sign-in and personal details.
          Anonymized order records are kept for the store’s retention period.</p>
        <label class="confirm">
          <input type="checkbox" [checked]="confirmed()" [disabled]="busy()" (change)="toggle($event)" />
          I want to close my account.
        </label>
        @if (confirmed()) {
          @if (sent()) {
            <form (submit)="close($event)">
              <p role="status">{{ announcement() }}</p>
              <app-otp-input [disabled]="busy()" (codeChange)="code.set($event)" />
              <app-form-actions>
                <button class="secondary-button" type="button" [disabled]="busy() || cooldown.seconds() > 0" (click)="send()">
                  {{ cooldown.seconds() ? 'Resend in ' + cooldown.seconds() + 's' : 'Resend code' }}
                </button>
                <button actionDanger class="danger-button" type="submit" [disabled]="busy() || code().length !== 6">Close account</button>
              </app-form-actions>
            </form>
          } @else {
            @if (auth.emailOtpAvailable()) {
              <p>Confirm closure with a code sent to {{ auth.user()?.email }}.</p>
              <button class="secondary-button" type="button" [disabled]="busy()" (click)="send()">Send confirmation code</button>
            }
            @if (auth.user()?.googleLinked && auth.googleAvailable() && !busy()) {
              <p>Confirm with your linked Google account.</p>
              <app-google-button purpose="account-deletion" (verified)="confirmGoogle($event)" />
            } @else if (!auth.optionsPending() && !auth.emailOtpAvailable() && !busy()) {
              <p role="status">Account closure verification is temporarily unavailable. Contact customer care for help.</p>
            }
          }
        }
        @if (busy()) { <p role="status">Please wait…</p> }
        @if (error()) { <p class="error-text" role="alert">{{ error() }}</p> }
      </section>
      <a routerLink="/policies/privacy">Privacy policy</a>
    </main>
  `,
  styles: `
    .account-privacy { max-width: 44rem; padding-block: 2rem 5rem; }
    section { margin-block: 2rem; }
    .confirm { display: flex; min-height: 2.75rem; align-items: center; gap: .5rem; }
    app-form-actions { margin-top: 1rem; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountPrivacyPage {
  protected readonly auth = inject(AuthStore);
  protected readonly cooldown = new OtpCooldown();
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly google = inject(GoogleIdentity);
  private readonly injector = inject(Injector);
  private readonly destroyed = inject(DestroyRef);
  private readonly digits = viewChild(OtpInput);
  protected readonly code = signal('');
  protected readonly confirmed = signal(false);
  protected readonly busy = signal(false);
  protected readonly sent = signal(false);
  protected readonly announcement = signal('');
  protected readonly error = signal('');

  constructor() { void this.auth.ensureOptions(); }

  protected toggle(event: Event) {
    this.confirmed.set((event.target as HTMLInputElement).checked);
    this.code.set('');
    this.error.set('');
  }

  protected async send() {
    if (this.busy() || !this.confirmed() || !this.auth.emailOtpAvailable()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const receipt = await firstValueFrom(this.http.post<OtpReceipt>('/api/account/delete/otp/request', {}));
      this.announcement.set(receipt.message);
      this.sent.set(true);
      this.cooldown.wait(receipt.retryAfter);
      this.digits()?.clear();
      this.focusDigits();
    } catch (error) {
      this.cooldown.useError(error);
      this.error.set(apiMessage(error, 'Could not send the confirmation code.'));
    } finally {
      this.busy.set(false);
    }
  }

  protected async close(event: Event) {
    event.preventDefault();
    if (this.code().length === 6) await this.finish({ code: this.code() });
  }

  protected async confirmGoogle(idToken: string) {
    await this.finish({ idToken });
  }

  private async finish(proof: { code: string } | { idToken: string }) {
    if (this.busy() || !this.confirmed()) return;
    this.busy.set(true);
    this.error.set('');
    const user = this.auth.user();
    try {
      await firstValueFrom(this.http.post('/api/account/delete', { ...proof, confirm: true }));
      this.auth.expireSession(user);
      this.google.disableAutoSelect();
      await this.router.navigateByUrl('/');
    } catch (error) {
      this.cooldown.useError(error);
      this.error.set(apiMessage(error, 'Your account could not be closed. Try again.'));
      this.digits()?.clear();
      this.focusDigits();
    } finally {
      if ('idToken' in proof) this.google.reset(false);
      this.busy.set(false);
    }
  }

  private focusDigits() {
    if (!this.destroyed.destroyed) afterNextRender(() => this.digits()?.focusFirst(), { injector: this.injector });
  }
}
