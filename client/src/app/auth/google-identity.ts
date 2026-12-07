import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { googleChallenges, googleIdentityScript, type GooglePurpose } from './google.config';

interface GoogleCredential {
  credential: string;
  state?: string;
}

interface GoogleIdentityApi {
  initialize(options: { client_id: string; nonce: string; callback: (credential: GoogleCredential) => void }): void;
  renderButton(element: HTMLElement, options: {
    type: 'standard' | 'icon'; theme: 'outline'; size: 'medium' | 'large'; text: 'signin_with' | 'continue_with';
    state: string;
  }): void;
  disableAutoSelect(): void;
}

type GoogleWindow = Window & { google?: { accounts: { id: GoogleIdentityApi } } };

@Injectable({ providedIn: 'root' })
export class GoogleIdentity {
  private readonly http = inject(HttpClient);
  private readonly document = inject(DOCUMENT);
  private readonly buttons = new Map<string, (credential: string) => void>();
  private script?: Promise<GoogleIdentityApi>;
  private context?: { purpose: GooglePurpose; ready: Promise<GoogleIdentityApi> };
  private state = 0;
  readonly revision = signal(0);

  mount(element: HTMLElement, purpose: GooglePurpose, compact: boolean, callback: (token: string) => void) {
    const state = 'button-' + ++this.state;
    this.buttons.set(state, callback);
    const ready = this.start(purpose).then((api) => {
      if (!this.buttons.has(state)) return;
      element.replaceChildren();
      api.renderButton(element, {
        type: compact && this.document.defaultView?.matchMedia?.('(width < 27rem)').matches ? 'icon' : 'standard',
        theme: 'outline', size: compact ? 'medium' : 'large', text: purpose === 'sign-in' ? 'continue_with' : 'signin_with', state,
      });
    });
    return { ready, clear: () => {
      this.buttons.delete(state);
      element.replaceChildren();
      if (!this.buttons.size) this.reset(false);
    } };
  }

  reset(render = true) {
    this.context = undefined;
    if (render) this.revision.update((revision) => revision + 1);
  }

  disableAutoSelect() {
    this.api()?.disableAutoSelect();
  }

  private api() {
    return (this.document.defaultView as GoogleWindow | null)?.google?.accounts.id;
  }

  private load() {
    const existing = this.api();
    if (existing) return Promise.resolve(existing);
    return this.script ??= new Promise<GoogleIdentityApi>((resolve, reject) => {
      const script = this.document.createElement('script');
      script.src = googleIdentityScript;
      script.async = true;
      const failed = () => {
        script.remove();
        this.script = undefined;
        reject(new Error('Google sign-in could not load.'));
      };
      script.onerror = failed;
      script.onload = () => {
        const api = this.api();
        if (api) resolve(api);
        else failed();
      };
      this.document.head.append(script);
    });
  }

  private start(purpose: GooglePurpose) {
    if (this.context?.purpose === purpose) return this.context.ready;
    const ready = firstValueFrom(this.http.post<{ clientId: string; nonce: string }>(googleChallenges[purpose], {}))
      .then(async ({ clientId, nonce }) => {
        const api = await this.load();
        if (this.context?.ready === ready) {
          api.initialize({
            client_id: clientId,
            nonce,
            callback: ({ credential, state }) => {
              if (state && this.context?.ready === ready) this.buttons.get(state)?.(credential);
            },
          });
        }
        return api;
      });
    this.context = { purpose, ready };
    return ready;
  }
}
