import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import axe from 'axe-core';
import { expect, test } from 'vitest';
import { AppButton } from './button';
import { FormActions } from './form-actions';

@Component({
  imports: [AppButton, FormActions],
  template: `
    <main>
      <form (submit)="$event.preventDefault(); saves.set(saves() + 1)">
        <app-form-actions>
          <button appButton="danger" actionDanger type="button">Delete</button>
          <button appButton="secondary" type="button">Back</button>
          <button appButton="primary" type="submit" [buttonLoading]="loading()">Save</button>
        </app-form-actions>
      </form>
    </main>
  `,
})
class Example {
  readonly saves = signal(0);
  readonly loading = signal(false);
}

test('separates destructive, secondary and primary actions and keeps native submit semantics', async () => {
  const fixture = TestBed.createComponent(Example);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const area = (name: string) => root.querySelector<HTMLButtonElement>('.actions-' + name + ' button')!;
  expect(area('danger').textContent?.trim()).toBe('Delete');
  expect(area('secondary').textContent?.trim()).toBe('Back');
  expect(area('primary').textContent?.trim()).toBe('Save');
  expect(area('danger').dataset['button']).toBe('danger');
  area('secondary').focus();
  expect(document.activeElement).toBe(area('secondary'));
  area('primary').click();
  expect(fixture.componentInstance.saves()).toBe(1);
  fixture.componentInstance.loading.set(true);
  fixture.detectChanges();
  expect(area('primary').disabled).toBe(true);
  expect(area('primary').getAttribute('aria-busy')).toBe('true');
  area('primary').click();
  expect(fixture.componentInstance.saves()).toBe(1);
  const report = await axe.run(root, { runOnly: ['button-name', 'aria-allowed-attr', 'aria-valid-attr-value'] });
  expect(report.violations).toEqual([]);
});
