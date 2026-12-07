import { httpResource } from '@angular/common/http';
import { effect, inject, Injectable, signal } from '@angular/core';
import { FormControl, Validators } from '@angular/forms';
import { AuthStore } from '../auth/auth-store';
import { addressForm, addressLines, addressValues, type SavedAddress } from '../addresses/address';

@Injectable()
export class CheckoutAddress {
  private readonly auth = inject(AuthStore);
  private readonly defaults = () => {
    const user = this.auth.user();
    return {
      fullName: user?.profileRequired ? '' : user?.name ?? '',
      phone: user?.profileRequired ? '' : user?.phone ?? '',
    };
  };
  readonly form = addressForm(this.defaults());
  readonly acceptPolicies = new FormControl(false, { nonNullable: true, validators: Validators.requiredTrue });
  readonly saveAddress = new FormControl(false, { nonNullable: true });
  readonly addresses = httpResource<SavedAddress[]>(() =>
    this.auth.user()?.phone && !this.auth.user()?.profileRequired ? '/api/account/addresses' : undefined,
  );
  readonly legacyLine = signal('');
  readonly version = signal(0);

  constructor() {
    effect(() => {
      const user = this.auth.user();
      if (!user) {
        this.form.reset(addressValues({}));
        this.saveAddress.reset();
        this.acceptPolicies.reset();
        this.legacyLine.set('');
        return;
      }
      if (user.profileRequired) return;
      const { fullName, phone } = this.form.controls;
      if (fullName.pristine && !fullName.value) fullName.setValue(user.name);
      if (phone.pristine && !phone.value) phone.setValue(user.phone ?? '');
    });
  }

  label(address: SavedAddress) {
    return addressLines(address).join(', ');
  }

  applyAddress(id: string) {
    const saved = this.addresses.hasValue()
      ? this.addresses.value().find((entry) => entry.id === id)
      : undefined;
    this.form.reset(addressValues({ ...this.defaults(), ...saved }));
    this.legacyLine.set(saved?.legacyLine ?? '');
    this.saveAddress.reset();
    this.version.update((value) => value + 1);
  }
}
