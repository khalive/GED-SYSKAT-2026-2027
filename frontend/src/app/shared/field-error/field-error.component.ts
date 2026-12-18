import { Component, input } from '@angular/core';
import { AbstractControl } from '@angular/forms';

import { TraductionPipe } from '../traduction.pipe';

@Component({
  selector: 'app-field-error',
  imports: [TraductionPipe],
  template: `
    @if (control(); as c) {
      @if (c.errors?.['serveur']; as msg) {
        <small class="erreur-champ" role="alert">{{ msg }}</small>
      } @else if (c.touched && c.invalid) {
        @if (c.errors?.['required']) {
          <small class="erreur-champ" role="alert">{{ 'validation.required' | t }}</small>
        } @else if (c.errors?.['maxlength']) {
          <small class="erreur-champ" role="alert">{{ 'validation.maxlength' | t }}</small>
        } @else if (c.errors?.['min'] || c.errors?.['max']) {
          <small class="erreur-champ" role="alert">{{ 'validation.range' | t }}</small>
        } @else if (c.errors?.['pattern'] || c.errors?.['email']) {
          <small class="erreur-champ" role="alert">{{ 'validation.format' | t }}</small>
        } @else {
          <small class="erreur-champ" role="alert">{{ 'validation.invalid' | t }}</small>
        }
      }
    }
  `,
})
export class FieldErrorComponent {
  readonly control = input<AbstractControl | null>(null);
}
