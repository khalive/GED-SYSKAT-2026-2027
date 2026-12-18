import { DatePipe } from '@angular/common';
import { HttpErrorResponse, HttpEventType, HttpResponse } from '@angular/common/http';
import { Component, OnDestroy, inject, signal } from '@angular/core';
import {
  FormControl,
  FormGroup,
  FormRecord,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';

import { AuthService } from '../../../../core/services/auth.service';
import { NotificationService } from '../../../../core/services/notification.service';
import { TraductionService } from '../../../../core/services/traduction.service';
import { appliquerErreursChamps, messageApi } from '../../../../core/utils/http-erreur';
import { FieldErrorComponent } from '../../../../shared/field-error/field-error.component';
import { ModalComponent } from '../../../../shared/modal/modal.component';
import { TraductionPipe } from '../../../../shared/traduction.pipe';
import {
  ChampMetadonnee,
  DocumentDetail,
  PageDocument,
  StatutDocument,
  VersionDocument,
} from '../../models/ged.models';
import { DocumentsService } from '../../services/documents.service';
import { PagesService } from '../../services/pages.service';
import { TypesDocumentsService } from '../../services/types-documents.service';
import { VersionsService } from '../../services/versions.service';

type ValeurMetadonnee = string | number | boolean | null;

@Component({
  selector: 'app-document-detail',
  imports: [DatePipe, ReactiveFormsModule, RouterLink, FieldErrorComponent, ModalComponent, TraductionPipe],
  template: `
    <main class="page">
      <a class="back" routerLink="/documents">← {{ 'document-detail.back' | t }}</a>
      @if (chargement()) {
        <p class="state" aria-live="polite">{{ 'document-detail.loading' | t }}</p>
      } @else if (erreur()) {
        <p class="alert alert-error" role="alert">{{ erreur() | t }}</p>
      } @else if (document()) {
        <header class="heading">
          <div><span class="kicker">{{ document()?.reference }}</span><h1 class="titre">{{ document()?.titre }}</h1>
            <p class="muted">{{ libelleStatut(document()!.statut) }} · {{ document()?.annee_document || ('document-detail.year-unspecified' | t) }}</p></div>
          <div class="actions">
            @if (peutModifier()) {
              <button type="button" class="btn btn-secondary" (click)="ouvrirEdition()">
                {{ 'document-detail.edit-metadata' | t }}
              </button>
            }
            @if (peutRejeter()) {
              <button type="button" class="btn btn-secondary danger" (click)="ouvrirRejet()">
                {{ 'document-detail.reject-document' | t }}
              </button>
            }
            @if (document()?.lot) {
              <a class="btn btn-secondary" routerLink="/numerisation">
                {{ 'document-detail.open-lot-workflow' | t }}
              </a>
            }
            @if (prochainStatut(); as statut) {
              <button type="button" class="btn btn-primary" (click)="changerStatut(statut)">{{ traductions.traduire('document-detail.advance', { status: libelleStatut(statut) }) }}</button>
            }
            @if (peutVerifierIntegrite()) {
              <button type="button" class="btn btn-secondary" (click)="verifierIntegrite()">{{ 'document-detail.verify' | t }}</button>
            }
            @if (peutDesarchiver()) {
              <button type="button" class="btn btn-secondary" (click)="ouvrirDesarchivage()">
                {{ 'document-detail.unarchive' | t }}
              </button>
            }
          </div>
        </header>
        @if (
          document()?.statut === 'en_indexation'
          && !document()?.version_courante
        ) {
          <p class="alert alert-info" role="status">{{ 'document-detail.file-required' | t }}</p>
        }

        <section class="card info">
          <div><span>{{ 'document-detail.type' | t }}</span><strong>{{ document()?.type_document }}</strong></div>
          <div><span>{{ 'document-detail.status' | t }}</span><strong class="chip">{{ libelleStatut(document()!.statut) }}</strong></div>
          <div><span>{{ 'document-detail.classification' | t }}</span><strong>{{ libelleClassification(document()!.classification) }}</strong></div>
          <div><span>{{ 'document-detail.pages' | t }}</span><strong>{{ document()?.nb_pages }}</strong></div>
        </section>

        <section class="card versions">
          <header class="section-heading"><div><h2 class="card-titre">{{ 'document-detail.versions' | t }}</h2><p class="muted">{{ 'document-detail.authenticated-download' | t }}</p></div>
            @if (peutAjouterVersion()) {
              <button type="button" class="btn btn-primary" (click)="ouvrirModalVersion()">
                {{ 'document-detail.upload' | t }}
              </button>
            }
          </header>
          @if (versions().length === 0) { <p class="muted">{{ 'document-detail.no-version' | t }}</p> }
          @for (version of versions(); track version.id) {
            <div class="version-row">
              <span><strong>{{ 'document-detail.version' | t }} {{ version.numero_version }}</strong><small>{{ version.format || ('document-detail.file' | t) }} · {{ version.date_creation | date:'dd/MM/yyyy HH:mm' }}</small></span>
              @if (version.courante) { <span class="chip">{{ 'document-detail.current' | t }}</span> }
              @if (estPdf(version) && peutTelecharger()) {
                <button type="button" class="btn btn-ghost" (click)="apercevoir(version)">
                  {{ (versionApercueId() === version.id ? 'document-detail.close-preview' : 'document-detail.preview') | t }}
                </button>
              }
              @if (peutTelecharger()) {
                <button type="button" class="btn btn-secondary" (click)="telecharger(version)">{{ 'document-detail.download' | t }}</button>
              }
              @if (!version.courante && peutModifier()) { <button type="button" class="btn btn-ghost" (click)="definirCourante(version)">{{ 'document-detail.set-current' | t }}</button> }
              @if (versionApercueId() === version.id && apercuPdf()) {
                <iframe class="pdf-frame" [src]="apercuPdf()" [title]="'document-detail.pdf-title' | t"></iframe>
              }
            </div>
          }
        </section>

        @if (versionCourante()) {
          <section class="card pages">
            <header class="section-heading"><div><h2 class="card-titre">{{ 'document-detail.pages-ocr' | t }}</h2><p class="muted">{{ 'document-detail.ocr-permission' | t }}</p></div></header>
            @if (pages().length === 0) { <p class="muted">{{ 'document-detail.no-ocr-pages' | t }}</p> }
            @else {
              <div class="page-grid">
                <nav class="page-list" [attr.aria-label]="'document-detail.document-pages' | t">
                  @for (page of pages(); track page.id) {
                    <button type="button" [class.active]="pageCourante()?.id === page.id" (click)="choisirPage(page)">{{ 'document-detail.page' | t }} {{ page.numero }}</button>
                  }
                </nav>
                @if (pageCourante(); as page) {
                  <div class="preview">
                    @if (imageUrl()) { <img [src]="imageUrl()" [alt]="traductions.traduire('document-detail.page-image', { page: page.numero })" [style.transform]="'rotate(' + page.rotation + 'deg)'" /> }
                    @else { <p class="muted">{{ 'document-detail.no-image' | t }}</p> }
                    <label class="field"><span>{{ 'document-detail.ocr-text' | t }} · {{ 'document-detail.page' | t }} {{ page.numero }}</span>
                      <textarea [value]="page.texte_ocr" rows="9" readonly></textarea>
                    </label>
                    @if (peutCorrigerOcr()) {
                      <button class="btn btn-secondary" type="button" (click)="ouvrirEditionPage(page)">
                        {{ 'document-detail.edit-ocr' | t }}
                      </button>
                    }
                  </div>
                }
              </div>
            }
          </section>
        }
      }

      <app-modal [open]="editionOuverte()" [title]="'document-detail.edit-metadata' | t"
        (closed)="editionOuverte.set(false)">
        <form [formGroup]="editionForm" (ngSubmit)="enregistrerModifications()" novalidate>
          <label class="field"><span>{{ 'documents.title-column' | t }}</span>
            <input class="sans-icone" formControlName="titre" maxlength="250" />
            <app-field-error [control]="editionForm.controls.titre" />
          </label>
          <label class="field"><span>{{ 'documents.title-ar' | t }}</span>
            <input class="sans-icone" dir="rtl" formControlName="titre_ar" maxlength="250" />
            <app-field-error [control]="editionForm.controls.titre_ar" />
          </label>
          <label class="field"><span>{{ 'documents.language' | t }}</span>
            <select formControlName="langue">
              <option value="fr">{{ 'language.fr' | t }}</option>
              <option value="ar">{{ 'language.ar' | t }}</option>
              <option value="fr-ar">{{ 'documents.bilingual' | t }}</option>
            </select>
          </label>
          <label class="field"><span>{{ 'documents.document-year' | t }}</span>
            <input class="sans-icone" type="number" formControlName="annee_document" />
            <app-field-error [control]="editionForm.controls.annee_document" />
          </label>
          <label class="field"><span>{{ 'documents.classification' | t }}</span>
            <select formControlName="classification">
              <option value="public">{{ 'documents.public' | t }}</option>
              <option value="interne">{{ 'documents.internal' | t }}</option>
              <option value="confidentiel">{{ 'documents.confidential' | t }}</option>
            </select>
          </label>
          @if (champsEdition().length > 0) {
            <fieldset class="metadata" formGroupName="metadonnees">
              <legend>{{ 'documents.metadata-fields' | t }}</legend>
              <div class="grid">
                @for (champ of champsEdition(); track champ.nom) {
                  <label class="field">
                    <span>{{ champ.nom }} @if (champ.obligatoire) { <b>*</b> }</span>
                    @if (champ.type_champ === 'booleen') {
                      <input type="checkbox" [formControlName]="champ.nom" />
                    } @else {
                      <input class="sans-icone" [type]="typeInput(champ)" [formControlName]="champ.nom" />
                    }
                    <app-field-error [control]="controleMetadonnee(champ.nom)" />
                  </label>
                }
              </div>
            </fieldset>
          }
          <div class="actions">
            <button type="button" class="btn btn-secondary" (click)="editionOuverte.set(false)">
              {{ 'modal.cancel' | t }}
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="editionForm.invalid || sauvegardeEdition()">
              {{ 'document-detail.save-metadata' | t }}
            </button>
          </div>
        </form>
      </app-modal>

      <app-modal [open]="rejetOuvert()" [title]="'document-detail.reject-document' | t"
        (closed)="rejetOuvert.set(false)">
        <form [formGroup]="rejetForm" (ngSubmit)="rejeter()" novalidate>
          <label class="field"><span>{{ 'document-detail.reject-reason' | t }}</span>
            <textarea formControlName="motif" rows="4" maxlength="1000"></textarea>
            <app-field-error [control]="rejetForm.controls.motif" />
          </label>
          <div class="actions">
            <button type="button" class="btn btn-secondary" (click)="rejetOuvert.set(false)">
              {{ 'modal.cancel' | t }}
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="rejetForm.invalid || sauvegardeRejet()">
              {{ 'document-detail.confirm-reject' | t }}
            </button>
          </div>
        </form>
      </app-modal>

      <app-modal [open]="desarchivageOuvert()" [title]="'document-detail.unarchive' | t"
        (closed)="desarchivageOuvert.set(false)">
        <form [formGroup]="desarchivageForm" (ngSubmit)="desarchiver()" novalidate>
          <label class="field"><span>{{ 'document-detail.unarchive-reason' | t }}</span>
            <textarea formControlName="motif" rows="4" maxlength="1000"></textarea>
            <app-field-error [control]="desarchivageForm.controls.motif" />
          </label>
          <p class="muted">{{ 'document-detail.unarchive-help' | t }}</p>
          <div class="actions">
            <button type="button" class="btn btn-secondary" [disabled]="sauvegardeDesarchivage()" (click)="desarchivageOuvert.set(false)">
              {{ 'modal.cancel' | t }}
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="desarchivageForm.invalid || sauvegardeDesarchivage()">
              {{ 'document-detail.confirm-unarchive' | t }}
            </button>
          </div>
        </form>
      </app-modal>

      <app-modal [open]="formulaireVersionOuvert()" [title]="'document-detail.upload' | t"
        (closed)="fermerModalVersion()">
        <form [formGroup]="versionForm" (ngSubmit)="televerser()" novalidate>
          <label class="field"><span>{{ 'document-detail.choose-file' | t }}</span>
            <input class="sans-icone" type="file" accept=".pdf,.tif,.tiff,.jpg,.jpeg,.png" (change)="choisirFichier($event)" />
            <app-field-error [control]="versionForm.controls.fichier" />
          </label>
          <label class="field"><span>{{ 'document-detail.optional-comment' | t }}</span>
            <input class="sans-icone" type="text" formControlName="commentaire" [placeholder]="'placeholder.version-note' | t" />
            <app-field-error [control]="versionForm.controls.commentaire" />
          </label>
          @if (progression() !== null) {
            <div class="progress" role="progressbar" [attr.aria-valuenow]="progression()" aria-valuemin="0" aria-valuemax="100">
              <span [style.width.%]="progression()"></span><small>{{ progression() }} %</small>
            </div>
          }
          <div class="actions">
            <button type="button" class="btn btn-secondary" [disabled]="progression() !== null" (click)="fermerModalVersion()">
              {{ 'modal.cancel' | t }}
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="versionForm.invalid || progression() !== null">
              {{ 'document-detail.upload' | t }}
            </button>
          </div>
        </form>
      </app-modal>

      <app-modal [open]="editionPageOuverte()" [title]="'document-detail.pages-ocr' | t"
        (closed)="editionPageOuverte.set(false)">
        <form [formGroup]="editionPageForm" (ngSubmit)="sauvegarderOcr()" novalidate>
          <label class="field"><span>{{ 'document-detail.ocr-text' | t }}</span>
            <textarea formControlName="texte_ocr" rows="9" [placeholder]="'placeholder.ocr-text' | t"></textarea>
            <app-field-error [control]="editionPageForm.controls.texte_ocr" />
          </label>
          <label class="field"><span>{{ 'document-detail.rotation' | t }}</span>
            <select formControlName="rotation">
              <option [ngValue]="0">0°</option><option [ngValue]="90">90°</option>
              <option [ngValue]="180">180°</option><option [ngValue]="270">270°</option>
            </select>
            <app-field-error [control]="editionPageForm.controls.rotation" />
          </label>
          <div class="actions">
            <button type="button" class="btn btn-secondary" [disabled]="sauvegardeOcr()" (click)="editionPageOuverte.set(false)">
              {{ 'modal.cancel' | t }}
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="editionPageForm.invalid || sauvegardeOcr()">
              {{ 'document-detail.save-ocr' | t }}
            </button>
          </div>
        </form>
      </app-modal>
    </main>
  `,
  styles: `
    :host { display:block; }
    .page { max-width:1440px; padding:2rem clamp(1rem,3vw,2.5rem); }
    .back { display:inline-block; margin-bottom:1rem; }
    .heading,.section-heading { display:flex; align-items:center; justify-content:space-between; gap:1rem; }
    .kicker { color:var(--brand); font-size:.78rem; font-weight:700; letter-spacing:.08em; text-transform:uppercase; }
    .actions { display:flex; align-items:end; flex-wrap:wrap; gap:.6rem; }
    .info { display:grid; grid-template-columns:repeat(4,1fr); gap:1rem; margin-bottom:1rem; }
    .metadata { margin:1rem 0; padding:1rem; border:1px solid var(--border); border-radius:var(--r-sm); }
    .metadata legend { padding:0 .4rem; font-weight:700; }
    .metadata .grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:0 1rem; }
    .info div,.version-row > span:first-child { display:grid; gap:.2rem; }
    .info span,.version-row small { color:var(--muted); font-size:.78rem; }
    .versions,.pages { margin-top:1rem; }
    .version-row { display:flex; flex-wrap:wrap; align-items:center; gap:.7rem; padding:.75rem 0; border-top:1px solid var(--border); }
    textarea { width:100%; padding:.75rem; border:1px solid var(--border); border-radius:var(--r-sm); background:var(--surface); color:var(--text); font:inherit; }
    .version-row > span:first-child { flex:1; }
    .pdf-frame { flex-basis:100%; width:100%; height:38rem; border:1px solid var(--border); border-radius:var(--r-sm); }
    .progress { position:relative; height:1.6rem; margin:.8rem 0; overflow:hidden; border-radius:99px; background:var(--surface-2); }
    .progress span { display:block; height:100%; background:var(--brand-soft); }
    .progress small { position:absolute; inset:0; display:grid; place-items:center; }
    .page-grid { display:grid; grid-template-columns:100px minmax(0,1fr); gap:1rem; margin-top:1rem; }
    .page-list { display:grid; align-content:start; gap:.4rem; }
    .page-list button { padding:.55rem; border:1px solid var(--border); border-radius:8px; background:var(--surface); color:var(--text); cursor:pointer; }
    .page-list button.active { border-color:var(--brand); color:var(--brand); }
    .preview img { display:block; max-width:100%; max-height:34rem; margin:0 auto 1rem; object-fit:contain; }
    textarea { width:100%; padding:.75rem; border:1px solid var(--border); border-radius:var(--r-sm); background:var(--surface); color:var(--text); font:inherit; }
    .rotation { margin:0; }
    .rotation select { padding:.5rem; border:1px solid var(--border); border-radius:8px; background:var(--surface); color:var(--text); }
    .state { display:grid; min-height:12rem; place-items:center; color:var(--muted); }
    @media(max-width:850px) { .heading,.section-heading { align-items:flex-start; flex-direction:column; } .info { grid-template-columns:repeat(2,1fr); } .page-grid { grid-template-columns:1fr; } .page-list { display:flex; overflow:auto; } .page-list button { min-width:5rem; } }
    @media(max-width:600px) { .metadata .grid { grid-template-columns:1fr; } }
    @media(max-width:520px) { .info { grid-template-columns:1fr 1fr; } }
  `,
})
export class DocumentDetailComponent implements OnDestroy {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly documentsService = inject(DocumentsService);
  private readonly typesDocumentsService = inject(TypesDocumentsService);
  private readonly versionsService = inject(VersionsService);
  private readonly pagesService = inject(PagesService);
  private readonly notifications = inject(NotificationService);
  private readonly auth = inject(AuthService);
  protected readonly traductions = inject(TraductionService);
  private readonly documentId = Number(this.route.snapshot.paramMap.get('id'));
  private pdfPreviewRawUrl: string | null = null;

  protected readonly document = signal<DocumentDetail | null>(null);
  protected readonly versions = signal<VersionDocument[]>([]);
  protected readonly pages = signal<PageDocument[]>([]);
  protected readonly pageCourante = signal<PageDocument | null>(null);
  protected readonly imageUrl = signal<string | null>(null);
  protected readonly apercuPdf = signal<SafeResourceUrl | null>(null);
  protected readonly versionApercueId = signal<number | null>(null);
  protected readonly chargement = signal(true);
  protected readonly sauvegardeOcr = signal(false);
  protected readonly progression = signal<number | null>(null);
  protected readonly formulaireVersionOuvert = signal(false);
  protected readonly rejetOuvert = signal(false);
  protected readonly sauvegardeRejet = signal(false);
  protected readonly desarchivageOuvert = signal(false);
  protected readonly sauvegardeDesarchivage = signal(false);
  protected readonly editionOuverte = signal(false);
  protected readonly champsEdition = signal<ChampMetadonnee[]>([]);
  protected readonly sauvegardeEdition = signal(false);
  protected readonly editionPageOuverte = signal(false);
  protected readonly erreur = signal('');
  protected readonly versionForm = this.fb.group({
    fichier: this.fb.control<File | null>(null, Validators.required),
    commentaire: [''],
  });
  protected readonly editionPageForm = this.fb.group({
    texte_ocr: [''],
    rotation: [0, Validators.required],
  });
  protected readonly editionForm = new FormGroup({
    titre: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(250)],
    }),
    titre_ar: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(250)],
    }),
    langue: new FormControl<DocumentDetail['langue']>('fr', { nonNullable: true }),
    annee_document: new FormControl<number | null>(null, [
      Validators.min(0),
      Validators.max(32767),
    ]),
    classification: new FormControl<DocumentDetail['classification']>('interne', {
      nonNullable: true,
    }),
    metadonnees: new FormRecord<FormControl<ValeurMetadonnee>>({}),
  });
  protected readonly rejetForm = this.fb.group({
    motif: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(1000)]],
  });
  protected readonly desarchivageForm = this.fb.group({
    motif: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(1000)]],
  });

  constructor() {
    this.charger();
  }

  protected peutModifier(): boolean {
    const document = this.document();
    if (!document || !this.auth.hasPermission('document.modifier')) return false;
    const verrouille = [
      'en_controle',
      'valide',
      'rejete',
      'archive',
      'a_eliminer',
      'elimine',
    ].includes(document.statut);
    return !verrouille || this.auth.hasPermission('document.valider');
  }

  protected peutCorrigerOcr(): boolean {
    return this.auth.hasPermission('ocr.corriger');
  }

  protected peutAjouterVersion(): boolean {
    return this.peutModifier();
  }

  protected peutTelecharger(): boolean {
    return this.auth.hasPermission('document.telecharger');
  }

  protected peutUtiliserWorkflowLot2(): boolean {
    const user = this.auth.user();
    return Boolean(
      user
      && ['operateur', 'controleur', 'archiviste'].includes(user.type_utilisateur)
      && !user.roles.some((role) => role.code === 'administrateur'),
    );
  }

  protected peutVerifierIntegrite(): boolean {
    return this.peutUtiliserWorkflowLot2() && this.auth.hasPermission('document.consulter');
  }

  protected peutDesarchiver(): boolean {
    return this.peutUtiliserWorkflowLot2()
      && this.document()?.statut === 'archive'
      && this.auth.hasPermission('documents.classer');
  }

  protected peutRejeter(): boolean {
    const document = this.document();
    return Boolean(
      this.peutUtiliserWorkflowLot2()
      &&
      document
      && document.lot === null
      && document.statut === 'en_controle'
      && document.cree_par !== this.auth.user()?.id
      && this.auth.hasPermission('document.valider'),
    );
  }

  protected versionCourante(): VersionDocument | null {
    return this.document()?.version_courante ?? null;
  }

  protected prochainStatut(): StatutDocument | null {
    const document = this.document();
    if (!document || !this.peutUtiliserWorkflowLot2()) return null;
    const prochaine: Partial<Record<StatutDocument, StatutDocument>> = {
      brouillon: 'en_indexation',
      en_indexation: 'en_controle',
      en_controle: 'valide',
      valide: 'archive',
    };
    const cible = prochaine[document.statut] ?? null;
    if (!cible) return null;
    if (
      document.lot !== null
      && (cible === 'valide' || cible === 'archive')
    ) return null;
    if (cible === 'en_controle' && !document.version_courante) return null;
    if (cible === 'valide') {
      if (!this.auth.hasPermission('document.valider')) return null;
      if (cible === 'valide' && document.cree_par === this.auth.user()?.id) return null;
    } else if (cible === 'archive') {
      if (!this.auth.hasPermission('documents.classer')) return null;
    } else if (!this.auth.hasPermission('document.modifier')) {
      return null;
    }
    return cible;
  }

  protected libelleStatut(statut: StatutDocument): string {
    const libelles: Record<StatutDocument, string> = {
      brouillon: 'Brouillon',
      en_indexation: 'En indexation',
      en_controle: 'En contrôle',
      valide: 'Validé',
      rejete: 'Rejeté',
      archive: 'Archivé',
      a_eliminer: 'À éliminer',
      elimine: 'Éliminé',
    };
    if (statut === 'rejete') return this.traductions.traduire('doc.status.rejete');
    return this.traductions.traduireTexte(libelles[statut]);
  }

  protected libelleClassification(classification: DocumentDetail['classification']): string {
    const cles = { public: 'documents.public', interne: 'documents.internal', confidentiel: 'documents.confidential' };
    return this.traductions.traduire(cles[classification]);
  }

  protected lireValeur(event: Event): string {
    return event.target instanceof HTMLInputElement ? event.target.value : '';
  }

  protected ouvrirEdition(): void {
    const document = this.document();
    if (!document || !this.peutModifier()) return;
    this.typesDocumentsService.obtenir(document.type_document).subscribe({
      next: (type) => {
        const controleurs = this.editionForm.controls.metadonnees;
        for (const nom of Object.keys(controleurs.controls)) {
          controleurs.removeControl(nom);
        }
        const nomsConnus = new Set(type.champs.map((champ) => champ.nom));
        const anciensChamps = Object.entries(document.metadonnees)
          .filter(([nom]) => !nomsConnus.has(nom))
          .map(([nom, valeur], index): ChampMetadonnee => ({
            id: -(index + 1),
            nom,
            type_champ: typeof valeur === 'boolean'
              ? 'booleen'
              : typeof valeur === 'number'
                ? 'nombre'
                : 'texte',
            obligatoire: false,
          }));
        const champs = [...type.champs, ...anciensChamps];
        const valeurs: Record<string, ValeurMetadonnee> = {};
        for (const champ of champs) {
          const valeur = Object.prototype.hasOwnProperty.call(
            document.metadonnees,
            champ.nom,
          )
            ? document.metadonnees[champ.nom]
            : champ.type_champ === 'booleen'
              ? false
              : champ.type_champ === 'nombre' || champ.type_champ === 'date'
                ? null
                : '';
          valeurs[champ.nom] = valeur;
          controleurs.addControl(
            champ.nom,
            new FormControl<ValeurMetadonnee>(
              valeur,
              champ.obligatoire && champ.type_champ !== 'booleen'
                ? Validators.required
                : [],
            ),
          );
        }
        this.champsEdition.set(champs);
        this.editionForm.setValue({
          titre: document.titre,
          titre_ar: document.titre_ar,
          langue: document.langue,
          annee_document: document.annee_document,
          classification: document.classification,
          metadonnees: valeurs,
        });
        this.editionOuverte.set(true);
      },
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(
          messageApi(err, 'Impossible de charger les champs du type de document.'),
        ),
    });
  }

  protected typeInput(champ: ChampMetadonnee): string {
    return champ.type_champ === 'nombre'
      ? 'number'
      : champ.type_champ === 'date'
        ? 'date'
        : 'text';
  }

  protected controleMetadonnee(nom: string): FormControl<ValeurMetadonnee> | null {
    return this.editionForm.controls.metadonnees.controls[nom] ?? null;
  }

  protected enregistrerModifications(): void {
    const document = this.document();
    if (!document || this.editionForm.invalid || this.sauvegardeEdition()) {
      this.editionForm.markAllAsTouched();
      return;
    }
    const metadonnees: DocumentDetail['metadonnees'] = {};
    for (const [nom, valeur] of Object.entries(
      this.editionForm.controls.metadonnees.getRawValue(),
    )) {
      if (
        (valeur !== null && valeur !== '')
        || Object.prototype.hasOwnProperty.call(document.metadonnees, nom)
      ) {
        metadonnees[nom] = valeur;
      }
    }
    const values = this.editionForm.getRawValue();
    this.sauvegardeEdition.set(true);
    this.documentsService.modifier(document.id, {
      titre: values.titre.trim(),
      titre_ar: values.titre_ar.trim(),
      langue: values.langue,
      annee_document: values.annee_document,
      classification: values.classification,
      metadonnees,
    }).subscribe({
      next: (miseAJour) => {
        this.document.set(miseAJour);
        this.sauvegardeEdition.set(false);
        this.editionOuverte.set(false);
        this.notifications.succes(
          this.traductions.traduire('document-detail.metadata-saved'),
        );
      },
      error: (err: HttpErrorResponse) => {
        this.sauvegardeEdition.set(false);
        this.notifications.erreur(
          messageApi(err, 'Impossible de modifier la fiche documentaire.'),
        );
      },
    });
  }

  protected choisirFichier(event: Event): void {
    const input = event.target;
    this.versionForm.controls.fichier.setValue(
      input instanceof HTMLInputElement ? input.files?.[0] ?? null : null,
    );
    this.versionForm.controls.fichier.markAsTouched();
  }

  protected changerStatut(statut: StatutDocument): void {
    if (!this.peutUtiliserWorkflowLot2()) return;
    this.documentsService.changerStatut(this.documentId, statut).subscribe({
      next: (document) => {
        this.document.set(document);
        this.notifications.succes(this.traductions.traduire('document-detail.status-changed', {
          status: this.libelleStatut(statut),
        }));
      },
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de changer le statut.')),
    });
  }

  protected ouvrirRejet(): void {
    if (!this.peutRejeter()) return;
    this.rejetForm.reset({ motif: '' });
    this.rejetOuvert.set(true);
  }

  protected rejeter(): void {
    if (!this.peutRejeter() || this.rejetForm.invalid || this.sauvegardeRejet()) {
      this.rejetForm.markAllAsTouched();
      return;
    }
    this.sauvegardeRejet.set(true);
    this.documentsService.rejeter(
      this.documentId,
      this.rejetForm.controls.motif.value.trim(),
    ).subscribe({
      next: (document) => {
        this.document.set(document);
        this.sauvegardeRejet.set(false);
        this.rejetOuvert.set(false);
        this.notifications.succes(
          this.traductions.traduire('document-detail.rejected'),
        );
      },
      error: (err: HttpErrorResponse) => {
        this.sauvegardeRejet.set(false);
        appliquerErreursChamps(err, this.rejetForm.controls);
        this.notifications.erreur(
          messageApi(err, 'Impossible de renvoyer cette fiche en correction.'),
        );
      },
    });
  }

  protected ouvrirDesarchivage(): void {
    if (!this.peutDesarchiver()) return;
    this.desarchivageForm.reset({ motif: '' });
    this.desarchivageOuvert.set(true);
  }

  protected desarchiver(): void {
    if (
      !this.peutDesarchiver()
      || this.desarchivageForm.invalid
      || this.sauvegardeDesarchivage()
    ) {
      this.desarchivageForm.markAllAsTouched();
      return;
    }
    this.sauvegardeDesarchivage.set(true);
    this.documentsService.desarchiver(
      this.documentId,
      this.desarchivageForm.controls.motif.value.trim(),
    ).subscribe({
      next: (document) => {
        this.document.set(document);
        this.sauvegardeDesarchivage.set(false);
        this.desarchivageOuvert.set(false);
        this.notifications.succes(
          this.traductions.traduire('document-detail.unarchived'),
        );
      },
      error: (err: HttpErrorResponse) => {
        this.sauvegardeDesarchivage.set(false);
        appliquerErreursChamps(err, this.desarchivageForm.controls);
        this.notifications.erreur(
          messageApi(err, 'Impossible de désarchiver ce document.'),
        );
      },
    });
  }

  protected verifierIntegrite(): void {
    if (!this.peutVerifierIntegrite()) return;
    this.documentsService.verifierIntegrite(this.documentId).subscribe({
      next: (resultat) =>
        this.notifications[resultat.integre ? 'succes' : 'avertissement'](
          this.traductions.traduire(resultat.integre ? 'document-detail.integrity-ok' : 'document-detail.integrity-warning'),
        ),
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de vérifier l’intégrité.')),
    });
  }

  protected ouvrirModalVersion(): void {
    this.versionForm.reset({ fichier: null, commentaire: '' });
    this.versionForm.controls.fichier.markAsTouched();
    this.formulaireVersionOuvert.set(true);
  }

  protected fermerModalVersion(): void {
    if (this.progression() !== null) return;
    this.formulaireVersionOuvert.set(false);
    this.versionForm.reset({ fichier: null, commentaire: '' });
  }

  protected televerser(): void {
    if (this.versionForm.invalid) {
      this.versionForm.markAllAsTouched();
      return;
    }
    const { fichier, commentaire } = this.versionForm.getRawValue();
    if (!fichier) return;
    this.progression.set(0);
    this.versionsService.creer(this.documentId, fichier, commentaire).subscribe({
      next: (event) => {
        if (event.type === HttpEventType.UploadProgress && event.total) {
          this.progression.set(Math.round((event.loaded / event.total) * 100));
        } else if (event instanceof HttpResponse) {
          this.notifications.succes(this.traductions.traduire('document-detail.uploaded'));
          this.progression.set(null);
          this.fermerModalVersion();
          this.chargerVersions();
          this.charger();
        }
      },
      error: (err: HttpErrorResponse) => {
        this.progression.set(null);
        appliquerErreursChamps(err, this.versionForm.controls);
        this.notifications.erreur(messageApi(err, 'Impossible de téléverser le fichier.'));
      },
    });
  }

  protected telecharger(version: VersionDocument): void {
    this.versionsService.telecharger(version.id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const lien = document.createElement('a');
        lien.href = url;
        lien.download = `${this.document()?.reference}-v${version.numero_version}.${version.format || 'bin'}`;
        lien.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de télécharger cette version.')),
    });
  }

  protected estPdf(version: VersionDocument): boolean {
    return version.format.toLowerCase() === 'pdf' || version.pdf_a;
  }

  protected apercevoir(version: VersionDocument): void {
    if (this.versionApercueId() === version.id) {
      this.fermerApercu();
      return;
    }
    this.fermerApercu();
    this.versionsService.telecharger(version.id).subscribe({
      next: (fichier) => {
        const url = URL.createObjectURL(new Blob([fichier], { type: 'application/pdf' }));
        this.pdfPreviewRawUrl = url;
        this.apercuPdf.set(this.sanitizer.bypassSecurityTrustResourceUrl(url));
        this.versionApercueId.set(version.id);
      },
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de charger l’aperçu PDF.')),
    });
  }

  protected definirCourante(version: VersionDocument): void {
    this.versionsService.definirCourante(version.id).subscribe({
      next: () => {
        this.notifications.succes(this.traductions.traduire('document-detail.current-updated'));
        this.charger();
        this.chargerVersions();
      },
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de définir cette version comme courante.')),
    });
  }

  protected choisirPage(page: PageDocument): void {
    this.pageCourante.set(page);
    if (this.imageUrl()) URL.revokeObjectURL(this.imageUrl()!);
    this.imageUrl.set(null);
    this.pagesService.image(page.id).subscribe({
      next: (blob) => {
        if (this.pageCourante()?.id === page.id) {
          this.imageUrl.set(URL.createObjectURL(blob));
        }
      },
      error: (err: HttpErrorResponse) => {
        if (err.status !== 404) {
          this.notifications.erreur(messageApi(err, 'Impossible de charger l’image de la page.'));
        }
      },
    });
  }

  protected ouvrirEditionPage(page: PageDocument): void {
    this.editionPageForm.setValue({ texte_ocr: page.texte_ocr, rotation: page.rotation });
    this.editionPageOuverte.set(true);
  }

  protected sauvegarderOcr(): void {
    const page = this.pageCourante();
    if (this.editionPageForm.invalid || !page) {
      this.editionPageForm.markAllAsTouched();
      return;
    }
    this.sauvegardeOcr.set(true);
    this.pagesService.modifier(page.id, this.editionPageForm.getRawValue()).subscribe({
      next: (miseAJour) => {
        this.sauvegardeOcr.set(false);
        this.pages.update((items) => items.map((item) => item.id === miseAJour.id ? miseAJour : item));
        this.pageCourante.set(miseAJour);
        this.editionPageOuverte.set(false);
        this.notifications.succes(this.traductions.traduire('document-detail.ocr-saved'));
      },
      error: (err: HttpErrorResponse) => {
        this.sauvegardeOcr.set(false);
        appliquerErreursChamps(err, this.editionPageForm.controls);
        this.notifications.erreur(messageApi(err, 'Impossible d’enregistrer le texte OCR.'));
      },
    });
  }

  ngOnDestroy(): void {
    if (this.imageUrl()) URL.revokeObjectURL(this.imageUrl()!);
    this.fermerApercu();
  }

  private fermerApercu(): void {
    if (this.pdfPreviewRawUrl) URL.revokeObjectURL(this.pdfPreviewRawUrl);
    this.pdfPreviewRawUrl = null;
    this.apercuPdf.set(null);
    this.versionApercueId.set(null);
  }

  private charger(): void {
    this.chargement.set(true);
    this.documentsService.obtenir(this.documentId).subscribe({
      next: (document) => {
        this.document.set(document);
        this.chargement.set(false);
        this.chargerVersions();
        if (document.version_courante) this.chargerPages(document.version_courante.id);
      },
      error: (err: HttpErrorResponse) => {
        this.chargement.set(false);
        this.erreur.set(messageApi(err, 'Impossible de charger cette fiche documentaire.'));
      },
    });
  }

  private chargerVersions(): void {
    this.versionsService.lister(this.documentId).subscribe({
      next: (resultat) => this.versions.set(resultat.results),
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de charger les versions.')),
    });
  }

  private chargerPages(versionId: number): void {
    this.pagesService.lister(versionId).subscribe({
      next: (resultat) => {
        this.pages.set(resultat.results);
        const premiere = resultat.results[0] ?? null;
        if (premiere) this.choisirPage(premiere);
        else {
          this.pageCourante.set(null);
          if (this.imageUrl()) URL.revokeObjectURL(this.imageUrl()!);
          this.imageUrl.set(null);
        }
      },
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de charger les pages OCR.')),
    });
  }
}
