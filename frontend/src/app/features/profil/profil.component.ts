import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';

import { LIBELLES_TYPE, Langue, SecuriteCompte } from '../../core/models/auth.models';
import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { TraductionService } from '../../core/services/traduction.service';
import { appliquerErreursChamps, messageApi } from '../../core/utils/http-erreur';
import { correspondance } from '../../core/utils/validators';
import { FieldErrorComponent } from '../../shared/field-error/field-error.component';
import { IconComponent } from '../../shared/icon/icon.component';
import { ConfirmModalComponent } from '../../shared/modal/confirm-modal.component';
import { ModalComponent } from '../../shared/modal/modal.component';
import { PasswordFieldComponent } from '../../shared/password-field/password-field.component';
import { TraductionPipe } from '../../shared/traduction.pipe';

@Component({
  selector: 'app-profil',
  imports: [DatePipe, ReactiveFormsModule, PasswordFieldComponent, IconComponent, ModalComponent, ConfirmModalComponent, FieldErrorComponent, TraductionPipe],
  templateUrl: './profil.component.html',
  styleUrl: './profil.component.scss',
})
export class ProfilComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly route = inject(ActivatedRoute);
  protected readonly auth = inject(AuthService);
  private readonly notif = inject(NotificationService);
  private readonly traductions = inject(TraductionService);

  protected readonly user = this.auth.user;
  protected readonly enregistrement = signal(false);
  protected readonly changement = signal(false);
  protected readonly envoiChangementEmail = signal(false);
  protected readonly emailEnAttente = signal<string | null>(null);
  protected readonly securite = signal<SecuriteCompte | null>(null);
  protected readonly chargementSecurite = signal(false);
  protected readonly revoquerSessions = signal(false);
  protected readonly confirmationSessionsOuverte = signal(false);
  protected readonly formulaireEmailOuvert = signal(false);
  protected readonly formulaireProfilOuvert = signal(false);
  protected readonly formulaireMdpOuvert = signal(false);

  protected readonly typeLibelle = computed(() => LIBELLES_TYPE[this.user()?.type_utilisateur ?? ''] ?? '');
  protected readonly autresRoles = computed(() => {
    const u = this.user();
    if (!u) return [];
    const typeLib = (this.typeLibelle() || '').trim().toLowerCase();
    const typeCode = (u.type_utilisateur || '').trim().toLowerCase();
    return (u.roles || []).filter(
      (r) =>
        r.code.trim().toLowerCase() !== typeCode &&
        r.libelle.trim().toLowerCase() !== typeLib,
    );
  });
  protected readonly initiales = computed(() => {
    const u = this.user();
    const nom = (u && `${u.first_name} ${u.last_name}`.trim()) || u?.username || '';
    return nom.split(/\s+/).filter(Boolean).slice(0, 2).map((m) => m[0].toUpperCase()).join('');
  });

  protected readonly formProfil = this.fb.group({
    first_name: ['', Validators.maxLength(150)],
    last_name: ['', Validators.maxLength(150)],
    telephone: ['', Validators.pattern(/^[+0-9 ()-]{0,20}$/)],
    langue: this.fb.control<Langue>('fr'),
  });

  protected readonly formEmail = this.fb.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
  });

  protected readonly formMdp = this.fb.group(
    {
      ancien: ['', Validators.required],
      nouveau: ['', [Validators.required, Validators.minLength(8)]],
      confirmation: ['', Validators.required],
    },
    { validators: correspondance('nouveau', 'confirmation') },
  );

  constructor() {
    this.chargerSecurite();
    this.route.queryParamMap
      .pipe(takeUntilDestroyed())
      .subscribe((params) => {
        this.formulaireProfilOuvert.set(params.get('edition') === 'profil');
      });
    // Remplit le formulaire quand le profil est chargé (ou changé depuis l'en-tête).
    effect(() => {
      const u = this.user();
      if (u && this.formProfil.pristine) {
        this.formProfil.reset({
          first_name: u.first_name,
          last_name: u.last_name,
          telephone: u.telephone,
          langue: u.langue,
        });
      }
    });
  }

  demanderChangementEmail(): void {
    if (this.formEmail.invalid) {
      this.formEmail.markAllAsTouched();
      return;
    }
    const email = this.formEmail.controls.email.value.trim();
    this.envoiChangementEmail.set(true);
    this.auth.demanderChangementEmail(email).subscribe({
      next: () => {
        this.envoiChangementEmail.set(false);
        this.formulaireEmailOuvert.set(false);
        this.emailEnAttente.set(email);
        this.formEmail.reset({ email: '' });
        this.notif.confirmation(this.traductions.traduire('profile.email-sent'));
      },
      error: (err: HttpErrorResponse) => {
        this.envoiChangementEmail.set(false);
        appliquerErreursChamps(err, {
          email: this.formEmail.controls.email,
        });
        this.notif.erreur(messageApi(err, "Impossible d'envoyer le lien de confirmation."));
      },
    });
  }

  protected chargerSecurite(): void {
    this.chargementSecurite.set(true);
    this.auth.securiteCompte().subscribe({
      next: (donnees) => {
        this.securite.set(donnees);
        this.emailEnAttente.set(donnees.email_en_attente);
        this.chargementSecurite.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.chargementSecurite.set(false);
        this.notif.erreur(
          messageApi(err, 'Impossible de charger les informations de sécurité.'),
        );
      },
    });
  }

  revoquerAutresSessions(): void {
    if (this.revoquerSessions()) return;
    this.confirmationSessionsOuverte.set(true);
  }

  protected confirmerRevoquerSessions(): void {
    if (this.revoquerSessions()) return;
    this.revoquerSessions.set(true);
    this.auth.revoquerAutresSessions().subscribe({
      next: ({ sessions_revoquees }) => {
        this.revoquerSessions.set(false);
        this.confirmationSessionsOuverte.set(false);
        this.notif.succes(
          this.traductions.traduire(
            sessions_revoquees ? 'profile.sessions-revoked' : 'profile.no-other-sessions',
            { count: sessions_revoquees },
          ),
        );
        this.chargerSecurite();
      },
      error: (err: HttpErrorResponse) => {
        this.revoquerSessions.set(false);
        this.notif.erreur(
          messageApi(err, 'Impossible de révoquer les autres sessions.'),
        );
      },
    });
  }

  enregistrerProfil(): void {
    if (this.formProfil.invalid || this.enregistrement()) {
      this.formProfil.markAllAsTouched();
      return;
    }
    this.enregistrement.set(true);
    this.auth.modifierProfil(this.formProfil.getRawValue()).subscribe({
      next: () => {
        this.enregistrement.set(false);
        this.formulaireProfilOuvert.set(false);
        this.formProfil.markAsPristine();
        this.notif.succes('Profil mis à jour.');
      },
      error: (err: HttpErrorResponse) => {
        this.enregistrement.set(false);
        appliquerErreursChamps(err, this.formProfil.controls);
        this.notif.erreur(messageApi(err, 'Impossible de mettre à jour le profil.'));
      },
    });
  }

  changerMotDePasse(): void {
    if (this.formMdp.invalid || this.changement()) {
      this.formMdp.markAllAsTouched();
      return;
    }
    this.changement.set(true);
    const { ancien, nouveau } = this.formMdp.getRawValue();
    this.auth
      .changerMotDePasse({ ancien_mot_de_passe: ancien, nouveau_mot_de_passe: nouveau })
      .subscribe({
        next: () => {
          this.changement.set(false);
          this.formulaireMdpOuvert.set(false);
          this.formMdp.reset();
          this.notif.succes(
            this.traductions.traduire('profile.password-changed-relogin'),
          );
          this.auth.expirerSession();
        },
        error: (err: HttpErrorResponse) => {
          this.changement.set(false);
          appliquerErreursChamps(err, {
            ancien_mot_de_passe: this.formMdp.controls.ancien,
            nouveau_mot_de_passe: this.formMdp.controls.nouveau,
          });
          this.notif.erreur(messageApi(err, 'Impossible de changer le mot de passe.'));
        },
      });
  }
}
