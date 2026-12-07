import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { addressLines, type AddressView } from './address';

@Component({
  selector: 'app-address-display',
  template: `
    <address>
      @for (line of lines(); track $index) {
        <span>{{ line }}</span>
      }
      @if (address().phone; as phone) {
        <a [href]="'tel:' + phone">{{ phone }}</a>
      }
    </address>
  `,
  styles: 'address { font-style: normal; overflow-wrap: anywhere; } address span, address a { display: block; }',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AddressDisplay {
  readonly address = input.required<AddressView>();
  protected readonly lines = computed(() => addressLines(this.address()));
}
