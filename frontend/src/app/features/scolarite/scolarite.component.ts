import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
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
  auteur_username?: string;
}

interface DocumentGenereItem {
  id: number;
  demande: number;
  demande_numero: string;
  numero_officiel: string;
  code_qr: string;
  fichier: string;
  signe: boolean;
  date_generation: string;
}

interface VerificationResultat {
  authentique: boolean;
  numero_officiel: string;
  date_generation: string;
  signe: boolean;
}

@Component({
  selector: 'app-scolarite',
  imports: [RouterLink, DatePipe, FormsModule, ReactiveFormsModule, FieldErrorComponent, IconComponent, ModalComponent, StatutDocumentPipe, TraductionPipe],
  template: `
    <main class="page">
      <!-- En-tête espace Scolarité -->
      <header class="heading">
        <div>
          <span class="kicker">{{ 'scolarite.kicker' | t }}</span>
          <h1 class="titre">{{ 'scolarite.title' | t }}</h1>
          <p class="sous-titre">{{ 'scolarite.subtitle' | t }}</p>
        </div>
        <button type="button" class="btn btn-secondary" (click)="charger()">
          <app-icon name="refresh-cw" [size]="16" />
          {{ 'scolarite.refresh' | t }}
        </button>
      </header>

      <!-- Statistiques rapides -->
      <section class="stats-row">
        <div class="stat-card accent-blue">
          <app-icon name="file-text" [size]="28" />
          <div>
            <span class="stat-val">{{ totalDocuments() }}</span>
            <span class="stat-label">{{ 'scolarite.stat.docs' | t }}</span>
          </div>
        </div>
        <div class="stat-card accent-amber">
          <app-icon name="inbox" [size]="28" />
          <div>
            <span class="stat-val">{{ totalDemandesEnAttente() }}</span>
            <span class="stat-label">{{ 'scolarite.stat.demandes-attente' | t }}</span>
          </div>
        </div>
        <div class="stat-card accent-green">
          <app-icon name="archive" [size]="28" />
          <div>
            <span class="stat-val">{{ totalDossiers() }}</span>
            <span class="stat-label">{{ 'scolarite.stat.dossiers' | t }}</span>
          </div>
        </div>
        <div class="stat-card accent-purple">
          <app-icon name="download" [size]="28" />
          <div>
            <span class="stat-val">{{ totalGeneres() }}</span>
            <span class="stat-label">{{ 'scolarite.stat.generes' | t }}</span>
          </div>
        </div>
      </section>

      <!-- Actions rapides -->
      <section class="card actions-rapides">
        <h2 class="card-titre">{{ 'scolarite.quick-actions' | t }}</h2>
        <div class="actions-grid">
          @if (auth.hasPermission('document.consulter')) {
            <a routerLink="/documents" class="action-btn">
              <app-icon name="file-text" [size]="22" />
              <span>{{ 'scolarite.action.consult-docs' | t }}</span>
            </a>
          }
          @if (auth.hasPermission('duplicata.verifier') || auth.hasPermission('dossiers_etudiants.consulter')) {
            <a routerLink="/demandes" class="action-btn">
              <app-icon name="inbox" [size]="22" />
              <span>{{ 'scolarite.action.traiter-demandes' | t }}</span>
            </a>
          }
          @if (auth.hasPermission('dossier.consulter')) {
            <a routerLink="/documents/dossiers" class="action-btn">
              <app-icon name="archive" [size]="22" />
              <span>{{ 'scolarite.action.gerer-dossiers' | t }}</span>
            </a>
          }
          @if (auth.hasPermission('documents.generer')) {
            <button type="button" class="action-btn" (click)="allerSection('generation-officielle')">
              <app-icon name="download" [size]="22" />
              <span>{{ 'scolarite.action.generer-docs' | t }}</span>
            </button>
          }
          @if (auth.hasPermission('duplicata.verifier')) {
            <button type="button" class="action-btn" (click)="allerSection('verification-authenticite')">
              <app-icon name="search" [size]="22" />
              <span>{{ 'scolarite.action.verifier-duplicata' | t }}</span>
            </button>
          }
        </div>
      </section>

      <!-- Demandes en attente -->
      <section class="card">
        <div class="card-head-row">
          <h2 class="card-titre">{{ 'scolarite.demandes-en-attente' | t }}</h2>
          <a routerLink="/demandes" class="lien">{{ 'scolarite.see-all' | t }}</a>
        </div>
        @if (chargementDemandes()) {
          <p class="muted" aria-live="polite">{{ 'documents.loading' | t }}</p>
        } @else if (demandesEnAttente().length === 0) {
          <div class="empty-state">
            <app-icon name="check-circle" [size]="40" />
            <p>{{ 'scolarite.no-demandes' | t }}</p>
          </div>
        } @else {
          <div class="table-wrapper">
            <table class="data-table">
              <thead>
                <tr>
                  <th scope="col">{{ 'scolarite.th.ref' | t }}</th>
                  <th scope="col">{{ 'scolarite.th.type' | t }}</th>
                  <th scope="col">{{ 'scolarite.th.etudiant' | t }}</th>
                  <th scope="col">{{ 'scolarite.th.matricule' | t }}</th>
                  <th scope="col">{{ 'scolarite.th.date-depot' | t }}</th>
                  <th scope="col">{{ 'scolarite.th.statut' | t }}</th>
                  <th scope="col">{{ 'scolarite.th.actions' | t }}</th>
                </tr>
              </thead>
              <tbody>
                @for (d of demandesEnAttente(); track d.id) {
                  <tr>
                    <td><code class="ref">{{ d.numero_demande }}</code></td>
                    <td>{{ libelleType(d.type_demande) | t }}</td>
                    <td>{{ d.demandeur_username }}</td>
                    <td>{{ d.demandeur_matricule || '—' }}</td>
                    <td>{{ d.date_depot | date:'dd/MM/yyyy' }}</td>
                    <td>
                      <span class="chip chip-{{ d.statut }}">{{ libelleStatut(d.statut) | t }}</span>
                      @if (d.document_original_reference) {
                        <div class="pieces-inline">
                          <span class="piece-tag ok">{{ 'scolarite.archive.original-found' | t }}:
                            {{ d.document_original_reference }}</span>
                        </div>
                      }
                      @if (d.verification_archive) {
                        <div class="pieces-inline">
                          <span class="piece-tag" [class.ok]="d.verification_archive === 'trouvee'">
                            {{ ('requests.archive.' + d.verification_archive) | t }}
                          </span>
                        </div>
                      }
                      @if (d.pieces.length > 0) {
                        <div class="pieces-inline">
                          @for (p of d.pieces; track p.id) {
                            <span class="piece-tag" [class.ok]="p.verifiee">
                              {{ ('requests.piece.' + p.type_piece) | t }}
                              @if (!p.verifiee && d.statut === 'en_verification' && auth.hasPermission('duplicata.verifier')) {
                                <button type="button" class="btn-mini" [disabled]="actionEnCours()"
                                        (click)="verifierPiece(p.id)">{{ 'requests.verify-piece' | t }}</button>
                              }
                            </span>
                          }
                        </div>
                      }
                    </td>
                    <td class="actions-cell">
                      @if (d.statut === 'soumise' && auth.hasPermission('duplicata.verifier')) {
                        <button type="button" class="btn btn-sm btn-primary" [disabled]="actionEnCours()"
                                (click)="agirDemande(d.id, 'verifier')">{{ 'requests.verify' | t }}</button>
                      }
                      @if (d.statut === 'en_verification' && d.type_demande === 'duplicata_diplome'
                          && !d.document_original_reference && auth.hasPermission('duplicata.verifier')) {
                        <button type="button" class="btn btn-sm btn-secondary" [disabled]="actionEnCours()"
                                (click)="ouvrirLiaisonOriginal(d)">{{ 'scolarite.archive.find-original' | t }}</button>
                      }
                      @if (d.statut === 'en_verification' && d.type_demande === 'duplicata_diplome'
                          && d.verification_archive !== 'trouvee' && auth.hasPermission('duplicata.verifier')) {
                        <button type="button" class="btn btn-sm btn-secondary" [disabled]="actionEnCours()"
                                (click)="agirDemande(d.id, 'verifier')">{{ 'requests.archive.retry' | t }}</button>
                      }
                      @if (d.statut === 'en_verification' && auth.hasPermission('duplicata.verifier')
                          && (d.type_demande !== 'duplicata_diplome' || !!d.document_original_reference)
                          && peutDemanderPaiement(d)) {
                        <button type="button" class="btn btn-sm btn-primary" [disabled]="actionEnCours()"
                                (click)="agirDemande(d.id, 'demander-paiement')">{{ 'requests.request-payment' | t }}</button>
                      }
                      @if (d.statut === 'en_verification' && auth.hasPermission('duplicata.verifier')) {
                        <button type="button" class="btn btn-sm btn-secondary" [disabled]="actionEnCours()"
                                (click)="ouvrirRejet(d)">{{ 'requests.reject' | t }}</button>
                      }
                      @if ((d.statut === 'soumise' || d.statut === 'en_verification') && auth.hasPermission('duplicata.verifier')) {
                        <button type="button" class="btn btn-sm btn-secondary" [disabled]="actionEnCours()"
                                (click)="demanderComplement(d)">{{ 'direction.action.complement' | t }}</button>
                      }
                      <a routerLink="/demandes" class="btn btn-sm btn-secondary">{{ 'scolarite.action.voir' | t }}</a>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>

      <!-- Génération et délivrance des documents officiels -->
      @if (auth.hasPermission('documents.generer')) {
        <section id="generation-officielle" class="card generation-zone">
          <h2 class="card-titre">{{ 'scolarite.generation.title' | t }}</h2>
          <p class="sous-titre muted">{{ 'scolarite.generation.desc' | t }}</p>

          <div class="gen-actions">
            <button type="button" class="gen-btn" (click)="preselectionnerType('attestation_scolarite')">
              <app-icon name="file-plus" [size]="24" />
              <div>
                <strong>{{ 'scolarite.gen.attestation' | t }}</strong>
                <small>{{ 'scolarite.gen.attestation-desc' | t }}</small>
              </div>
            </button>
            <button type="button" class="gen-btn" (click)="preselectionnerType('duplicata_diplome')">
              <app-icon name="copy" [size]="24" />
              <div>
                <strong>{{ 'scolarite.gen.duplicata' | t }}</strong>
                <small>{{ 'scolarite.gen.duplicata-desc' | t }}</small>
              </div>
            </button>
            <button type="button" class="gen-btn" (click)="preselectionnerType('releve_notes')">
              <app-icon name="list" [size]="24" />
              <div>
                <strong>{{ 'scolarite.gen.releve' | t }}</strong>
                <small>{{ 'scolarite.gen.releve-desc' | t }}</small>
              </div>
            </button>
          </div>

          <div class="subpanel">
            <h3>{{ 'scolarite.gen.form-title' | t }}</h3>
            @if (demandesAGenerer().length === 0) {
              <p class="muted">{{ 'scolarite.gen.no-accepted' | t }}</p>
            } @else {
              <button type="button" class="btn btn-primary" [disabled]="actionEnCours()"
                      (click)="preselectionnerType('')">{{ 'requests.generate' | t }}</button>
            }
          </div>

          <!-- Liste des documents officiels générés & délivrance -->
          @if (documentsGeneres().length > 0) {
            <div class="subpanel">
              <h3>{{ 'scolarite.gen.issued-title' | t }}</h3>
              <div class="table-wrapper">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th scope="col">{{ 'scolarite.th.ref' | t }}</th>
                      <th scope="col">{{ 'requests.official-number' | t }}</th>
                      <th scope="col">{{ 'scolarite.gen.qr' | t }}</th>
                      <th scope="col">{{ 'scolarite.th.statut' | t }}</th>
                      <th scope="col">{{ 'scolarite.th.actions' | t }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (doc of documentsGeneres(); track doc.id) {
                      <tr>
                        <td><code class="ref">{{ doc.demande_numero }}</code></td>
                        <td><strong>{{ doc.numero_officiel }}</strong></td>
                        <td><code class="ref">{{ doc.code_qr }}</code></td>
                        <td>
                          <span class="chip" [class.chip-valide]="doc.signe" [class.chip-soumise]="!doc.signe">
                            {{ (doc.signe ? 'requests.signed' : 'requests.signature-pending') | t }}
                          </span>
                        </td>
                        <td class="actions-cell">
                          <button type="button" class="btn btn-sm btn-secondary" (click)="telechargerGenere(doc)">
                            <app-icon name="download" [size]="14" />
                            {{ 'scolarite.gen.download' | t }}
                          </button>
                          @if (peutLivrer(doc.demande)) {
                            <button type="button" class="btn btn-sm btn-primary" [disabled]="actionEnCours()"
                                    (click)="livrerDemande(doc.demande)">
                              <app-icon name="check" [size]="14" />
                              {{ 'scolarite.gen.deliver' | t }}
                            </button>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </div>
          }

          <app-modal [open]="formulaireGenerationOuvert()" [title]="'scolarite.gen.form-title' | t"
            (closed)="formulaireGenerationOuvert.set(false)">
            <form [formGroup]="generationForm" (ngSubmit)="genererOfficiel()" novalidate>
              <label class="field">
                <span>{{ 'scolarite.gen.select-request' | t }}</span>
                <select formControlName="demande">
                  @for (dem of demandesAGenerer(); track dem.id) {
                    <option [ngValue]="dem.id">
                      {{ dem.numero_demande }} — {{ libelleType(dem.type_demande) | t }} ({{ dem.demandeur_username }})
                    </option>
                  }
                </select>
                <app-field-error [control]="generationForm.controls.demande" />
              </label>
              <label class="field">
                <span>{{ 'requests.official-number' | t }}</span>
                <input class="sans-icone" formControlName="numero" maxlength="40" placeholder="ENG-2026-001" />
                <app-field-error [control]="generationForm.controls.numero" />
              </label>
              <label class="field">
                <span>{{ 'requests.official-file' | t }}</span>
                <input class="sans-icone" type="file" accept=".pdf,.doc,.docx" (change)="selectionnerFichier($event)" />
                <app-field-error [control]="generationForm.controls.fichier" />
              </label>
              <div class="form-actions">
                <button type="button" class="btn btn-secondary" [disabled]="actionEnCours()"
                        (click)="formulaireGenerationOuvert.set(false)">{{ 'modal.cancel' | t }}</button>
                <button type="submit" class="btn btn-primary"
                        [disabled]="generationForm.invalid || actionEnCours()">
                  <app-icon name="file-plus" [size]="16" />{{ 'requests.generate' | t }}
                </button>
              </div>
            </form>
          </app-modal>
        </section>
      }

      <app-modal [open]="formulaireComplementOuvert()" [title]="'requests.request-complement' | t"
        (closed)="fermerComplement()">
        <form [formGroup]="complementForm" (ngSubmit)="soumettreComplement()" novalidate>
          <label class="field">
            <span>{{ 'requests.complement-reason' | t }}</span>
            <textarea rows="3" formControlName="motif" [placeholder]="'placeholder.reason' | t"></textarea>
            <app-field-error [control]="complementForm.controls.motif" />
          </label>
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" [disabled]="actionEnCours()"
                    (click)="fermerComplement()">{{ 'modal.cancel' | t }}</button>
            <button type="submit" class="btn btn-primary" [disabled]="complementForm.invalid || actionEnCours()">
              {{ 'requests.request-complement' | t }}
            </button>
          </div>
        </form>
      </app-modal>

      <app-modal [open]="formulaireOriginalOuvert()" [title]="'scolarite.archive.find-original' | t"
        (closed)="fermerLiaisonOriginal()">
        <form [formGroup]="originalForm" (ngSubmit)="lierOriginal()" novalidate>
          <p class="muted">{{ 'scolarite.archive.search-help' | t }}</p>
          <label class="field">
            <span>{{ 'scolarite.archive.reference' | t }}</span>
            <input class="sans-icone" formControlName="reference" maxlength="60" placeholder="DOC-452" />
            <app-field-error [control]="originalForm.controls.reference" />
          </label>
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" [disabled]="actionEnCours()"
                    (click)="fermerLiaisonOriginal()">{{ 'modal.cancel' | t }}</button>
            <button type="submit" class="btn btn-primary"
                    [disabled]="originalForm.invalid || actionEnCours()">
              {{ 'scolarite.archive.attach-original' | t }}
            </button>
          </div>
        </form>
      </app-modal>

      <app-modal [open]="formulaireRejetOuvert()" [title]="'requests.reject' | t"
        (closed)="fermerRejet()">
        <form [formGroup]="rejetForm" (ngSubmit)="rejeterDemande()" novalidate>
          <label class="field">
            <span>{{ 'requests.reject-reason' | t }}</span>
            <textarea rows="3" formControlName="motif" [placeholder]="'placeholder.reason' | t"></textarea>
            <app-field-error [control]="rejetForm.controls.motif" />
          </label>
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" [disabled]="actionEnCours()"
                    (click)="fermerRejet()">{{ 'modal.cancel' | t }}</button>
            <button type="submit" class="btn btn-primary" [disabled]="rejetForm.invalid || actionEnCours()">
              {{ 'requests.reject' | t }}
            </button>
          </div>
        </form>
      </app-modal>

      <!-- Vérification d'authenticité et de validité -->
      <section id="verification-authenticite" class="card">
        <h2 class="card-titre">{{ 'scolarite.verify.title' | t }}</h2>
        <p class="sous-titre muted">{{ 'scolarite.verify.desc' | t }}</p>
        <form class="verify-form" (ngSubmit)="verifierAuthenticite()">
          <input class="sans-icone" [ngModel]="codeQrRecherche()" (ngModelChange)="codeQrRecherche.set($event)"
                 name="codeQr" [placeholder]="'scolarite.verify.placeholder' | t" />
          <button type="submit" class="btn btn-primary" [disabled]="!codeQrRecherche().trim() || verificationEnCours()">
            <app-icon name="search" [size]="16" />
            {{ 'scolarite.verify.btn' | t }}
          </button>
        </form>
        @if (erreurVerification()) {
          <p class="verify-err" role="alert">{{ erreurVerification() }}</p>
        }
        @if (resultatVerification(); as res) {
          <div class="verify-result" [class.valid]="res.authentique" [class.invalid]="!res.authentique">
            <strong>
              {{ (res.authentique ? 'scolarite.verify.valid' : 'scolarite.verify.invalid') | t }}
            </strong>
            <span>{{ 'requests.official-number' | t }} : <code>{{ res.numero_officiel }}</code></span>
            <span>{{ 'scolarite.th.date' | t }} : {{ res.date_generation | date:'dd/MM/yyyy HH:mm' }}</span>
          </div>
        }
      </section>

      <!-- Documents récents -->
      <section class="card">
        <div class="card-head-row">
          <h2 class="card-titre">{{ 'scolarite.docs-recents' | t }}</h2>
          <a routerLink="/documents" class="lien">{{ 'scolarite.see-all' | t }}</a>
        </div>
        @if (chargementDocuments()) {
          <p class="muted" aria-live="polite">{{ 'documents.loading' | t }}</p>
        } @else if (documents().length === 0) {
          <div class="empty-state">
            <app-icon name="file-text" [size]="40" />
            <p>{{ 'scolarite.no-docs' | t }}</p>
          </div>
        } @else {
          <div class="table-wrapper">
            <table class="data-table">
              <thead>
                <tr>
                  <th scope="col">{{ 'scolarite.th.titre' | t }}</th>
                  <th scope="col">{{ 'scolarite.th.type' | t }}</th>
                  <th scope="col">{{ 'scolarite.th.statut' | t }}</th>
                  <th scope="col">{{ 'scolarite.th.date-creation' | t }}</th>
                  <th scope="col">{{ 'scolarite.th.actions' | t }}</th>
                </tr>
              </thead>
              <tbody>
                @for (doc of documents(); track doc.id) {
                  <tr>
                    <td>{{ doc.titre }}</td>
                    <td>{{ doc.type_document }}</td>
                    <td><span class="chip chip-{{ doc.statut }}">{{ doc.statut | statutDoc }}</span></td>
                    <td>{{ doc.date_creation | date:'dd/MM/yyyy' }}</td>
                    <td>
                      <a [routerLink]="['/documents', doc.id]" class="btn btn-sm btn-secondary">{{ 'scolarite.action.voir' | t }}</a>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    </main>
  `,
  styles: [`
    .page { max-width: 1200px; margin: 0 auto; padding: 2rem 1.5rem; }
    .heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; flex-wrap: wrap; margin-bottom: 2rem; }
    .heading h1 { margin: .25rem 0 .5rem; }
    .kicker { font-size: .75rem; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--brand); }
    .sous-titre { margin: 0; color: var(--muted); font-size: .95rem; }

    .stats-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 1rem; margin-bottom: 1.5rem; }
    .stat-card { display: flex; align-items: center; gap: 1rem; background: var(--surface-2); border: 1px solid var(--border); border-radius: 12px; padding: 1.25rem 1.5rem; }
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

    .actions-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: .75rem; }
    .action-btn { display: flex; flex-direction: column; align-items: center; gap: .5rem; padding: 1.25rem 1rem; background: #fff; border: 1px solid var(--border); border-radius: 10px; text-decoration: none; color: #111827; font-size: .85rem; font-weight: 600; text-align: center; cursor: pointer; font-family: inherit; transition: border-color .2s, box-shadow .2s; }
    .action-btn:hover { border-color: var(--brand); box-shadow: 0 0 0 3px color-mix(in srgb, var(--brand) 15%, transparent); }
    .action-btn app-icon { color: var(--brand); }

    .gen-actions { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: .75rem; margin-top: 1rem; }
    .gen-btn { display: flex; align-items: center; gap: 1rem; padding: 1.25rem; background: #fff; border: 1px solid var(--border); border-radius: 10px; text-decoration: none; color: #111827; text-align: start; cursor: pointer; font-family: inherit; transition: border-color .2s, box-shadow .2s; }
    .gen-btn:hover { border-color: var(--brand); box-shadow: 0 0 0 3px color-mix(in srgb, var(--brand) 15%, transparent); }
    .gen-btn app-icon { color: var(--brand); flex-shrink: 0; }
    .gen-btn strong { display: block; font-size: .9rem; color: #111827; }
    .gen-btn small { display: block; font-size: .78rem; color: #1f2937; margin-top: 2px; }

    .subpanel { margin-top: 1.5rem; padding-top: 1.25rem; border-top: 1px solid var(--border); }
    .subpanel h3 { margin: 0 0 1rem; font-size: .95rem; }
    .form-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: .6rem; margin-top: .5rem; }
    .verify-form { display: flex; flex-wrap: wrap; gap: .75rem; margin-top: .9rem; }
    .verify-form input { flex: 1 1 260px; padding: .55rem .8rem; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); color: var(--text); }
    .verify-err { color: var(--danger, #ef4444); margin: .75rem 0 0; font-size: .88rem; }
    .verify-result { display: flex; flex-wrap: wrap; gap: .5rem 1.25rem; align-items: center; margin-top: .9rem; padding: .85rem 1rem; border-radius: 8px; border: 1px solid var(--border); }
    .verify-result.valid { background: rgb(34 197 94 / 12%); border-color: #22c55e; }
    .verify-result.invalid { background: rgb(239 68 68 / 12%); border-color: #ef4444; }

    .ref { font-size: .8rem; background: var(--surface-1, #f5f5f5); color: #111827; padding: .15rem .4rem; border-radius: 4px; }
    .actions-cell { display: flex; gap: .4rem; flex-wrap: wrap; }
    .pieces-inline { display: flex; flex-wrap: wrap; gap: .35rem; margin-top: .35rem; }
    .piece-tag { display: inline-flex; align-items: center; gap: .3rem; font-size: .74rem; padding: .15rem .45rem; border-radius: 6px; background: var(--surface-1, #f3f4f6); color: #111827; border: 1px solid var(--border); }
    .piece-tag.ok { border-color: #22c55e; background: rgb(34 197 94 / 12%); color: #15803d; }
    .btn-mini { border: 0; border-radius: 4px; padding: .1rem .4rem; font-size: .7rem; font-weight: 600; background: var(--brand); color: #fff; cursor: pointer; }

    .chip { display: inline-block; padding: .2rem .65rem; border-radius: 999px; font-size: .75rem; font-weight: 600; background: var(--muted); color: #fff; }
    .chip-soumise, .chip-en_cours, .chip-en_verification { background: #3b82f6; }
    .chip-valide, .chip-validee, .chip-acceptee, .chip-livree { background: #22c55e; }
    .chip-refuse, .chip-rejetee { background: var(--danger, #ef4444); }
    .chip-brouillon { background: #9ca3af; }

    .btn { display: inline-flex; align-items: center; gap: .4rem; padding: .5rem 1rem; border-radius: 8px; border: none; font-size: .9rem; font-weight: 500; cursor: pointer; text-decoration: none; transition: opacity .15s; }
    .btn:disabled { opacity: .55; cursor: not-allowed; }
    .btn-primary { background: var(--brand); color: #fff; }
    .btn-secondary { background: var(--surface-2); border: 1px solid var(--border); color: var(--text); }
    .btn-sm { padding: .3rem .7rem; font-size: .8rem; }
    .empty-state { display: flex; flex-direction: column; align-items: center; gap: .75rem; padding: 2rem; color: var(--muted); text-align: center; }
    .empty-state p { margin: 0; }
    .muted { color: var(--muted); }
  `],
})
export class ScolariteComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  protected readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly workflow = inject(WorkflowService);
  private readonly notifs = inject(NotificationService);
  private readonly traductions = inject(TraductionService);

  protected readonly chargementDemandes = signal(false);
  protected readonly chargementDocuments = signal(false);
  protected readonly actionEnCours = signal(false);
  protected readonly verificationEnCours = signal(false);

  protected readonly demandes = signal<DemandeDuplicata[]>([]);
  protected readonly documents = signal<DocumentSummary[]>([]);
  protected readonly documentsGeneres = signal<DocumentGenereItem[]>([]);
  protected readonly dossiersCount = signal(0);

  protected readonly formulaireGenerationOuvert = signal(false);
  protected readonly formulaireComplementOuvert = signal(false);
  protected readonly formulaireOriginalOuvert = signal(false);
  protected readonly formulaireRejetOuvert = signal(false);
  private readonly demandeCibleComplement = signal<DemandeDuplicata | null>(null);
  private readonly demandeCibleOriginal = signal<DemandeDuplicata | null>(null);
  private readonly demandeCibleRejet = signal<DemandeDuplicata | null>(null);
  protected readonly codeQrRecherche = signal('');
  protected readonly resultatVerification = signal<VerificationResultat | null>(null);
  protected readonly erreurVerification = signal('');

  protected readonly generationForm = this.fb.group({
    demande: this.fb.control<number | null>(null, Validators.required),
    numero: ['', [Validators.required, Validators.maxLength(40)]],
    fichier: this.fb.control<File | null>(null, Validators.required),
  });
  protected readonly complementForm = this.fb.group({
    motif: ['', [Validators.required, Validators.maxLength(1000)]],
  });
  protected readonly originalForm = this.fb.group({
    reference: ['', [Validators.required, Validators.maxLength(60)]],
  });
  protected readonly rejetForm = this.fb.group({
    motif: ['', [Validators.required, Validators.maxLength(1000)]],
  });

  protected readonly demandesEnAttente = computed(() =>
    this.demandes()
      .filter((d) => ['soumise', 'en_verification', 'paiement_en_attente'].includes(d.statut))
      .slice(0, 10),
  );
  protected readonly demandesAGenerer = computed(() =>
    this.demandes().filter((d) => d.statut === 'acceptee' && !d.document_genere),
  );
  protected readonly totalDocuments = computed(() => this.documents().length);
  protected readonly totalDemandesEnAttente = computed(() =>
    this.demandes().filter((d) => d.statut === 'soumise' || d.statut === 'en_verification').length,
  );
  protected readonly totalDossiers = computed(() => this.dossiersCount());
  protected readonly totalGeneres = computed(() => this.documentsGeneres().length);

  constructor() {
    this.charger();
  }

  protected charger(): void {
    this.chargerDemandes();
    this.chargerDocuments();
    this.chargerDossiers();
    if (this.auth.hasPermission('documents.generer')) {
      this.chargerDocumentsGeneres();
    }
  }

  protected allerSection(id: string): void {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  protected preselectionnerType(type: string): void {
    const cible = this.demandesAGenerer().find((d) => d.type_demande === type);
    if (cible) {
      this.generationForm.controls.demande.setValue(cible.id);
    } else if (this.demandesAGenerer().length > 0) {
      this.generationForm.controls.demande.setValue(this.demandesAGenerer()[0].id);
    } else {
      this.notifs.info(this.traductions.traduire('scolarite.gen.no-accepted'));
      return;
    }
    this.generationForm.controls.numero.reset('');
    this.generationForm.controls.fichier.reset(null);
    this.generationForm.controls.fichier.markAsTouched();
    this.formulaireGenerationOuvert.set(true);
  }

  protected verifierPiece(pieceId: number): void {
    this.actionEnCours.set(true);
    this.workflow
      .verifierPiece(pieceId)
      .pipe(finalize(() => this.actionEnCours.set(false)))
      .subscribe({
        next: () => {
          this.notifs.succes(this.traductions.traduire('requests.verified'));
          this.chargerDemandes();
        },
        error: (err: HttpErrorResponse) =>
          this.notifs.erreur(messageApi(err, this.traductions.traduire('requests.error.verify-piece'))),
      });
  }

  protected agirDemande(id: number, action: 'verifier' | 'demander-paiement'): void {
    this.actionEnCours.set(true);
    this.workflow
      .transitionDemande(id, action)
      .pipe(finalize(() => this.actionEnCours.set(false)))
      .subscribe({
        next: (demande) => {
          if (action === 'verifier' && demande.verification_archive) {
            const cle = `requests.archive.${demande.verification_archive}`;
            if (demande.verification_archive === 'trouvee') {
              this.notifs.succes(this.traductions.traduire(cle));
            } else {
              this.notifs.info(this.traductions.traduire(cle));
            }
          } else {
            this.notifs.succes(this.traductions.traduire(`requests.action.${action}`));
          }
          this.chargerDemandes();
        },
        error: (err: HttpErrorResponse) =>
          this.notifs.erreur(messageApi(err, this.traductions.traduire('requests.error.action'))),
      });
  }

  protected peutDemanderPaiement(demande: DemandeDuplicata): boolean {
    return demande.pieces.every((piece) => piece.verifiee);
  }

  protected ouvrirLiaisonOriginal(demande: DemandeDuplicata): void {
    this.demandeCibleOriginal.set(demande);
    this.originalForm.reset({ reference: '' });
    this.formulaireOriginalOuvert.set(true);
  }

  protected fermerLiaisonOriginal(): void {
    this.formulaireOriginalOuvert.set(false);
    this.demandeCibleOriginal.set(null);
  }

  protected lierOriginal(): void {
    if (this.originalForm.invalid) {
      this.originalForm.markAllAsTouched();
      return;
    }
    const demande = this.demandeCibleOriginal();
    const reference = this.originalForm.controls.reference.value.trim();
    if (!demande || !reference) return;
    this.actionEnCours.set(true);
    this.workflow
      .lierDocumentOriginal(demande.id, reference)
      .pipe(finalize(() => this.actionEnCours.set(false)))
      .subscribe({
        next: () => {
          this.fermerLiaisonOriginal();
          this.notifs.succes(this.traductions.traduire('scolarite.archive.original-linked'));
          this.chargerDemandes();
        },
        error: (err: HttpErrorResponse) =>
          this.notifs.erreur(messageApi(err, this.traductions.traduire('requests.error.action'))),
      });
  }

  protected ouvrirRejet(demande: DemandeDuplicata): void {
    this.demandeCibleRejet.set(demande);
    this.rejetForm.reset({
      motif: demande.type_demande === 'duplicata_diplome'
        ? 'Diplôme introuvable dans une archive validée.'
        : '',
    });
    this.formulaireRejetOuvert.set(true);
  }

  protected fermerRejet(): void {
    this.formulaireRejetOuvert.set(false);
    this.demandeCibleRejet.set(null);
  }

  protected rejeterDemande(): void {
    if (this.rejetForm.invalid) {
      this.rejetForm.markAllAsTouched();
      return;
    }
    const demande = this.demandeCibleRejet();
    if (!demande) return;
    this.actionEnCours.set(true);
    this.workflow
      .transitionDemande(demande.id, 'rejeter', {
        motif: this.rejetForm.controls.motif.value.trim(),
      })
      .pipe(finalize(() => this.actionEnCours.set(false)))
      .subscribe({
        next: () => {
          this.fermerRejet();
          this.notifs.succes(this.traductions.traduire('requests.reject'));
          this.chargerDemandes();
        },
        error: (err: HttpErrorResponse) => {
          appliquerErreursChamps(err, this.rejetForm.controls);
          this.notifs.erreur(messageApi(err, this.traductions.traduire('requests.error.action')));
        },
      });
  }

  protected demanderComplement(demande: DemandeDuplicata): void {
    this.demandeCibleComplement.set(demande);
    this.complementForm.reset({ motif: '' });
    this.formulaireComplementOuvert.set(true);
  }

  protected fermerComplement(): void {
    this.formulaireComplementOuvert.set(false);
    this.demandeCibleComplement.set(null);
  }

  protected soumettreComplement(): void {
    if (this.complementForm.invalid) {
      this.complementForm.markAllAsTouched();
      return;
    }
    const demande = this.demandeCibleComplement();
    if (!demande) return;
    this.actionEnCours.set(true);
    this.workflow
      .transitionDemande(demande.id, 'demander-complement', { motif: this.complementForm.controls.motif.value.trim() })
      .pipe(finalize(() => this.actionEnCours.set(false)))
      .subscribe({
        next: () => {
          this.fermerComplement();
          this.notifs.succes(this.traductions.traduire('requests.complement-sent'));
          this.chargerDemandes();
        },
        error: (err: HttpErrorResponse) => {
          appliquerErreursChamps(err, this.complementForm.controls);
          this.notifs.erreur(messageApi(err, this.traductions.traduire('requests.error.action')));
        },
      });
  }

  protected selectionnerFichier(event: Event): void {
    this.generationForm.controls.fichier.setValue((event.target as HTMLInputElement).files?.[0] ?? null);
  }

  protected genererOfficiel(): void {
    if (this.generationForm.invalid) {
      this.generationForm.markAllAsTouched();
      return;
    }
    const { demande: id, numero: valeurNumero, fichier } = this.generationForm.getRawValue();
    const numero = valeurNumero.trim();
    if (!id || !numero || !fichier) return;
    this.actionEnCours.set(true);
    this.workflow
      .genererDocument(id, numero, fichier)
      .pipe(finalize(() => this.actionEnCours.set(false)))
      .subscribe({
        next: () => {
          this.notifs.succes(this.traductions.traduire('requests.document-generated'));
          this.formulaireGenerationOuvert.set(false);
          this.generationForm.reset({ demande: null, numero: '', fichier: null });
          this.charger();
        },
        error: (err: HttpErrorResponse) => {
          appliquerErreursChamps(err, {
            demande: this.generationForm.controls.demande,
            numero_officiel: this.generationForm.controls.numero,
            fichier: this.generationForm.controls.fichier,
          });
          this.notifs.erreur(messageApi(err, this.traductions.traduire('requests.error.document')));
        },
      });
  }

  protected telechargerGenere(doc: DocumentGenereItem): void {
    this.http
      .get(`${environment.apiUrl}/documents-generes/${doc.id}/telecharger/`, { responseType: 'blob' })
      .subscribe({
        next: (blob) => {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${doc.numero_officiel || 'document'}.pdf`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        },
        error: (err: HttpErrorResponse) =>
          this.notifs.erreur(messageApi(err, 'Impossible de télécharger le document officiel.')),
      });
  }

  protected peutLivrer(demandeId: number): boolean {
    const dem = this.demandes().find((d) => d.id === demandeId);
    return Boolean(dem && dem.statut === 'acceptee' && dem.document_genere?.signe);
  }

  protected livrerDemande(demandeId: number): void {
    this.actionEnCours.set(true);
    this.workflow
      .transitionDemande(demandeId, 'livrer')
      .pipe(finalize(() => this.actionEnCours.set(false)))
      .subscribe({
        next: () => {
          this.notifs.succes(this.traductions.traduire('scolarite.gen.delivered'));
          this.charger();
        },
        error: (err: HttpErrorResponse) =>
          this.notifs.erreur(messageApi(err, 'Impossible de livrer le document.')),
      });
  }

  protected verifierAuthenticite(): void {
    const code = this.codeQrRecherche().trim();
    if (!code) return;
    this.verificationEnCours.set(true);
    this.erreurVerification.set('');
    this.resultatVerification.set(null);
    this.http
      .get<VerificationResultat>(`${environment.apiUrl}/verification/${encodeURIComponent(code)}/`)
      .pipe(finalize(() => this.verificationEnCours.set(false)))
      .subscribe({
        next: (res) => this.resultatVerification.set(res),
        error: (err: HttpErrorResponse) =>
          this.erreurVerification.set(
            messageApi(err, this.traductions.traduire('scolarite.verify.not-found')),
          ),
      });
  }

  private chargerDossiers(): void {
    this.http
      .get<{ count?: number; results?: unknown[] } | unknown[]>(`${environment.apiUrl}/dossiers/`)
      .subscribe({
        next: (r) => {
          if (Array.isArray(r)) this.dossiersCount.set(r.length);
          else this.dossiersCount.set(r.count ?? r.results?.length ?? 0);
        },
        error: () => { /* handled globally */ },
      });
  }

  private chargerDemandes(): void {
    this.chargementDemandes.set(true);
    this.http
      .get<{ results: DemandeDuplicata[] } | DemandeDuplicata[]>(`${environment.apiUrl}/demandes-duplicata/`)
      .pipe(finalize(() => this.chargementDemandes.set(false)))
      .subscribe({
        next: (r) => {
          const list = Array.isArray(r) ? r : (r.results ?? []);
          this.demandes.set(list);
          if (!this.generationForm.controls.demande.value) {
            const first = list.find((d) => d.statut === 'acceptee' && !d.document_genere);
            if (first) this.generationForm.controls.demande.setValue(first.id);
          }
        },
        error: () => { /* handled globally */ },
      });
  }

  private chargerDocuments(): void {
    this.chargementDocuments.set(true);
    this.http
      .get<{ results: DocumentSummary[] } | DocumentSummary[]>(`${environment.apiUrl}/documents/`)
      .pipe(finalize(() => this.chargementDocuments.set(false)))
      .subscribe({
        next: (r) => {
          if (Array.isArray(r)) this.documents.set(r);
          else this.documents.set((r as { results?: DocumentSummary[] }).results ?? []);
        },
        error: () => { /* handled globally */ },
      });
  }

  private chargerDocumentsGeneres(): void {
    this.http
      .get<{ results?: DocumentGenereItem[] } | DocumentGenereItem[]>(`${environment.apiUrl}/documents-generes/`)
      .subscribe({
        next: (r) => this.documentsGeneres.set(Array.isArray(r) ? r : (r.results ?? [])),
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
