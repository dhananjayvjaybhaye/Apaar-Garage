import { HttpErrorResponse } from '@angular/common/http';
import { computed, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { interval } from 'rxjs';

export class OtpCooldown {
  private readonly now = signal(Date.now());
  private readonly expires = signal(0);
  readonly seconds = computed(() => Math.max(0, Math.ceil((this.expires() - this.now()) / 1000)));

  constructor() {
    interval(500).pipe(takeUntilDestroyed()).subscribe(() => this.now.set(Date.now()));
  }

  wait(seconds: number) {
    const now = Date.now();
    this.now.set(now);
    this.expires.set(now + seconds * 1000);
  }

  useError(error: unknown) {
    if (error instanceof HttpErrorResponse && (error.status === 429 || error.error?.code === 'OTP_LOCKED')) {
      const seconds: unknown = error.error?.details?.retryAfter;
      if (typeof seconds === 'number' && seconds >= 0) this.wait(seconds);
    }
  }
}
