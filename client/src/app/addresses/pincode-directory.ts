import { httpResource } from '@angular/common/http';
import { Injectable } from '@angular/core';

export type PostalRegion = [state: string, district: string, city: string];
export interface PincodeData {
  regions: PostalRegion[];
  pins: Record<string, [region: number, localities: string[]][]>;
}
export const directoryUrl = '/api/locations/pincodes.json';
const aliases: Record<string, string> = {
  orissa: 'odisha', uttaranchal: 'uttarakhand', pondicherry: 'puducherry',
  'nct of delhi': 'delhi', 'delhi nct': 'delhi', 'new delhi': 'delhi',
  'andaman and nicobar': 'andaman and nicobar islands', 'andaman and nico in': 'andaman and nicobar islands',
  'dadra and nagar haveli': 'dadra and nagar haveli and daman and diu',
  'dadra and nagar hav': 'dadra and nagar haveli and daman and diu',
  'daman and diu': 'dadra and nagar haveli and daman and diu',
  chattisgarh: 'chhattisgarh', megalaya: 'meghalaya',
};

export function stateKey(value: string) {
  const key = value.trim().toLowerCase().replace(/&/g, ' and ').replace(/[^a-z]+/g, ' ').trim();
  return Object.hasOwn(aliases, key) ? aliases[key] : key;
}

export function lookupPincode(directory: PincodeData, pin: string) {
  return (directory.pins[pin] ?? []).map(([region, localities]) => ({
    region: directory.regions[region], localities,
  }));
}

@Injectable({ providedIn: 'root' })
export class PincodeDirectory {
  readonly resource = httpResource<PincodeData>(() => directoryUrl);
}
