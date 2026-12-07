import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, expect, test, vi } from 'vitest';
import { SignInDialog } from './sign-in-dialog';

afterEach(() => vi.unstubAllGlobals());

test('Google-only sign-in shows the Google control and hides email codes', async () => {
  const renderButton = vi.fn();
  vi.stubGlobal('google', { accounts: { id: { initialize: vi.fn(), renderButton } } });
  TestBed.configureTestingModule({
    imports: [SignInDialog],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  });
  const fixture = TestBed.createComponent(SignInDialog);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  http.expectOne('/api/auth/options').flush({ googleEnabled: true, emailOtpEnabled: false });
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-google-button')).toBeTruthy();
  });
  http.expectOne('/api/auth/google/challenge').flush({ clientId: 'test-client', nonce: 'test-nonce' });
  await vi.waitFor(() => expect(renderButton).toHaveBeenCalledOnce());
  expect(fixture.nativeElement.querySelector('input[type=email]')).toBeNull();
  expect(fixture.nativeElement.textContent).not.toContain('Send code');
  expect(fixture.nativeElement.textContent).not.toContain('or use email');
  http.expectNone('/api/auth/otp/request');
  http.verify();
});
