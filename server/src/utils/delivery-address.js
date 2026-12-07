import { z } from 'zod';
import { pincode } from '../services/delivery.js';
import { lookupPincode } from '../services/pincode-directory.js';
import { HttpError } from './http-error.js';
import { indianPhone } from './indian-phone.js';
import { stateKey } from './indian-states.js';

const required = (label, max) =>
  z
    .string()
    .trim()
    .min(1, 'Enter ' + label + '.')
    .max(max);

export const deliveryAddress = z
  .strictObject({
    fullName: required('the full name', 100),
    phone: indianPhone,
    houseNumber: required('the house or flat number', 80),
    street: required('the building or street', 160),
    locality: required('the area or locality', 120),
    pincode,
    city: required('the city', 80),
    district: required('the district', 80),
    state: required('the state or union territory', 80),
    landmark: z.string().trim().max(160).optional(),
  })
  .transform(({ landmark, ...address }) => ({ ...address, ...(landmark && { landmark }) }));

export async function validateAddressLocation(address) {
  const locations = await lookupPincode(address.pincode);
  const match = locations.find(({ state }) => stateKey(state) === stateKey(address.state));
  if (!locations.length)
    throw new HttpError(
      400,
      'This pincode is missing from the India Post directory. Check it or contact customer care.',
    );
  if (!match)
    throw new HttpError(400, 'The pincode does not match the selected state or union territory.');
  return { ...address, state: match.state };
}

export function addressView(address, { withPhone = false } = {}) {
  if (!address) return undefined;
  const { fullName, houseNumber, street, locality, landmark, pincode, city, district, state } =
    address;
  const legacyLine =
    address.legacyLine ??
    [address.addressLine1, address.addressLine2]
      .filter(Boolean)
      .join(', ')
      .replace(/\s+/g, ' ')
      .trim();
  return {
    fullName,
    houseNumber,
    street,
    locality,
    landmark,
    pincode,
    city,
    district,
    state,
    ...(withPhone && { phone: address.phone }),
    ...(legacyLine && { legacyLine }),
  };
}

export function addressLines(address) {
  if (!address) return [];
  const {
    fullName,
    houseNumber,
    street,
    locality,
    landmark,
    city,
    district,
    state,
    pincode,
    legacyLine,
  } = addressView(address);
  const place = [city, district !== city && district, state, pincode].filter(Boolean).join(', ');
  if (legacyLine && !houseNumber && !street && !locality)
    return [fullName, [legacyLine, place].filter(Boolean).join(', ')].filter(Boolean);
  return [
    fullName,
    [houseNumber, street].filter(Boolean).join(', '),
    locality,
    landmark && 'Landmark: ' + landmark,
    legacyLine,
    place,
  ].filter(Boolean);
}
