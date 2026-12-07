import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class BuyerSignIn {
  private readonly state = signal(false);
  private trigger?: HTMLElement;
  readonly isOpen = this.state.asReadonly();

  open(event?: Event) {
    if (this.state()) return;
    const target = event?.currentTarget;
    this.trigger = target && target instanceof HTMLElement ? target : undefined;
    this.state.set(true);
  }

  close() {
    const trigger = this.trigger;
    this.trigger = undefined;
    this.state.set(false);
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  }
}
