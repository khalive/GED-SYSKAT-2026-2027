import { DOCUMENT } from '@angular/common';
import { Component, ElementRef, HostListener, effect, input, output, viewChild } from '@angular/core';
import { inject } from '@angular/core';

import { IconComponent } from '../icon/icon.component';
import { TraductionPipe } from '../traduction.pipe';

@Component({
  selector: 'app-modal',
  imports: [IconComponent, TraductionPipe],
  template: `
    @if (open()) {
      <div class="voile-modal" (click)="fermer()">
        <div
          #dialogEl
          class="modal"
          [class.modal-sm]="size() === 'sm'"
          [class.modal-lg]="size() === 'lg'"
          role="dialog"
          aria-modal="true"
          [attr.aria-labelledby]="title() ? titleId : null"
          tabindex="-1"
          (click)="$event.stopPropagation()"
        >
          <header class="modal-entete">
            <div class="modal-titres">
              @if (title()) {
                <h2 [id]="titleId">{{ title() }}</h2>
              }
              @if (subtitle()) {
                <p class="modal-sous-titre">{{ subtitle() }}</p>
              }
            </div>
            <button
              type="button"
              class="fermer"
              [attr.aria-label]="'modal.close' | t"
              (click)="fermer()"
            >
              <app-icon name="x" [size]="18" />
            </button>
          </header>
          <div class="modal-corps">
            <ng-content />
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    :host { display: contents; }
    .voile-modal {
      position: fixed;
      z-index: 60;
      inset: 0;
      display: grid;
      place-items: center;
      padding: 20px;
      background: rgb(8 14 29 / 58%);
      backdrop-filter: blur(7px);
    }
    .modal {
      width: min(720px, 100%);
      max-height: min(90vh, 900px);
      overflow: auto;
      padding: 26px;
      border: 1px solid var(--border);
      border-radius: 20px;
      background: var(--surface);
      color: var(--text);
      box-shadow: var(--shadow-lg);
      outline: none;
      animation: entree .18s ease-out;
    }
    .modal.modal-sm { width: min(460px, 100%); }
    .modal.modal-lg { width: min(920px, 100%); }
    @keyframes entree {
      from { opacity: 0; transform: translateY(8px) scale(.99); }
      to { opacity: 1; transform: none; }
    }
    .modal-entete {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 14px;
      margin-bottom: 20px;
    }
    .modal-titres h2 { margin: 0; font-size: 1.25rem; }
    .modal-sous-titre { margin: 4px 0 0; color: var(--muted); font-size: .88rem; }
    .fermer {
      display: grid;
      flex: none;
      width: 36px;
      height: 36px;
      place-items: center;
      border: 0;
      border-radius: 10px;
      background: var(--surface-2);
      color: var(--muted);
      cursor: pointer;
    }
    .fermer:hover { color: var(--text); }
    .modal-corps { display: grid; gap: 14px; }
    .modal-corps ::ng-deep :is(.actions, .form-actions, .modal-actions, .permission-form-actions, .confirm-actions, .config-actions, .email-actions, .card-actions-wide, .form-footer) {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      width: 100%;
    }
    @media (max-width: 600px) {
      .voile-modal { padding: 12px; }
      .modal { padding: 18px; border-radius: 16px; }
    }
  `,
})
export class ModalComponent {
  private static prochainId = 0;

  readonly open = input<boolean>(false);
  readonly title = input<string>('');
  readonly subtitle = input<string>('');
  readonly size = input<'sm' | 'md' | 'lg'>('md');
  readonly closed = output<void>();

  private readonly document = inject(DOCUMENT);
  private readonly dialogEl = viewChild<ElementRef<HTMLElement>>('dialogEl');
  protected readonly titleId = `modal-title-${++ModalComponent.prochainId}`;
  private elementAvantOuverture: HTMLElement | null = null;

  constructor() {
    effect(() => {
      if (this.open()) {
        const element = this.document.activeElement;
        const constructeurHtml = this.document.defaultView?.HTMLElement;
        this.elementAvantOuverture =
          constructeurHtml && element instanceof constructeurHtml ? element : null;
        queueMicrotask(() => this.dialogEl()?.nativeElement.focus());
      } else if (this.elementAvantOuverture?.isConnected) {
        this.elementAvantOuverture.focus();
        this.elementAvantOuverture = null;
      }
    });
  }

  @HostListener('document:keydown', ['$event'])
  protected gererClavier(event: KeyboardEvent): void {
    if (!this.open()) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      this.fermer();
      return;
    }

    if (event.key !== 'Tab') return;

    const dialog = this.dialogEl()?.nativeElement;
    if (!dialog) return;
    const elements = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => element.getAttribute('type') !== 'hidden');

    if (elements.length === 0) {
      event.preventDefault();
      dialog.focus();
      return;
    }

    const premier = elements[0];
    const dernier = elements[elements.length - 1];
    const actif = this.document.activeElement;
    if (event.shiftKey && (actif === premier || actif === dialog)) {
      event.preventDefault();
      dernier.focus();
    } else if (!event.shiftKey && (actif === dernier || actif === dialog)) {
      event.preventDefault();
      premier.focus();
    }
  }

  protected fermer(): void {
    this.closed.emit();
  }
}
