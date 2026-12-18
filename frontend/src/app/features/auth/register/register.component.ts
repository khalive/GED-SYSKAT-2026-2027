import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { AuthService } from '../../../core/services/auth.service';
import { NotificationService } from '../../../core/services/notification.service';
import { TraductionService } from '../../../core/services/traduction.service';
import { appliquerErreursChamps, messageApi } from '../../../core/utils/http-erreur';
import { correspondance } from '../../../core/utils/validators';
import { FieldErrorComponent } from '../../../shared/field-error/field-error.component';
import { IconComponent } from '../../../shared/icon/icon.component';
import { ModalComponent } from '../../../shared/modal/modal.component';
import { PasswordFieldComponent } from '../../../shared/password-field/password-field.component';
import { TraductionPipe } from '../../../shared/traduction.pipe';
import { AuthLayoutComponent } from '../auth-layout/auth-layout.component';

@Component({
  selector: 'app-register',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    IconComponent,
    ModalComponent,
    FieldErrorComponent,
    PasswordFieldComponent,
    AuthLayoutComponent,
    TraductionPipe,
  ],
  templateUrl: './register.component.html',
  styleUrl: './register.component.scss',
})
export class RegisterComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly notifications = inject(NotificationService);
  private readonly traductions = inject(TraductionService);

  protected readonly envoi = signal(false);
  protected readonly erreur = signal<string | null>(null);
  protected readonly confirmation = signal<string | null>(null);
  protected readonly formulaireOuvert = signal(true);

  protected readonly form = this.fb.group(
    {
      first_name: ['', Validators.required],
      last_name: ['', Validators.required],
      username: ['', Validators.required],
      email: ['', [Validators.required, Validators.email]],
      password: ['', [Validators.required, Validators.minLength(8)]],
      mot_de_passe_confirmation: ['', Validators.required],
    },
    { validators: correspondance('password', 'mot_de_passe_confirmation') },
  );

  soumettre(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.envoi.set(true);
    this.erreur.set(null);
    const { first_name, last_name, username, email, password } = this.form.getRawValue();

    this.auth.inscrire({ first_name, last_name, username, email, password }).subscribe({
      next: (reponse) => {
        this.envoi.set(false);
        this.confirmation.set(reponse.detail);
        this.formulaireOuvert.set(false);
        this.notifications.confirmation(this.traductions.traduire('auth.register.sent'));
      },
      error: (err: HttpErrorResponse) => {
        this.envoi.set(false);
        appliquerErreursChamps(err, {
          first_name: this.form.controls.first_name,
          last_name: this.form.controls.last_name,
          username: this.form.controls.username,
          email: this.form.controls.email,
          password: this.form.controls.password,
        });
        const messageErreur = messageApi(err, 'Impossible de transmettre la demande. Réessayez.');
        this.erreur.set(messageErreur);
        this.notifications.erreur(messageErreur);
      },
    });
  }
}
