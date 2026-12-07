import { booleanAttribute, Directive, input } from '@angular/core';

@Directive({ selector: 'app-option', host: { hidden: 'true' } })
export class SelectOption {
  readonly value = input<unknown>();
  readonly ngValue = input<unknown>();
  readonly label = input('');
  readonly selected = input(false, { transform: booleanAttribute });
  readonly disabled = input(false, { transform: booleanAttribute });
}
