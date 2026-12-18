import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';

import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { TraductionService } from '../../core/services/traduction.service';
import { appliquerErreursChamps, messageApi } from '../../core/utils/http-erreur';
import { FieldErrorComponent } from '../../shared/field-error/field-error.component';
import { IconComponent } from '../../shared/icon/icon.component';
import { ModalComponent } from '../../shared/modal/modal.component';
import { StatutDocumentPipe } from '../../shared/statut-document.pipe';
import { TraductionPipe } from '../../shared/traduction.pipe';
import { DemandeDuplicata } from '../workflow/workflow.models';
import { WorkflowService } from '../workflow/workflow.service';
import { environment } from '../../../environments/environment';

interface DocumentSummary {
  id: number;
  titre: string;
  statut: string;
  type_document: string;
  date_creation: string;
}

@Component({
  selector: 'app-direction',
  imports: [RouterLink, DatePipe, ReactiveFormsModule, FieldErrorComponent, IconComponent, ModalComponent, StatutDocumentPipe, TraductionPipe],
  template: `
    <main class="page">
      <!-- En-tête espace Direction -->
      <header class="heading">
        <div>
          <span class="kicker">{{ 'direction.kicker' | t }}</span>
          <h1 class="titre">{{ 'direction.title' | t }}</h1>
          <p class="sous-titre">{{ 'direction.subtitle' | t }}</p>
        </div>
        <button type="button" class="btn btn-secondary" (click)="charger()">
          <app-icon name="refresh-cw" [size]="16" />
          {{ 'direction.refresh' | t }}
        </button>
      </header>

      <!-- Statistiques rapides -->
      <section class="stats-row">
        <div class="stat-card accent-blue">
          <app-icon name="file-text" [size]="28" />
          <div>
            <span class="stat-val">{{ statsDocuments() }}</span>
            <span class="stat-label">{{ 'direction.stat.docs' | t }}</span>
          </div>
        </div>
        <div class="stat-card accent-amber">
          <app-icon name="inbox" [size]="28" />
          <div>
            <span class="stat-val">{{ statsDemandesEnAttente() }}</span>
            <span class="stat-label">{{ 'direction.stat.demandes-attente' | t }}</span>
          </div>
        </div>
        <div class="stat-card accent-green">
          <app-icon name="check-circle" [size]="28" />
          <div>
            <span class="stat-val">{{ statsDemandesValidees() }}</span>
            <span class="stat-label">{{ 'direction.stat.demandes-validees' | t }}</span>
          </div>
        </div>
        <div class="stat-card accent-purple">
          <app-icon name="pen-tool" [size]="28" />
          <div>
            <span class="stat-val">{{ statsDocsAsigner() }}</span>
            <span class="stat-label">{{ 'direction.stat.a-signer' | t }}</span>
          </div>
        </div>
      </section>

      <!-- Actions rapides -->
      <section class="card actions-rapides">
        <h2 class="card-titre">{{ 'direction.quick-actions' | t }}</h2>
        <div class="actions-grid">
          <a routerLink="/documents" class="action-btn">
            <app-icon name="file-text" [size]="22" />
            <span>{{ 'direction.action.consult-docs' | t }}</span>
          </a>
          <a routerLink="/demandes" class="action-btn">
            <app-icon name="inbox" [size]="22" />
            <span>{{ 'direction.action.validate-demandes' | t }}</span>
          </a>
          <a routerLink="/documents/dossiers" class="action-btn">
            <app-icon name="archive" [size]="22" />
            <span>{{ 'direction.action.consult-dossiers' | t }}</span>
          </a>
          <a routerLink="/conservation" class="action-btn">
            <app-icon name="trash-2" [size]="22" />
            <span>{{ 'direction.action.validate-eliminations' | t }}</span>
          </a>
        </div>
      </section>

      <!-- Demandes en attente / en cours de décision -->
      <section class="card">
        <div class="card-head-row">
          <h2 class="card-titre">{{ 'direction.demandes-en-attente' | t }}</h2>
          <a routerLink="/demandes" class="lien">{{ 'direction.see-all' | t }}</a>
        </div>
        @if (chargementDemandes()) {
          <p class="muted" aria-live="polite">{{ 'documents.loading' | t }}</p>
        } @else if (demandesEnAttente().length === 0) {
          <div class="empty-state">
            <app-icon name="check-circle" [size]="40" />
            <p>{{ 'direction.no-demandes-attente' | t }}</p>
          </div>
        } @else {
          <div class="table-wrapper">
            <table class="data-table">
              <thead>
                <tr>
                  <th scope="col">{{ 'direction.th.ref' | t }}</th>
                  <th scope="col">{{ 'direction.th.type' | t }}</th>
                  <th scope="col">{{ 'direction.th.demandeur' | t }}</th>
                  <th scope="col">{{ 'direction.th.date-depot' | t }}</th>
                  <th scope="col">{{ 'direction.th.statut' | t }}</th>
                  <th scope="col">{{ 'direction.th.actions' | t }}</th>
                </tr>
              </thead>
              <tbody>
                @for (d of demandesEnAttente(); track d.id) {
                  <tr>
                    <td><code class="ref">{{ d.numero_demande }}</code></td>
                    <td>{{ libelleType(d.type_demande) | t }}</td>
                    <td>{{ d.demandeur_username }}</td>
                    <td>{{ d.date_depot | date:'dd/MM/yyyy' }}</td>
                    <td><span class="chip chip-{{ d.statut }}">{{ libelleStatut(d.statut) | t }}</span></td>
                    <td class="actions-cell">
                      @if (d.statut === 'en_validation' && auth.hasPermission('demandes.valider')) {
                        <button type="button" class="btn btn-sm btn-primary" [disabled]="actionEnCours()"
                                (click)="accepter(d)">{{ 'direction.action.accept' | t }}</button>
                        <button type="button" class="btn btn-sm btn-secondary" [disabled]="actionEnCours()"
                                (click)="demanderComplement(d)">{{ 'direction.action.complement' | t }}</button>
                        <button type="button" class="btn btn-sm btn-danger" [disabled]="actionEnCours()"
                                (click)="rejeter(d)">{{ 'direction.action.reject' | t }}</button>
                      } @else {
                        <a routerLink="/demandes" class="btn btn-sm btn-primary">{{ 'direction.action.traiter' | t }}</a>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>

      <!-- Documents officiels à signer -->
      <section class="card">
        <div class="card-head-row">
          <h2 class="card-titre">{{ 'direction.to-sign-title' | t }}</h2>
          <a routerLink="/demandes" class="lien">{{ 'direction.see-all' | t }}</a>
        </div>
        @if (demandesASigner().length === 0) {
          <div class="empty-state">
            <app-icon name="pen-tool" [size]="36" />
            <p>{{ 'direction.no-to-sign' | t }}</p>
          </div>
        } @else {
          <div class="table-wrapper">
            <table class="data-table">
              <thead>
                <tr>
                  <th scope="col">{{ 'direction.th.ref' | t }}</th>
                  <th scope="col">{{ 'requests.official-number' | t }}</th>
                  <th scope="col">{{ 'direction.th.type' | t }}</th>
                  <th scope="col">{{ 'direction.th.demandeur' | t }}</th>
                  <th scope="col">{{ 'direction.th.actions' | t }}</th>
                </tr>
              </thead>
              <tbody>
                @for (d of demandesASigner(); track d.id) {
                  <tr>
                    <td><code class="ref">{{ d.numero_demande }}</code></td>
                    <td><strong>{{ d.document_genere?.numero_officiel }}</strong></td>
                    <td>{{ libelleType(d.type_demande) | t }}</td>
                    <td>{{ d.demandeur_username }}</td>
                    <td class="actions-cell">
                      <button type="button" class="btn btn-sm btn-secondary" [disabled]="actionEnCours()"
                              (click)="telecharger(d.document_genere!.id, d.document_genere!.numero_officiel)">
                        <app-icon name="download" [size]="14" />
                        {{ 'direction.action.consulter' | t }}
                      </button>
                      @if (auth.hasPermission('documents.signer')) {
                        <button type="button" class="btn btn-sm btn-primary" [disabled]="actionEnCours()"
                                (click)="signer(d.document_genere!.id)">
                          <app-icon name="pen-tool" [size]="14" />
                          {{ 'direction.action.sign' | t }}
                        </button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>

      <!-- Documents récents (lecture seule) -->
      <section class="card">
        <div class="card-head-row">
          <h2 class="card-titre">{{ 'direction.docs-recents' | t }}</h2>
          <a routerLink="/documents" class="lien">{{ 'direction.see-all' | t }}</a>
        </div>
        @if (chargementDocuments()) {
          <p class="muted" aria-live="polite">{{ 'documents.loading' | t }}</p>
        } @else if (documentsRecents().length === 0) {
          <div class="empty-state">
            <app-icon name="file-text" [size]="40" />
            <p>{{ 'direction.no-docs' | t }}</p>
          </div>
        } @else {
          <div class="table-wrapper">
            <table class="data-table">
              <thead>
                <tr>
                  <th scope="col">{{ 'direction.th.titre' | t }}</th>
                  <th scope="col">{{ 'direction.th.type' | t }}</th>
                  <th scope="col">{{ 'direction.th.statut' | t }}</th>
                  <th scope="col">{{ 'direction.th.date-creation' | t }}</th>
                  <th scope="col">{{ 'direction.th.actions' | t }}</th>
                </tr>
              </thead>
              <tbody>
                @for (doc of documentsRecents(); track doc.id) {
                  <tr>
                    <td>{{ doc.titre }}</td>
                    <td>{{ doc.type_document }}</td>
                    <td><span class="chip chip-{{ doc.statut }}">{{ doc.statut | statutDoc }}</span></td>
                    <td>{{ doc.date_creation | date:'dd/MM/yyyy' }}</td>
                    <td>
                      <a [routerLink]="['/documents', doc.id]" class="btn btn-sm btn-secondary">{{ 'direction.action.consulter' | t }}</a>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        @if (erreur()) {
          <p class="erreur" role="alert">{{ erreur() }}</p>
        }
      </section>

      <app-modal [open]="formulaireMotifOuvert()" [title]="(titreMotif() | t)"
        (closed)="fermerMotif()">
        <form [formGroup]="motifForm" (ngSubmit)="soumettreMotif()" novalidate>
          <label class="field">
            <span>{{ (actionMotif() === 'demander-complement' ? 'requests.complement-reason' : 'requests.reject-reason') | t }}</span>
            <textarea rows="3" formControlName="motif" [placeholder]="'placeholder.reason' | t"></textarea>
            <app-field-error [control]="motifForm.controls.motif" />
          </label>
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" [disabled]="actionEnCours()" (click)="fermerMotif()">
              {{ 'modal.cancel' | t }}
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="motifForm.invalid || actionEnCours()">
              {{ (actionMotif() === 'demander-complement' ? 'requests.request-complement' : 'requests.reject') | t }}
            </button>
          </div>
        </form>
      </app-modal>
    </main>
  `,
  styles: [`
    .page { max-width: 1200px; margin: 0 auto; padding: 2rem 1.5rem; }
    .heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; flex-wrap: wrap; margin-bottom: 2rem; }
    .heading h1 { margin: 0.25rem 0 0.5rem; }
    .kicker { font-size: .75rem; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--brand); }
    .sous-titre { margin: 0; color: var(--muted); font-size: .95rem; }

    .stats-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 1rem; margin-bottom: 1.5rem; }
    .stat-card { display: flex; align-items: center; gap: 1rem; background: var(--surface-2); border: 1px solid var(--border); border-radius: 12px; padding: 1.25rem 1.5rem; }
    .stat-card app-icon { opacity: .8; }
    .stat-val { display: block; font-size: 1.75rem; font-weight: 700; line-height: 1; }
    .stat-label { display: block; font-size: .8rem; color: var(--muted); margin-top: 2px; }
    .accent-blue app-icon { color: #3b82f6; }
    .accent-amber app-icon { color: #f59e0b; }
    .accent-green app-icon { color: #22c55e; }
    .accent-purple app-icon { color: #a855f7; }

    .card { background: var(--surface-2); border: 1px solid var(--border); border-radius: 12px; padding: 1.5rem; margin-bottom: 1.5rem; }
    .card-titre { margin: 0 0 1rem; font-size: 1rem; font-weight: 600; }
    .card-head-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 1rem; }
    .card-head-row .card-titre { margin-bottom: 0; }
    .lien { font-size: .85rem; color: var(--brand); text-decoration: none; }

    .actions-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: .75rem; }
    .action-btn { display: flex; flex-direction: column; align-items: center; gap: .5rem; padding: 1.25rem; background: #fff; border: 1px solid var(--border); border-radius: 10px; text-decoration: none; color: #111827; font-size: .85rem; font-weight: 600; text-align: center; transition: border-color .2s, box-shadow .2s; }
    .action-btn:hover { border-color: var(--brand); box-shadow: 0 0 0 3px color-mix(in srgb, var(--brand) 15%, transparent); }
    .action-btn app-icon { color: var(--brand); }

    .ref { font-size: .8rem; background: var(--surface-1, #f5f5f5); color: #111827; padding: .15rem .4rem; border-radius: 4px; }
    .actions-cell { display: flex; gap: .4rem; flex-wrap: wrap; }

    .chip { display: inline-block; padding: .2rem .65rem; border-radius: 999px; font-size: .75rem; font-weight: 600; background: var(--muted); color: #fff; }
    .chip-soumise, .chip-en_verification, .chip-en_validation { background: #3b82f6; }
    .chip-complement_requis, .chip-paiement_en_attente { background: #f59e0b; }
    .chip-valide, .chip-acceptee, .chip-livree { background: #22c55e; }
    .chip-refuse, .chip-rejetee { background: var(--danger, #ef4444); }
    .chip-brouillon { background: #9ca3af; }

    .btn { display: inline-flex; align-items: center; gap: .4rem; padding: .5rem 1rem; border-radius: 8px; border: none; font-size: .9rem; font-weight: 500; cursor: pointer; text-decoration: none; }
    .btn:disabled { opacity: .55; cursor: not-allowed; }
    .btn-primary { background: var(--brand); color: #fff; }
    .btn-secondary { background: var(--surface-2); border: 1px solid var(--border); color: var(--text); }
    .btn-danger { background: #ef4444; color: #fff; }
    .btn-sm { padding: .3rem .7rem; font-size: .8rem; }

    .empty-state { display: flex; flex-direction: column; align-items: center; gap: .75rem; padding: 2rem; color: var(--muted); text-align: center; }
    .empty-state p { margin: 0; }
    .erreur { color: var(--danger, #ef4444); font-size: .9rem; margin-top: .5rem; }
    .muted { color: var(--muted); }
    .form-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: .6rem; }
  `],
})
export class DirectionComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  protected readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly workflow = inject(WorkflowService);
  private readonly notifs = inject(NotificationService);
  private readonly traductions = inject(TraductionService);

  protected readonly chargementDemandes = signal(false);
  protected readonly chargementDocuments = signal(false);
  protected readonly actionEnCours = signal(false);
  protected readonly demandes = signal<DemandeDuplicata[]>([]);
  protected readonly documents = signal<DocumentSummary[]>([]);
  protected readonly erreur = signal('');
  protected readonly formulaireMotifOuvert = signal(false);
  protected readonly actionMotif = signal<'demander-complement' | 'rejeter' | null>(null);
  protected readonly demandeCibleMotif = signal<DemandeDuplicata | null>(null);
  protected readonly titreMotif = computed(() =>
    this.actionMotif() === 'demander-complement'
      ? 'requests.request-complement'
      : 'requests.reject',
  );
  protected readonly motifForm = this.fb.group({
    motif: ['', [Validators.required, Validators.maxLength(1000)]],
  });

  protected readonly demandesEnAttente = computed(() =>
    this.demandes()
      .filter((d) =>
        ['soumise', 'en_verification', 'paiement_en_attente', 'en_validation', 'complement_requis'].includes(d.statut),
      )
      .slice(0, 10),
  );
  protected readonly demandesASigner = computed(() =>
    this.demandes().filter((d) => d.statut === 'acceptee' && d.document_genere && !d.document_genere.signe),
  );
  protected readonly documentsRecents = computed(() => this.documents().slice(0, 8));
  protected readonly statsDocuments = computed(() => this.documents().length);
  protected readonly statsDemandesEnAttente = computed(() =>
    this.demandes().filter((d) => ['soumise', 'en_verification', 'en_validation'].includes(d.statut)).length,
  );
  protected readonly statsDemandesValidees = computed(() =>
    this.demandes().filter((d) => d.statut === 'acceptee' || d.statut === 'livree').length,
  );
  protected readonly statsDocsAsigner = computed(() => this.demandesASigner().length);

  constructor() {
    this.charger();
  }

  protected charger(): void {
    this.chargerDemandes();
    this.chargerDocuments();
  }

  protected accepter(demande: DemandeDuplicata): void {
    this.actionEnCours.set(true);
    this.workflow
      .transitionDemande(demande.id, 'accepter')
      .pipe(finalize(() => this.actionEnCours.set(false)))
      .subscribe({
        next: () => {
          this.notifs.succes(this.traductions.traduire('requests.action.accepter'));
          this.chargerDemandes();
        },
        error: (err: HttpErrorResponse) =>
          this.notifs.erreur(messageApi(err, this.traductions.traduire('requests.error.action'))),
      });
  }

  protected demanderComplement(demande: DemandeDuplicata): void {
    this.ouvrirMotif(demande, 'demander-complement');
  }

  protected rejeter(demande: DemandeDuplicata): void {
    this.ouvrirMotif(demande, 'rejeter');
  }

  protected fermerMotif(): void {
    this.formulaireMotifOuvert.set(false);
    this.actionMotif.set(null);
    this.demandeCibleMotif.set(null);
    this.motifForm.reset({ motif: '' });
  }

  protected soumettreMotif(): void {
    if (this.motifForm.invalid) {
      this.motifForm.markAllAsTouched();
      return;
    }
    const demande = this.demandeCibleMotif();
    const action = this.actionMotif();
    if (!demande || !action) return;
    this.actionEnCours.set(true);
    this.workflow
      .transitionDemande(demande.id, action, { motif: this.motifForm.controls.motif.value.trim() })
      .pipe(finalize(() => this.actionEnCours.set(false)))
      .subscribe({
        next: () => {
          this.fermerMotif();
          this.notifs.succes(this.traductions.traduire(
            action === 'demander-complement' ? 'requests.complement-sent' : 'requests.reject',
          ));
          this.chargerDemandes();
        },
        error: (err: HttpErrorResponse) => {
          appliquerErreursChamps(err, this.motifForm.controls);
          this.notifs.erreur(messageApi(err, this.traductions.traduire('requests.error.action')));
        },
      });
  }

  private ouvrirMotif(
    demande: DemandeDuplicata,
    action: 'demander-complement' | 'rejeter',
  ): void {
    this.demandeCibleMotif.set(demande);
    this.actionMotif.set(action);
    this.motifForm.reset({ motif: '' });
    this.formulaireMotifOuvert.set(true);
  }

  protected telecharger(documentGenereId: number, numeroOfficiel: string): void {
    this.workflow.telechargerDocumentGenere(documentGenereId).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${numeroOfficiel || 'document'}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      error: (err: HttpErrorResponse) =>
        this.notifs.erreur(messageApi(err, this.traductions.traduire('requests.error.document'))),
    });
  }

  protected signer(documentGenereId: number): void {
    this.actionEnCours.set(true);
    this.workflow
      .signerDocument(documentGenereId)
      .pipe(finalize(() => this.actionEnCours.set(false)))
      .subscribe({
        next: () => {
          this.notifs.succes(this.traductions.traduire('requests.signed-ok'));
          this.chargerDemandes();
        },
        error: (err: HttpErrorResponse) =>
          this.notifs.erreur(messageApi(err, this.traductions.traduire('requests.error.document'))),
      });
  }

  private chargerDemandes(): void {
    this.chargementDemandes.set(true);
    this.http
      .get<{ results: DemandeDuplicata[] } | DemandeDuplicata[]>(`${environment.apiUrl}/demandes-duplicata/`)
      .pipe(finalize(() => this.chargementDemandes.set(false)))
      .subscribe({
        next: (r) => this.demandes.set(Array.isArray(r) ? r : (r.results ?? [])),
        error: (err: HttpErrorResponse) =>
          this.erreur.set(messageApi(err, 'Impossible de charger les demandes.')),
      });
  }

  private chargerDocuments(): void {
    this.chargementDocuments.set(true);
    this.http
      .get<{ results: DocumentSummary[] } | DocumentSummary[]>(`${environment.apiUrl}/documents/`)
      .pipe(finalize(() => this.chargementDocuments.set(false)))
      .subscribe({
        next: (r) => this.documents.set(Array.isArray(r) ? r : (r.results ?? [])),
        error: () => { /* handled globally */ },
      });
  }

  protected libelleType(type: string): string {
    const map: Record<string, string> = {
      duplicata_diplome: 'requests.type.diploma',
      releve_notes: 'requests.type.transcript',
      attestation_scolarite: 'requests.type.enrollment',
      attestation_reussite: 'requests.type.completion',
      copie_certifiee: 'requests.type.certified-copy',
    };
    return map[type] ?? type;
  }

  protected libelleStatut(statut: string): string {
    return `requests.status.${statut}`;
  }
}
