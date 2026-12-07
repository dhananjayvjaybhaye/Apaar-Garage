import { AppSelect } from '../ui/select/select';
import { SelectOption } from '../ui/select/select-option';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { ReactiveFormsModule, type ValidatorFn } from '@angular/forms';
import { FieldControl, FormField } from '../ui/form-field/form-field';
import { addressFields, locationFields, pincodePattern, type AddressField, type AddressForm, type LocationField } from './address';
import { lookupPincode, PincodeDirectory, stateKey } from './pincode-directory';

const chooseOther = '__other__';
const choices = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b));

@Component({
  selector: 'app-address-fields',
  imports: [AppSelect, SelectOption, FieldControl, FormField, ReactiveFormsModule],
  templateUrl: './address-fields.html',
  styles: `
    .location-status { margin-block: .5rem; }
    .form-grid { margin-block: .85rem; }
    .manual-field { display: block; margin-top: .5rem; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DeliveryAddressFields {
  readonly form = input.required<AddressForm>();
  readonly prefix = input.required<string>();
  readonly version = input(0);
  protected readonly fields = addressFields.slice(1);
  protected readonly locations = locationFields;
  protected readonly other = chooseOther;
  protected readonly postal = inject(PincodeDirectory).resource;
  private readonly data = computed(() => this.postal.hasValue() ? this.postal.value() : undefined);
  private readonly revision = signal(0);
  private readonly requestPin = signal('');
  private readonly manual = signal<ReadonlySet<LocationField>>(new Set());
  private readonly values = computed(() => {
    this.revision();
    return this.form().getRawValue();
  });
  protected readonly options = computed<Record<LocationField, string[]>>(() => {
    const data = this.data();
    if (!data) return { state: [], district: [], city: [], locality: [] };
    const { state, district, pincode } = this.values();
    const regions = data.regions.filter(([name]) => stateKey(name) === stateKey(state));
    const places = pincodePattern.test(pincode) ? lookupPincode(data, pincode) : [];
    return {
      state: choices(data.regions.map(([name]) => name)),
      district: choices(regions.map(([, name]) => name)),
      city: choices(regions.filter(([, name]) => !district || name === district).map(([, , name]) => name)),
      locality: choices(places.filter(({ region }) => !state || stateKey(region[0]) === stateKey(state))
        .flatMap(({ localities }) => localities)),
    };
  });

  constructor() {
    effect(() => {
      this.version();
      this.manual.set(new Set());
      this.requestPin.set('');
    });
    effect((cleanup) => {
      const form = this.form();
      const subscription = form.events.subscribe(() => this.revision.update((revision) => revision + 1));
      const validator: ValidatorFn = (control) => {
        const data = this.data();
        const { pincode, state } = (control as AddressForm).getRawValue();
        if (!data || !pincodePattern.test(pincode) || !state.trim()) return null;
        const entries = lookupPincode(data, pincode);
        if (!entries.length) return { addressLocation: 'This pincode is missing from the India Post directory.' };
        return entries.some(({ region }) => stateKey(region[0]) === stateKey(state)) ? null
          : { addressLocation: 'The pincode does not match the selected state or union territory.' };
      };
      form.addValidators(validator);
      cleanup(() => { subscription.unsubscribe(); form.removeValidators(validator); });
    });
    effect(() => {
      this.data();
      const form = this.form();
      untracked(() => form.updateValueAndValidity());
    });
    effect(() => {
      const data = this.data();
      const pin = this.requestPin();
      if (!data || !pincodePattern.test(pin)) return;
      this.requestPin.set('');
      untracked(() => {
        const form = this.form();
        if (form.controls.pincode.value !== pin) return;
        const choices = lookupPincode(data, pin);
        const chosen = choices.find(({ region }) => stateKey(region[0]) === stateKey(form.controls.state.value))
          ?? choices[0];
        if (!chosen) return;
        const [state, district, city] = chosen.region;
        const locality = form.controls.locality.value;
        form.patchValue({ state, district, city,
          locality: this.manual().has('locality') || choices.some((entry) => entry.localities.includes(locality)) ? locality : '',
        });
        this.manual.set(new Set(this.manual().has('locality') ? ['locality'] : []));
      });
    });
  }

  protected findPin(event: Event) {
    this.requestPin.set((event.target as HTMLInputElement).value);
  }

  protected choice(key: LocationField) {
    const value = this.values()[key];
    return this.manual().has(key) || (value && !this.options()[key].includes(value)) ? chooseOther : value;
  }

  protected setChoice(key: LocationField, value: string) {
    const form = this.form();
    this.manual.update((current) => {
      const next = new Set(current);
      if (value === chooseOther) next.add(key);
      else next.delete(key);
      if (key === 'state') { next.delete('district'); next.delete('city'); }
      if (key === 'district') next.delete('city');
      return next;
    });
    form.controls[key].markAsDirty();
    form.controls[key].setValue(value === chooseOther ? '' : value);
    if (key === 'state') form.patchValue({ district: '', city: '' });
    if (key === 'district') form.patchValue({ city: '' });
    if (value === chooseOther) {
      const id = this.prefix() + '-' + key + '-other';
      requestAnimationFrame(() => document.getElementById(id)?.focus());
    }
  }

  protected error(key: AddressField) {
    this.revision();
    const form = this.form();
    const control = form.controls[key];
    if (!control.touched) return undefined;
    if (key === 'pincode' && form.hasError('addressLocation')) return form.getError('addressLocation') as string;
    if (control.valid) return undefined;
    if (key === 'phone') return 'Enter a valid 10-digit Indian mobile number.';
    if (key === 'pincode') return 'Enter a valid 6-digit pincode.';
    return control.hasError('maxlength') ? 'This field is too long.' : 'This field is required.';
  }
}
