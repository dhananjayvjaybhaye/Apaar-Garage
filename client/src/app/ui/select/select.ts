import { DOCUMENT } from '@angular/common';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { CdkListbox, CdkOption } from '@angular/cdk/listbox';
import { Overlay, type OverlayRef } from '@angular/cdk/overlay';
import { TemplatePortal } from '@angular/cdk/portal';
import {
  afterNextRender, booleanAttribute, ChangeDetectionStrategy, Component, computed,
  contentChildren, DestroyRef, effect, ElementRef, forwardRef, inject, input, Input,
  Injector, output, signal, TemplateRef, viewChild, ViewContainerRef,
} from '@angular/core';
import { type ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { FieldControl } from '../form-field/form-field';
import { SelectOption } from './select-option';

let nextId = 0;
const customOption = Symbol('other');
const unset = Symbol('unset');

@Component({
  selector: 'app-select, app-combobox',
  host: { '[attr.id]': 'null' },
  imports: [CdkListbox, CdkOption, CdkTrapFocus],
  providers: [{ provide: NG_VALUE_ACCESSOR, multi: true, useExisting: forwardRef(() => AppSelect) }],
  templateUrl: './select.html',
  styleUrl: './select.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppSelect implements ControlValueAccessor {
  readonly id = input('');
  readonly label = input('');
  readonly name = input('');
  readonly placeholder = input('Choose an option');
  readonly required = input(false, { transform: booleanAttribute });
  readonly disabled = input(false, { transform: booleanAttribute });
  readonly searchable = input(false, { transform: booleanAttribute });
  readonly allowOther = input(false, { transform: booleanAttribute });
  readonly change = output<{ target: AppSelect; value: unknown }>();
  readonly blur = output<void>();

  private readonly field = inject(FieldControl, { self: true, optional: true });
  private readonly native = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly document = inject(DOCUMENT);
  private readonly view = inject(ViewContainerRef);
  private readonly injector = inject(Injector);
  private readonly overlay = inject(Overlay);
  private readonly options = contentChildren(SelectOption, { descendants: true });
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly template = viewChild.required<TemplateRef<unknown>>('panel');
  private readonly model = signal<unknown>(unset);
  private controlled = false;
  private ref?: OverlayRef;
  private onChange: (value: unknown) => void = () => {};
  private onTouched = () => {};

  protected readonly boxId = 'select-options-' + ++nextId;
  protected readonly controlId = computed(() => this.field?.field().controlId() || this.id() || this.boxId + '-trigger');
  protected readonly accessibleName = computed(() => this.label() || this.field?.field().label() || this.native.getAttribute('aria-label') || 'Choose an option');
  protected readonly openState = signal(false);
  protected readonly mobile = signal(false);
  protected readonly query = signal('');
  protected readonly formDisabled = signal(false);
  protected readonly missing = signal(false);
  protected readonly isDisabled = computed(() => this.disabled() || this.formDisabled());
  protected readonly invalid = computed(() => this.field?.field().invalid() ?? (this.missing() ? 'true' : null));
  protected readonly description = computed(() => [
    this.field?.field().describedBy(), this.missing() && this.boxId + '-required',
  ].filter(Boolean).join(' ') || null);
  protected readonly choices = computed(() => {
    const choices = this.options().map((option, index) => ({
      index, label: option.label(), value: option.ngValue() ?? option.value() ?? option.label(),
      disabled: option.disabled(), selected: option.selected(),
    })).filter(({ label }) => Boolean(label));
    if (this.allowOther()) choices.push({ index: this.options().length, label: 'Other', value: customOption, disabled: false, selected: false });
    return choices;
  });
  private readonly selection = computed(() => {
    const value = this.model();
    return value === unset
      ? (this.choices().find((option) => option.selected) ?? this.choices().find((option) => !option.disabled))?.value
      : value;
  });
  private readonly choseOther = signal(false);
  protected readonly custom = computed(() => this.choseOther() || (this.allowOther() && Boolean(this.value) &&
    !this.choices().some((choice) => Object.is(choice.value, this.selection()))));
  protected readonly selected = computed(() => this.choices().find((option) =>
    this.custom() ? option.value === customOption : Object.is(option.value, this.selection()),
  ));
  protected readonly text = computed(() => this.selected()?.label ?? (this.value || this.placeholder()));
  protected readonly hasSearch = computed(() => this.searchable() || this.native.localName === 'app-combobox' || this.choices().length > 12);
  protected readonly visible = computed(() => {
    const query = this.query().trim().toLocaleLowerCase();
    return this.choices().filter(({ value, label }) =>
      value === customOption || !query || label.toLocaleLowerCase().includes(query),
    );
  });
  protected readonly selectedIndices = computed(() => {
    const index = this.selected()?.index;
    return this.visible().some((option) => option.index === index) ? [index!] : [];
  });

  @Input() set value(value: unknown) { this.writeValue(value); }
  get value(): string { return String(this.selection() ?? ''); }

  constructor() {
    inject(DestroyRef).onDestroy(() => this.ref?.dispose());
    effect(() => {
      const selected = this.choices().find((choice) => choice.selected);
      if (!this.controlled && selected) this.model.set(selected.value);
    });
    effect(() => { if (this.isDisabled() && this.openState()) this.close(false); });
  }

  writeValue(value: unknown) {
    this.controlled = true;
    this.model.set(value);
    this.choseOther.set(false);
  }
  registerOnChange(callback: (value: unknown) => void) { this.onChange = callback; }
  registerOnTouched(callback: () => void) { this.onTouched = callback; }
  setDisabledState(disabled: boolean) { this.formDisabled.set(disabled); }

  protected touch() { this.onTouched(); this.blur.emit(); }

  protected open(event?: KeyboardEvent) {
    const button = this.trigger().nativeElement;
    if (this.isDisabled() || button.matches(':disabled')) return;
    if (this.ref) { this.close(); return; }
    const mobile = this.document.defaultView?.matchMedia?.('(max-width: 42rem)').matches ?? false;
    const strategy = mobile
      ? this.overlay.position().global().centerHorizontally().bottom('0')
      : this.overlay.position().flexibleConnectedTo(button).withPush(true).withViewportMargin(8)
          .withPositions([
            { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 5 },
            { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -5 },
          ]);
    const ref = this.overlay.create({
      positionStrategy: strategy, width: mobile ? '100%' : Math.max(button.offsetWidth, 200),
      maxWidth: '100vw', hasBackdrop: true, backdropClass: mobile ? 'cdk-overlay-dark-backdrop' : 'cdk-overlay-transparent-backdrop',
      scrollStrategy: mobile ? this.overlay.scrollStrategies.block() : this.overlay.scrollStrategies.reposition(),
    });
    this.ref = ref;
    this.mobile.set(mobile);
    this.query.set('');
    this.openState.set(true);
    ref.attach(new TemplatePortal(this.template(), this.view));
    ref.backdropClick().subscribe(() => this.close());
    ref.keydownEvents().subscribe((key) => {
      if (key.key === 'Escape') { key.preventDefault(); key.stopPropagation(); this.close(); }
      if (key.key === 'Tab' && !this.mobile()) this.close();
    });
    afterNextRender(() => queueMicrotask(() => {
      if (this.ref !== ref) return;
      const items = [...ref.overlayElement.querySelectorAll<HTMLElement>('[role="option"]:not([aria-disabled="true"])')];
      const character = event?.key.length === 1 && event.key !== ' ' ? event.key.toLocaleLowerCase() : '';
      const option = character ? items.find((item) => item.textContent?.trim().toLocaleLowerCase().startsWith(character)) :
        event?.key === 'End' || event?.key === 'ArrowUp' ? items.at(-1) :
        event?.key === 'Home' || event?.key === 'ArrowDown' ? items[0] : items.find((item) => item.getAttribute('aria-selected') === 'true');
      const search = ref.overlayElement.querySelector<HTMLElement>('.select-search');
      ((!event && !mobile ? search : undefined) ?? option ?? search ?? items[0] ??
        ref.overlayElement.querySelector<HTMLElement>('.select-panel'))?.focus();
    }), { injector: this.injector });
  }

  protected keydown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || (event.altKey && !['ArrowDown', 'ArrowUp'].includes(event.key))) return;
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || (event.key.length === 1 && event.key !== ' ')) {
      event.preventDefault();
      this.open(event);
    }
  }

  protected searchKey(event: KeyboardEvent) {
    if (event.key !== 'ArrowDown' && event.key !== 'Enter') return;
    event.preventDefault();
    if (event.key === 'ArrowDown') this.ref?.overlayElement.querySelector<HTMLElement>('[role="option"]:not([aria-disabled="true"])')?.focus();
    else this.pick(this.visible().find((choice) => !choice.disabled)?.index);
  }

  protected chooseCurrent(event: KeyboardEvent) {
    if ((event.key !== 'Enter' && event.key !== ' ') || !this.ref) return;
    const list = event.currentTarget as HTMLElement;
    const active = this.document.getElementById(list.getAttribute('aria-activedescendant') ?? '');
    if (active?.dataset['optionIndex'] === String(this.selected()?.index)) this.close();
  }

  protected optionAttribute(value: unknown) { return value === customOption ? '__other__' : String(value ?? ''); }

  protected pick(index: number | undefined) {
    if (!this.ref) return;
    const choice = this.choices().find((item) => item.index === index);
    if (!choice || choice.disabled) return;
    this.choseOther.set(choice.value === customOption);
    this.commit(choice.value === customOption ? '' : choice.value);
    this.close(!this.custom());
    if (this.custom()) {
      afterNextRender(() => this.document.getElementById(this.controlId() + '-other')?.focus(), { injector: this.injector });
    }
  }

  protected close(restore = true) {
    const ref = this.ref;
    if (!ref) return;
    this.ref = undefined;
    this.openState.set(false);
    ref.dispose();
    this.touch();
    if (restore) this.trigger().nativeElement.focus();
  }

  protected commit(value: unknown) {
    const previous = this.selection();
    this.model.set(value);
    this.missing.set(false);
    if (!Object.is(previous, value)) {
      this.onChange(value);
      this.change.emit({ value, target: this });
    }
  }

  protected invalidSubmit(event: Event) {
    event.preventDefault();
    this.missing.set(true);
    this.touch();
    if (this.custom()) this.document.getElementById(this.controlId() + '-other')?.focus();
    else this.trigger().nativeElement.focus();
  }
}
