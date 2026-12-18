import { Component, input, output } from '@angular/core';

import { TraductionPipe } from '../traduction.pipe';
import { ModalComponent } from './modal.component';

@Component({
  selector: 'app-confirm-modal',
  imports: [ModalComponent, TraductionPipe],
  template: `
    <app-modal [open]="open()" [title]="title()" size="sm" (closed)="cancelled.emit()">
      <p class="confirm-msg">{{ message() }}</p>
      <div class="confirm-actions">
        <button type="button" class="btn btn-secondary" [disabled]="busy()" (click)="cancelled.emit()">
          {{ cancelLabel() || ('modal.cancel' | t) }}
        </button>
        <button
          type="button"
          class="btn"
          [class.btn-danger]="danger()"
          [class.btn-primary]="!danger()"
          [disabled]="busy()"
          (click)="confirmed.emit()"
        >
          {{ confirmLabel() || ('modal.confirm' | t) }}
        </button>
      </div>
    </app-modal>
  `,
  styles: `
    .confirm-msg { margin: 0; color: var(--text); font-size: .95rem; line-height: 1.5; }
    .confirm-actions {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-top: 10px;
      padding-top: 14px;
      border-top: 1px solid var(--border);
    }
    .btn-danger { background: var(--danger, #d92d20); color: #fff; }
  `,
})
export class ConfirmModalComponent {
  readonly open = input<boolean>(false);
  readonly title = input<string>('');
  readonly message = input<string>('');
  readonly confirmLabel = input<string>('');
  readonly cancelLabel = input<string>('');
  readonly busy = input<boolean>(false);
  readonly danger = input<boolean>(true);

  readonly confirmed = output<void>();
  readonly cancelled = output<void>();
}
