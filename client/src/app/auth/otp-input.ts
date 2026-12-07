import {
  ChangeDetectionStrategy, Component, ElementRef, input, output, signal, viewChildren,
} from '@angular/core';

const positions = [0, 1, 2, 3, 4, 5];
const blank = () => positions.map(() => '');

@Component({
  selector: 'app-otp-input',
  template: `
    <fieldset [disabled]="disabled()">
      <legend>Six-digit code</legend>
      <div class="digits">
        @for (position of positions; track position) {
          <input #digit type="text" inputmode="numeric" pattern="[0-9]*"
            [attr.maxlength]="position === 0 ? 6 : 1"
            [attr.autocomplete]="position === 0 ? 'one-time-code' : 'off'"
            [attr.aria-label]="'Digit ' + (position + 1) + ' of 6'"
            [value]="digits()[position]" (focus)="digit.select()"
            (input)="edit(digit, position)" (keydown)="keys($event, position)"
            (paste)="paste($event, position)" />
        }
      </div>
    </fieldset>
  `,
  styles: `
    fieldset { padding: 0; border: 0; min-width: 0; margin: 0; }
    legend { margin-bottom: .45rem; font-weight: 650; }
    .digits { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: clamp(.25rem, 1.5vw, .65rem); }
    input { width: 100%; min-height: 2.75rem; border: 1px solid var(--control-line);
      border-radius: .45rem; background: var(--background); color: var(--text); font: inherit;
      font-size: 1.35rem; text-align: center; padding: .15rem; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OtpInput {
  readonly disabled = input(false);
  readonly codeChange = output<string>();
  private readonly inputs = viewChildren<ElementRef<HTMLInputElement>>('digit');
  protected readonly positions = positions;
  protected readonly digits = signal(blank());

  focusFirst() { this.focus(0); }

  clear() {
    this.set(blank());
  }

  protected edit(field: HTMLInputElement, position: number) {
    const value = field.value.replace(/[^0-9]/g, '').slice(0, 6);
    field.value = value.charAt(0);
    this.fill(value, position);
  }

  protected paste(event: ClipboardEvent, position: number) {
    event.preventDefault();
    const value = event.clipboardData?.getData('text').replace(/[^0-9]/g, '').slice(0, 6);
    if (value) this.fill(value, position);
  }

  protected keys(event: KeyboardEvent, position: number) {
    if (event.key === 'Backspace' && !this.digits()[position] && position > 0) {
      event.preventDefault();
      const digits = [...this.digits()];
      digits[position - 1] = '';
      this.set(digits);
      this.focus(position - 1);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      this.focus(Math.max(0, Math.min(5, position + (event.key === 'ArrowLeft' ? -1 : 1))));
    }
  }

  private fill(value: string, position: number) {
    const start = value.length === 6 ? 0 : position;
    const digits = [...this.digits()];
    if (!value) digits[position] = '';
    else [...value].slice(0, 6 - start).forEach((digit, index) => { digits[start + index] = digit; });
    this.set(digits);
    if (value) this.focus(Math.min(5, start + value.length));
  }

  private set(digits: string[]) {
    this.digits.set(digits);
    this.codeChange.emit(digits.join(''));
  }

  private focus(position: number) { this.inputs()[position]?.nativeElement.focus(); }
}
