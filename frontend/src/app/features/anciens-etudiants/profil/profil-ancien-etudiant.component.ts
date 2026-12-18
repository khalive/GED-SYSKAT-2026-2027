import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { AnciensEtudiantsService } from '../../../core/services/anciens-etudiants.service';
import { NotificationService } from '../../../core/services/notification.service';
import { TraductionService } from '../../../core/services/traduction.service';
import { appliquerErreursChamps, messageApi } from '../../../core/utils/http-erreur';
import { FieldErrorComponent } from '../../../shared/field-error/field-error.component';
import { IconComponent } from '../../../shared/icon/icon.component';
import { ModalComponent } from '../../../shared/modal/modal.component';
import { TraductionPipe } from '../../../shared/traduction.pipe';
import { WorkflowService } from '../../workflow/workflow.service';
import { environment } from '../../../../environments/environment';

interface DocumentLivreItem {
  id: number;
  demande: number;
  demande_numero: string;
  numero_officiel: string;
  code_qr: string;
  date_generation: string;
}

@Component({
  selector: 'app-profil-ancien-etudiant',
  imports: [ReactiveFormsModule, RouterLink, DatePipe, IconComponent, ModalComponent, FieldErrorComponent, TraductionPipe],
  templateUrl: './profil-ancien-etudiant.component.html',
  styleUrl: './profil-ancien-etudiant.component.scss',
})
export class ProfilAncienEtudiantComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly http = inject(HttpClient);
  private readonly service = inject(AnciensEtudiantsService);
  private readonly workflow = inject(WorkflowService);
  private readonly notifications = inject(NotificationService);
  private readonly traductions = inject(TraductionService);

  protected readonly chargement = signal(true);
  protected readonly sauvegarde = signal(false);
  protected readonly formulaireOuvert = signal(false);
  protected readonly erreur = signal('');
  protected readonly documentsLivres = signal<DocumentLivreItem[]>([]);
  protected readonly anneeMax = new Date().getFullYear();

  protected readonly form = this.fb.group({
    matricule: ['', Validators.required],
    cni: ['', Validators.required],
    date_naissance: ['', Validators.required],
    annee_promotion: this.fb.control(2000, [
      Validators.required,
      Validators.min(1950),
      Validators.max(this.anneeMax),
    ]),
    filiere: ['', Validators.required],
  });

  constructor() {
    this.service.monProfil().subscribe({
      next: (profil) => {
        this.form.setValue(profil);
        this.form.markAsPristine();
        this.chargement.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.erreur.set(messageApi(err, this.traductions.traduire('alumni.error.load')));
        this.chargement.set(false);
      },
    });
    this.chargerDocumentsLivres();
  }

  protected chargerDocumentsLivres(): void {
    this.http
      .get<{ results?: DocumentLivreItem[] } | DocumentLivreItem[]>(`${environment.apiUrl}/documents-generes/`)
      .subscribe({
        next: (r) => this.documentsLivres.set(Array.isArray(r) ? r : (r.results ?? [])),
        error: () => { /* handled silently if no docs yet */ },
      });
  }

  protected telecharger(doc: DocumentLivreItem): void {
    this.workflow.telechargerDocumentGenere(doc.id).subscribe({
      next: (blob) => {
        if (!blob || blob.size === 0) {
          this.notifications.erreur(this.traductions.traduire('requests.error.document'));
          return;
        }
        const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
        const lien = document.createElement('a');
        lien.href = url;
        lien.download = `${doc.numero_officiel || 'document'}.pdf`;
        document.body.appendChild(lien);
        lien.click();
        lien.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      error: async (err: HttpErrorResponse) => {
        if (err.error instanceof Blob) {
          try {
            const json = JSON.parse(await err.error.text()) as { detail?: string };
            if (json.detail) {
              this.notifications.erreur(json.detail);
              return;
            }
          } catch { /* repli ci-dessous */ }
        }
        this.notifications.erreur(messageApi(err, this.traductions.traduire('requests.error.document')));
      },
    });
  }

  protected enregistrer(): void {
    if (this.form.invalid || this.sauvegarde()) {
      this.form.markAllAsTouched();
      return;
    }
    this.sauvegarde.set(true);
    this.erreur.set('');
    this.service.modifierMonProfil(this.form.getRawValue()).subscribe({
      next: (profil) => {
        this.form.setValue(profil);
        this.form.markAsPristine();
        this.sauvegarde.set(false);
        this.formulaireOuvert.set(false);
        this.notifications.succes(this.traductions.traduire('alumni.saved'));
      },
      error: (err: HttpErrorResponse) => {
        this.sauvegarde.set(false);
        this.erreur.set(messageApi(err, this.traductions.traduire('alumni.error.save')));
        appliquerErreursChamps(err, this.form.controls);
        this.notifications.erreur(this.erreur());
      },
    });
  }
}
