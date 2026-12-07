import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, expect, test, vi } from 'vitest';
import { AuthStore } from './auth-store';
import { GoogleButton } from './google-button';
import { BuyerPhone } from './buyer-phone';

@Component({ imports: [GoogleButton], template: '<app-google-button [compact]="true" /><app-google-button [rememberDevice]="true" />' })
class GoogleButtons {}

const profile = { id: 'buyer', name: 'Test Buyer', email: 'buyer@example.test', phone: null };

afterEach(() => vi.unstubAllGlobals());

test('buttons share one Google challenge and submit the credential from the clicked button', async () => {
  let callback: ((value: { credential: string; state: string }) => void) | undefined;
  const initialize = vi.fn((options: { callback: typeof callback }) => { callback = options.callback; });
  const renderButton = vi.fn((_element: HTMLElement, _options: { state: string }) => undefined);
  vi.stubGlobal('google', { accounts: { id: { initialize, renderButton } } });
  TestBed.configureTestingModule({ imports: [GoogleButtons], providers: [provideHttpClient(), provideHttpClientTesting()] });
  const fixture = TestBed.createComponent(GoogleButtons);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  http.expectOne('/api/auth/google/challenge').flush({ clientId: 'test-google-client', nonce: 'test-nonce' });
  await vi.waitFor(() => expect(renderButton).toHaveBeenCalledTimes(2));
  expect(initialize).toHaveBeenCalledTimes(1);
  expect(initialize).toHaveBeenCalledWith(expect.objectContaining({ client_id: 'test-google-client', nonce: 'test-nonce' }));
  const state = renderButton.mock.calls[1][1].state;
  expect(renderButton.mock.calls[0][1].state).not.toBe(state);
  callback?.({ credential: 'google-token', state });
  const request = http.expectOne('/api/auth/google');
  expect(request.request.body).toEqual({ idToken: 'google-token', rememberDevice: true });
  request.flush(profile);
  await vi.waitFor(() => expect(TestBed.inject(AuthStore).user()).toEqual(profile));
  fixture.destroy();
  http.verify();
});

test('asks for a valid Indian mobile number before updating the account', async () => {
  TestBed.configureTestingModule({ imports: [BuyerPhone], providers: [provideHttpClient(), provideHttpClientTesting()] });
  const fixture = TestBed.createComponent(BuyerPhone);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  const page = fixture.nativeElement as HTMLElement;
  const phone = page.querySelector<HTMLInputElement>('input')!;
  const button = page.querySelector<HTMLButtonElement>('button')!;
  phone.value = '1234567890';
  phone.dispatchEvent(new Event('input'));
  button.click();
  fixture.detectChanges();
  expect(page.textContent).toContain('Enter a valid 10-digit Indian mobile number.');
  http.expectNone('/api/auth/phone');
  phone.value = '+91 98765 43210';
  phone.dispatchEvent(new Event('input'));
  button.click();
  const saved = http.expectOne({ url: '/api/auth/phone', method: 'PUT' });
  expect(saved.request.body.phone).toEqual(phone.value);
  saved.flush({ ...profile, phone: '9876543210' });
  await vi.waitFor(() => expect(TestBed.inject(AuthStore).user()?.phone).toEqual('9876543210'));
  http.verify();
});
