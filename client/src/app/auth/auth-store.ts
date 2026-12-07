import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Injectable, isDevMode, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export interface Account {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  picture?: string | null;
  profileRequired?: boolean;
  googleLinked?: boolean;
}

interface SignInOptions { googleEnabled: boolean; emailOtpEnabled?: boolean }

export interface OtpReceipt { message: string; retryAfter: number }

export interface BuyerProfile { name: string; phone: string; acceptTerms: boolean }

type Session =
  { status: 'checking' | 'signed-out' | 'unavailable' } | { status: 'signed-in'; user: Account };

@Injectable({ providedIn: 'root' })
export class AuthStore {
  private readonly http = inject(HttpClient);
  private readonly session = signal<Session>({ status: 'checking' });
  private restoration?: Promise<void>;
  private version = 0;
  private options?: Promise<void>;
  private readonly methods = signal<SignInOptions | null>(null);
  private readonly loadingMethods = signal(true);
  readonly optionsPending = this.loadingMethods.asReadonly();
  readonly googleAvailable = computed(() => this.methods()?.googleEnabled === true);
  readonly emailOtpAvailable = computed(() => this.methods()?.emailOtpEnabled === true);

  readonly status = computed(() => this.session().status);
  readonly user = computed(() => {
    const session = this.session();
    return session.status === 'signed-in' ? session.user : null;
  });

  ensureSession() {
    const status = this.status();
    if (status === 'signed-in' || status === 'signed-out') return Promise.resolve();
    return (this.restoration ??= this.restore());
  }

  ensureOptions() {
    if (this.options) return this.options;
    this.loadingMethods.set(true);
    this.options = firstValueFrom(this.http.get<SignInOptions>('/api/auth/options'))
      .then(({ googleEnabled, emailOtpEnabled }) => {
        this.methods.set({ googleEnabled, emailOtpEnabled: emailOtpEnabled !== false });
        if (!googleEnabled && isDevMode()) {
          console.info('Google sign-in is hidden. Set GOOGLE_LOGIN_ENABLED=true and GOOGLE_CLIENT_ID on the API to enable it.');
        }
      }).catch(() => { this.options = undefined; })
      .finally(() => this.loadingMethods.set(false));
    return this.options;
  }

  requestOtp(email: string) {
    return firstValueFrom(this.http.post<OtpReceipt>('/api/auth/otp/request', { email }));
  }

  async verifyOtp(email: string, code: string, rememberDevice = false) {
    const user = await firstValueFrom(this.http.post<Account>('/api/auth/otp/verify', { email, code, ...(rememberDevice && { rememberDevice }) }));
    this.setSession({ status: 'signed-in', user });
    return user;
  }

  async saveProfile(profile: BuyerProfile) {
    const user = await firstValueFrom(this.http.put<Account>('/api/auth/profile', profile));
    this.setSession({ status: 'signed-in', user });
  }

  async loginWithGoogle(idToken: string, rememberDevice = false) {
    const user = await firstValueFrom(this.http.post<Account>('/api/auth/google', { idToken, ...(rememberDevice && { rememberDevice }) }));
    this.setSession({ status: 'signed-in', user });
  }

  async savePhone(phone: string) {
    const user = await firstValueFrom(this.http.put<Account>('/api/auth/phone', { phone }));
    this.setSession({ status: 'signed-in', user });
  }

  async logout() {
    await firstValueFrom(this.http.post('/api/auth/logout', {}));
    this.setSession({ status: 'signed-out' });
  }

  expireSession(user: Account | null) {
    if (user && this.user() === user) {
      this.setSession({ status: 'signed-out' });
    }
  }

  private async restore() {
    const version = this.version;
    this.session.set({ status: 'checking' });
    try {
      const user = await firstValueFrom(this.http.get<Account | null>('/api/auth/me?optional=true'));
      if (this.version === version) this.setSession(user ? { status: 'signed-in', user } : { status: 'signed-out' });
    } catch (error) {
      if (this.version === version) {
        const unauthorized = error instanceof HttpErrorResponse && error.status === 401;
        this.setSession({ status: unauthorized ? 'signed-out' : 'unavailable' });
      }
    } finally {
      this.restoration = undefined;
    }
  }

  private setSession(session: Session) {
    this.version++;
    this.session.set(session);
  }
}
