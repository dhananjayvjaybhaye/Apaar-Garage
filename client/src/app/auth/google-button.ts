import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, effect, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { apiMessage } from '../api-message';
import { AuthStore } from './auth-store';
import { GoogleIdentity } from './google-identity';
import type { GooglePurpose } from './google.config';

@Component({
  selector: 'app-google-button',
  template: `
    <div class="google-slot" #button></div>
    @if (pending()) { <p role="status">Verifying Google sign-in…</p> }
    @if (error(); as message) {
      <p class="error-text" role="alert">{{ message }}</p>
      @if (loadFailed()) { <button class="secondary-button" type="button" (click)="retry()">Retry Google sign-in</button> }
    }
  `,
  styles: ':host { display: block; } .google-slot { min-height: 2rem; } p { margin: .5rem 0; } p[role=alert] { max-width: 16rem; }',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GoogleButton {
  readonly purpose = input<GooglePurpose>('sign-in');
  readonly compact = input(false);
  readonly rememberDevice = input(false);
  readonly verified = output<string>();
  readonly emailProof = output<string>();
  readonly signedIn = output<void>();

  private readonly auth = inject(AuthStore);
  private readonly google = inject(GoogleIdentity);
  private readonly button = viewChild<ElementRef<HTMLElement>>('button');
  protected readonly loadFailed = signal(false);
  protected readonly pending = signal(false);
  protected readonly error = signal('');

  constructor() {
    effect((cleanup) => {
      this.google.revision();
      const anchor = this.button()?.nativeElement;
      if (!anchor) return;
      const mounted = this.google.mount(anchor, this.purpose(), this.compact(), (token) => void this.receive(token));
      let active = true;
      cleanup(() => { active = false; mounted.clear(); });
      this.loadFailed.set(false);
      void mounted.ready.catch((error) => {
        if (!active) return;
        this.error.set(apiMessage(error, 'Google sign-in could not load. Try again.'));
        this.loadFailed.set(true);
      });
    });
  }

  protected retry() {
    this.error.set('');
    this.google.reset();
  }

  private async receive(token: string) {
    if (this.purpose() === 'account-deletion') {
      this.verified.emit(token);
      return;
    }
    if (this.pending()) return;
    this.error.set('');
    this.pending.set(true);
    try {
      await this.auth.loginWithGoogle(token, this.rememberDevice());
      this.google.reset(false);
      this.signedIn.emit();
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.error?.code === 'GOOGLE_EMAIL_PROOF_REQUIRED' &&
          typeof error.error.details?.email === 'string') {
        this.emailProof.emit(error.error.details.email);
      } else {
        this.error.set(apiMessage(error, 'Google sign-in failed. Try again.'));
      }
      this.google.reset();
    } finally {
      this.pending.set(false);
    }
  }
}
