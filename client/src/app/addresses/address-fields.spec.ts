import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { expect, test } from 'vitest';
import { addressForm } from './address';
import { DeliveryAddressFields } from './address-fields';
import { directoryUrl, type PincodeData } from './pincode-directory';

const directory: PincodeData = {
  regions: [
    ['Maharashtra', 'Pune', 'Pune'],
    ['Maharashtra', 'Nashik', 'Malegaon'],
    ['Karnataka', 'Bengaluru', 'Bengaluru'],
  ],
  pins: { '411001': [[0, ['Pune Cantonment', 'Ghorpuri Bazar']]], '560001': [[2, ['Bengaluru GPO']]] },
};

async function mount() {
  TestBed.configureTestingModule({
    imports: [DeliveryAddressFields],
    providers: [provideHttpClient(), provideHttpClientTesting()],
  });
  const fixture = TestBed.createComponent(DeliveryAddressFields);
  const form = addressForm();
  fixture.componentRef.setInput('form', form);
  fixture.componentRef.setInput('prefix', 'address');
  fixture.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  http.expectOne(directoryUrl).flush(directory);
  const ready = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  await ready();
  const root = fixture.nativeElement as HTMLElement;
  const select = (field: string) => root.querySelector<HTMLButtonElement>('#address-' + field)!;
  const open = async (field: string) => {
    const trigger = select(field);
    trigger.click();
    await ready();
    return {
      trigger,
      options: [...document.querySelectorAll<HTMLElement>('[role="option"]')],
    };
  };
  async function choose(field: string, value: string) {
    const { options } = await open(field);
    const option = options.find((item) => item.dataset['optionValue'] === value);
    expect(option).toBeTruthy();
    option!.click();
    await ready();
  }
  async function enter(field: string, value: string) {
    const control = root.querySelector<HTMLInputElement>('#address-' + field)!;
    control.value = value;
    control.dispatchEvent(new Event('input', { bubbles: true }));
    await ready();
  }
  const options = async (field: string) => {
    const { options } = await open(field);
    const values = options.map((item) => item.dataset['optionValue']);
    document.querySelector<HTMLElement>('.cdk-overlay-backdrop')!.click();
    await ready();
    return values;
  };
  return { form, root, select, choose, enter, options, ready };
}

test('pincode fills the region, exposes local post offices and permits edits', async () => {
  const view = await mount();
  expect(view.root.querySelector('input')?.id).toBe('address-pincode');
  await view.enter('pincode', '411001');
  expect(view.form.value).toMatchObject({ state: 'Maharashtra', district: 'Pune', city: 'Pune' });
  expect(view.select('district').textContent?.trim()).toBe('Pune');
  expect(await view.options('locality')).toContain('Pune Cantonment');
  expect(await view.options('locality')).toContain('Ghorpuri Bazar');
  await view.choose('locality', 'Pune Cantonment');
  expect(view.form.value.locality).toBe('Pune Cantonment');
  await view.choose('city', '__other__');
  await view.enter('city-other', 'Khadki');
  expect(view.form.value.city).toBe('Khadki');
});

test('state and district filter options, each offers Other, and a mismatched pincode is invalid', async () => {
  const view = await mount();
  for (const key of ['state', 'district', 'city', 'locality']) {
    expect(await view.options(key)).toContain('__other__');
  }
  await view.choose('state', 'Maharashtra');
  expect(await view.options('district')).toEqual(['', 'Nashik', 'Pune', '__other__']);
  expect(await view.options('city')).toContain('Pune');
  await view.choose('district', 'Nashik');
  expect(await view.options('city')).toEqual(['', 'Malegaon', '__other__']);
  await view.choose('city', 'Malegaon');
  await view.choose('locality', '__other__');
  await view.enter('locality-other', 'Hill View');
  expect(view.form.value.locality).toBe('Hill View');

  await view.enter('pincode', '560001');
  await view.choose('state', '__other__');
  await view.enter('state-other', 'Maharashtra');
  view.form.markAllAsTouched();
  await view.ready();
  expect(view.form.getError('addressLocation')).toContain('does not match');
  expect(view.root.textContent).toContain('The pincode does not match');
  await view.enter('state-other', 'Karnataka');
  expect(view.form.hasError('addressLocation')).toBe(false);
});
