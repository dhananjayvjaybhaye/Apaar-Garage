import { afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, effect, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthStore } from './auth-store';
import { BuyerSignIn } from './buyer-sign-in';

@Component({
  selector: 'app-auth-page',
  imports: [RouterLink],
  templateUrl: './auth-page.html',
  styleUrl: './auth-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthPage {
  protected readonly auth = inject(AuthStore);
  protected readonly signIn = inject(BuyerSignIn);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly query = toSignal(inject(ActivatedRoute).queryParamMap);

  constructor() {
    afterNextRender(() => {
      void this.auth.ensureSession().then(() => {
        const user = this.auth.user();
        if (!this.destroy.destroyed && (!user || user.profileRequired)) this.signIn.open();
      });
    });
    effect(() => {
      const user = this.auth.user();
      if (!user || user.profileRequired) return;
      const url = this.query()?.get('returnUrl') ?? '/orders';
      const local = /^\/(?![/\\])[\x21-\x7e]*$/.test(url) && !url.includes('\\') &&
        !/^\/(?:login|signup|admin)(?:[/?#;]|$)/.test(url);
      void this.router.navigateByUrl(local ? url : '/orders', { replaceUrl: true });
    });
  }
}
