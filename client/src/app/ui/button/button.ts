import { booleanAttribute, Directive, input } from '@angular/core';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'success' | 'warning' | 'danger';

@Directive({
  selector: 'button[appButton], a[appButton]',
  host: {
    class: 'ui-button',
    '[attr.data-button]': 'variant()',
    '[attr.data-size]': 'size()',
    '[attr.aria-busy]': 'loading() || null',
    '[attr.disabled]': 'loading() || disabled() ? "" : null',
    '[attr.aria-disabled]': 'loading() || disabled() || null',
    '(click)': 'preventUnavailable($event)',
  },
})
export class AppButton {
  readonly variant = input<ButtonVariant>('secondary', { alias: 'appButton' });
  readonly size = input<'small' | 'medium' | 'large'>('medium', { alias: 'buttonSize' });
  readonly loading = input(false, { alias: 'buttonLoading', transform: booleanAttribute });
  readonly disabled = input(false, { alias: 'buttonDisabled', transform: booleanAttribute });

  protected preventUnavailable(event: Event) {
    if (!this.disabled() && !this.loading()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}
