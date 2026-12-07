import { Component } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TestBed } from '@angular/core/testing';
import axe from 'axe-core';
import { afterEach, expect, test, vi } from 'vitest';
import { AppSelect } from './select';
import { SelectOption } from './select-option';

@Component({
  imports: [AppSelect, SelectOption, ReactiveFormsModule],
  template: `
    <main>
      <form>
        <app-select id="shipping" label="Shipping speed" name="shipping" [formControl]="shipping">
          <app-option value="standard" label="Standard" />
          <app-option value="express" label="Express" />
          <app-option value="next" label="Next day" disabled />
        </app-select>
        <app-combobox id="colour" label="Colour" name="colour" [formControl]="colour" allowOther>
          <app-option value="red" label="Red" />
          <app-option value="blue" label="Blue" />
        </app-combobox>
      </form>
    </main>
  `,
})
class Example {
  readonly shipping = new FormControl('standard', { nonNullable: true });
  readonly colour = new FormControl('blue', { nonNullable: true });
}

async function mount() {
  const fixture = TestBed.createComponent(Example);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const render = () => fixture.detectChanges();
  const trigger = (id: string) => root.querySelector<HTMLButtonElement>('#' + id)!;
  const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];
  const open = async (id: string) => {
    trigger(id).click();
    await vi.waitFor(() => { render(); expect(options().length).toBeGreaterThan(0); });
  };
  return { fixture, root, render, trigger, options, open };
}

function key(control: Element, key: string, keyCode: number) {
  control.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, keyCode, bubbles: true, cancelable: true }));
}

afterEach(() => vi.unstubAllGlobals());

test('aria relationships, type-ahead, keyboard choice and native form values', async () => {
  const page = await mount();
  const trigger = page.trigger('shipping');
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
  trigger.focus();
  key(trigger, 'e', 69);
  await vi.waitFor(() => {
    page.render();
    const active = document.activeElement?.getAttribute('aria-activedescendant');
    expect(document.getElementById(active ?? '')?.textContent?.trim()).toBe('Express');
  });
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  const list = document.getElementById(trigger.getAttribute('aria-controls')!);
  expect(list?.getAttribute('role')).toBe('listbox');
  expect(page.options().at(-1)?.getAttribute('aria-disabled')).toBe('true');
  key(document.activeElement!, 'ArrowDown', 40);
  await vi.waitFor(() => {
    page.render();
    expect(document.getElementById(list!.getAttribute('aria-activedescendant') ?? '')?.textContent?.trim()).toBe('Standard');
  });
  key(document.activeElement!, 'ArrowUp', 38);
  await vi.waitFor(() => {
    page.render();
    expect(document.getElementById(list!.getAttribute('aria-activedescendant') ?? '')?.textContent?.trim()).toBe('Express');
  });
  key(document.activeElement!, 'Enter', 13);
  await vi.waitFor(() => {
    page.render();
    expect(page.fixture.componentInstance.shipping.value).toBe('express');
    expect(document.activeElement).toBe(trigger);
  });
  expect(new FormData(page.root.querySelector('form')!).get('shipping')).toBe('express');
  page.fixture.componentInstance.shipping.reset();
  page.render();
  expect(trigger.textContent).toContain('Standard');
  page.fixture.componentInstance.shipping.disable();
  page.render();
  expect(trigger.disabled).toBe(true);
});

test('combobox search, Other and mobile dialog accessibility', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const page = await mount();
  await page.open('colour');
  const modal = document.querySelector('[role="dialog"]')!;
  expect(modal.getAttribute('aria-modal')).toBe('true');
  expect(page.trigger('colour').getAttribute('aria-controls')).toBe(modal.id);
  const search = modal.querySelector<HTMLInputElement>('input[type=search]')!;
  search.value = 'red';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  page.render();
  expect(page.options().map((item) => item.textContent?.trim())).toEqual(['Red', 'Other']);
  const report = await axe.run(modal, {
    runOnly: ['aria-allowed-attr', 'aria-required-attr', 'aria-required-children', 'aria-dialog-name', 'label'],
  });
  expect(report.violations).toEqual([]);
  page.options().at(-1)!.click();
  page.render();
  const other = page.root.querySelector<HTMLInputElement>('#colour-other')!;
  other.value = 'Amber';
  other.dispatchEvent(new Event('input', { bubbles: true }));
  page.render();
  expect(page.fixture.componentInstance.colour.value).toBe('Amber');
  expect(new FormData(page.root.querySelector('form')!).get('colour')).toBe('Amber');
  await page.open('colour');
  key(document.activeElement!, 'Escape', 27);
  await vi.waitFor(() => {
    page.render();
    expect(page.trigger('colour').getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(page.trigger('colour'));
  });
});
