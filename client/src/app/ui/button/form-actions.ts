import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'app-form-actions',
  template: `
    <div class="actions-danger"><ng-content select="[actionDanger], .danger-button" /></div>
    <div class="actions-secondary"><ng-content /></div>
    <div class="actions-primary"><ng-content select="[actionPrimary], [type=submit], .primary-button" /></div>
  `,
  styleUrl: './form-actions.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FormActions {}
