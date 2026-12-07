import { FormControl, FormGroup, Validators } from '@angular/forms';
import { indianPhoneValidator } from '../ui/indian-phone';

export const pincodePattern = /^[1-9]\d{5}$/;
export const addressFields = [
  { key: 'pincode', label: 'Pincode', max: 6, autocomplete: 'postal-code' },
  { key: 'fullName', label: 'Full name', max: 100, autocomplete: 'name' },
  { key: 'phone', label: 'Indian mobile number', max: 32, autocomplete: 'tel-national' },
  { key: 'houseNumber', label: 'House or flat number', max: 80, autocomplete: 'address-line1' },
  { key: 'street', label: 'Building or street', max: 160, autocomplete: 'address-line2' },
  { key: 'landmark', label: 'Landmark (optional)', max: 160, autocomplete: 'off' },
] as const;
export const locationFields = [
  { key: 'state', label: 'State or union territory', max: 80, autocomplete: 'address-level1' },
  { key: 'district', label: 'District', max: 80, autocomplete: 'address-level2' },
  { key: 'city', label: 'City', max: 80, autocomplete: 'address-level3' },
  { key: 'locality', label: 'Area or locality', max: 120, autocomplete: 'address-level4' },
] as const;
export type LocationField = typeof locationFields[number]['key'];
export type AddressField = typeof addressFields[number]['key'] | LocationField;
export type ShippingAddress = Record<AddressField, string>;
export type AddressView = Partial<ShippingAddress> & { legacyLine?: string };
export type SavedAddress = AddressView & { id: string };
export type AddressForm = FormGroup<{ [K in AddressField]: FormControl<string> }>;

const required = [Validators.required, Validators.pattern(/\S/)];
export function addressForm(initial: AddressView = {}): AddressForm {
  const controls = Object.fromEntries([...addressFields, ...locationFields].map(({ key, max }) => {
    const validation = key === 'landmark' ? [] : [...required];
    if (key === 'phone') validation.push(indianPhoneValidator);
    if (key === 'pincode') validation.push(Validators.pattern(pincodePattern));
    return [key, new FormControl(initial[key] ?? '', { nonNullable: true, validators: [...validation, Validators.maxLength(max)] })];
  }));
  return new FormGroup(controls as AddressForm['controls']);
}

export function addressValues(address: AddressView): ShippingAddress {
  return Object.fromEntries([...addressFields, ...locationFields].map(({ key }) => [key, address[key] ?? ''])) as ShippingAddress;
}

export function addressLines(address: AddressView): string[] {
  const place = [address.city, address.district !== address.city && address.district, address.state, address.pincode]
    .filter(Boolean).join(', ');
  const street = [address.houseNumber, address.street].filter(Boolean).join(', ');
  const lines = address.legacyLine && !street && !address.locality
    ? [address.fullName, [address.legacyLine, place].filter(Boolean).join(', ')]
    : [address.fullName, street, address.locality, address.landmark && 'Landmark: ' + address.landmark, address.legacyLine, place];
  return lines.filter((line): line is string => Boolean(line));
}
