import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { Component, effect, inject, signal } from '@angular/core';
import {
  FormControl,
  FormGroup,
  FormRecord,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';

import { AuthService } from '../../../../core/services/auth.service';
import { NotificationService } from '../../../../core/services/notification.service';
import { appliquerErreursChamps, messageApi } from '../../../../core/utils/http-erreur';
import { FieldErrorComponent } from '../../../../shared/field-error/field-error.component';
import { ModalComponent } from '../../../../shared/modal/modal.component';
import { TraductionPipe } from '../../../../shared/traduction.pipe';
import {
  ChampMetadonnee,
  DocumentListe,
  DocumentWrite,
  Dossier,
  PageResultat,
  TypeDocumentListe,
} from '../../models/ged.models';
import { DocumentsService } from '../../services/documents.service';
import { DossiersService } from '../../services/dossiers.service';
import { TypesDocumentsService } from '../../services/types-documents.service';
import { VersionsService } from '../../services/versions.service';

type ValeurMetadonnee = string | number | boolean | null;

@Component({
  selector: 'app-documents',
  imports: [ReactiveFormsModule, RouterLink, ModalComponent, FieldErrorComponent, TraductionPipe],
  template: `
    <main class="page">
      <header class="heading">
        <div>
          <span class="kicker">{{ 'documents.kicker' | t }}</span>
          <h1 class="titre">{{ 'documents.title' | t }}</h1>
          <p class="sous-titre">{{ 'documents.description' | t }}</p>
        </div>
        @if (peutCreer()) {
          <button type="button" class="btn btn-primary" (click)="ouvrirCreation()">
            {{ (formulaireOuvert() ? 'documents.close-form' : 'documents.create-sheet') | t }}
          </button>
        }
      </header>

      @if (peutConsulter()) {
        <section class="card filters">
          <label class="field"><span>{{ 'documents.search' | t }}</span>
            <input class="sans-icone" type="search" [value]="recherche()" [placeholder]="'placeholder.search-doc' | t"
                   (input)="recherche.set(lireValeur($event)); page.set(1)" />
          </label>
          <label class="field"><span>{{ 'documents.type' | t }}</span><select [value]="filtreType()" (change)="filtreType.set(lireValeur($event))">
            <option value="">{{ 'documents.all' | t }}</option>@for (type of types(); track type.id) { <option [value]="type.id">{{ type.libelle }}</option> }
          </select></label>
          <label class="field"><span>{{ 'documents.folder' | t }}</span><select [value]="filtreDossier()" (change)="filtreDossier.set(lireValeur($event))">
            <option value="">{{ 'documents.all' | t }}</option>@for (dossier of dossiers(); track dossier.id) { <option [value]="dossier.id">{{ dossier.cote }}</option> }
          </select></label>
          <label class="field"><span>{{ 'documents.status' | t }}</span><select [value]="filtreStatut()" (change)="filtreStatut.set(lireValeur($event))">
            <option value="">{{ 'documents.all' | t }}</option><option value="brouillon">{{ 'documents.status.draft' | t }}</option><option value="en_indexation">{{ 'documents.status.indexing' | t }}</option><option value="en_controle">{{ 'documents.status.review' | t }}</option><option value="valide">{{ 'documents.status.valid' | t }}</option><option value="rejete">{{ 'documents.status.rejected' | t }}</option><option value="archive">{{ 'documents.status.archived' | t }}</option>
          </select></label>
          <label class="field"><span>{{ 'documents.classification' | t }}</span><select [value]="filtreClassification()" (change)="filtreClassification.set(lireValeur($event))">
            <option value="">{{ 'documents.all-f' | t }}</option><option value="public">{{ 'documents.public' | t }}</option><option value="interne">{{ 'documents.internal' | t }}</option><option value="confidentiel">{{ 'documents.confidential' | t }}</option>
          </select></label>
          <label class="field"><span>{{ 'documents.year' | t }}</span><input class="sans-icone" type="number" [placeholder]="'placeholder.year' | t" [value]="filtreAnnee()" (input)="filtreAnnee.set(lireValeur($event))" /></label>
          <button class="btn btn-secondary filter-apply" type="button" (click)="appliquerFiltres()">{{ 'documents.apply' | t }}</button>
        </section>

        @if (chargement()) {
          <p class="state" aria-live="polite">{{ 'documents.loading' | t }}</p>
        } @else if (erreur()) {
          <p class="alert alert-error" role="alert">{{ erreur() | t }}</p>
        } @else if (documents().length === 0) {
          <section class="card state"><strong>{{ 'documents.empty' | t }}</strong><span>{{ 'documents.confidential-hint' | t }}</span></section>
        } @else {
          <section class="card table-wrap">
            <table class="data-table">
              <thead><tr><th scope="col">{{ 'documents.reference' | t }}</th><th scope="col">{{ 'documents.title-column' | t }}</th><th scope="col">{{ 'documents.type' | t }}</th><th scope="col">{{ 'documents.folder' | t }}</th><th scope="col">{{ 'documents.year-column' | t }}</th><th scope="col">{{ 'documents.status' | t }}</th><th scope="col">{{ 'documents.actions' | t }}</th></tr></thead>
              <tbody>
                @for (document of documents(); track document.id) {
                  <tr>
                    <td><code>{{ document.reference }}</code></td><td>{{ document.titre }}</td>
                    <td>{{ document.type_document_libelle }}</td><td>{{ document.dossier_cote || '—' }}</td>
                    <td>{{ document.annee_document || '—' }}</td><td><span class="chip">{{ libelleStatut(document.statut) | t }}</span></td>
                    <td><a class="btn btn-secondary" [routerLink]="['/documents', document.id]">{{ 'documents.open' | t }}</a></td>
                  </tr>
                }
              </tbody>
            </table>
            <nav class="pagination" [attr.aria-label]="'documents.pagination' | t">
              <button type="button" class="btn btn-secondary" [disabled]="page() <= 1" (click)="changerPage(page() - 1)">{{ 'documents.previous' | t }}</button>
              <span>{{ 'documents.page' | t }} {{ page() }}</span>
              <button type="button" class="btn btn-secondary" [disabled]="!pageSuivante()" (click)="changerPage(page() + 1)">{{ 'documents.next' | t }}</button>
            </nav>
          </section>
        }
      }

      <app-modal
        [open]="formulaireOuvert() && peutCreer()"
        [title]="'documents.new-sheet' | t"
        [subtitle]="'documents.metadata-help' | t"
        size="lg"
        (closed)="fermerCreation()">
          @if (chargementTypes()) {
            <p class="alert alert-info" role="status">{{ 'documents.loading-types' | t }}</p>
          } @else if (types().length === 0) {
            <p class="alert alert-info" role="status">{{ 'documents.no-type' | t }}</p>
          }
          <form [formGroup]="form" (ngSubmit)="creer()" novalidate>
              <div class="grid">
                <label class="field"><span>{{ 'documents.reference' | t }}</span><input class="sans-icone" formControlName="reference" maxlength="60" [placeholder]="'placeholder.doc-ref' | t" /><app-field-error [control]="form.controls.reference" /></label>
                <label class="field"><span>{{ 'documents.title-column' | t }}</span><input class="sans-icone" formControlName="titre" maxlength="250" [placeholder]="'placeholder.doc-title' | t" /><app-field-error [control]="form.controls.titre" /></label>
                <label class="field"><span>{{ 'documents.title-ar' | t }}</span><input class="sans-icone" dir="rtl" formControlName="titre_ar" maxlength="250" [placeholder]="'placeholder.doc-title-ar' | t" /><app-field-error [control]="form.controls.titre_ar" /></label>
                <label class="field"><span>{{ 'documents.document-type' | t }}</span>
                  <select formControlName="type_document" (change)="changerType()">
                    <option [ngValue]="null">{{ 'documents.choose-type' | t }}</option>
                    @for (type of types(); track type.id) { <option [ngValue]="type.id">{{ type.libelle }} ({{ type.code }})</option> }
                  </select>
                  <app-field-error [control]="form.controls.type_document" />
                </label>
                <label class="field"><span>{{ 'documents.optional-folder' | t }}</span>
                  <select formControlName="dossier">
                    <option [ngValue]="null">{{ 'documents.no-folder' | t }}</option>
                    @for (dossier of dossiers(); track dossier.id) { <option [ngValue]="dossier.id">{{ dossier.cote }} · {{ dossier.intitule }}</option> }
                  </select>
                </label>
                <label class="field"><span>{{ 'documents.language' | t }}</span>
                  <select formControlName="langue"><option value="fr">{{ 'language.fr' | t }}</option><option value="ar">{{ 'language.ar' | t }}</option><option value="fr-ar">{{ 'documents.bilingual' | t }}</option></select>
                </label>
                <label class="field"><span>{{ 'documents.document-year' | t }}</span><input class="sans-icone" type="number" formControlName="annee_document" [placeholder]="'placeholder.year' | t" /><app-field-error [control]="form.controls.annee_document" /></label>
                <label class="field"><span>{{ 'documents.classification' | t }}</span>
                  <select formControlName="classification"><option value="public">{{ 'documents.public' | t }}</option><option value="interne">{{ 'documents.internal' | t }}</option><option value="confidentiel">{{ 'documents.confidential' | t }}</option></select>
                  <app-field-error [control]="form.controls.classification" />
                </label>
                <label class="field file-field"><span>{{ 'document-detail.file' | t }} (PDF, TIFF, JPG, PNG)</span>
                  <input class="sans-icone" type="file" accept=".pdf,.tif,.tiff,.jpg,.jpeg,.png" (change)="choisirFichier($event)" />
                  @if (fichier(); as f) { <small class="aide-champ">{{ f.name }}</small> }
                </label>
              </div>

              @if (champs().length > 0) {
                <fieldset class="metadata" formGroupName="metadonnees">
                  <legend>{{ 'documents.metadata-fields' | t }}</legend>
                  <div class="grid">
                    @for (champ of champs(); track champ.id) {
                      <label class="field">
                        <span>{{ champ.nom }} @if (champ.obligatoire) { <b [attr.aria-label]="'documents.required' | t">*</b> }</span>
                        @if (champ.type_champ === 'booleen') {
                          <input type="checkbox" [formControlName]="champ.nom" />
                        } @else {
                          <input class="sans-icone" [type]="typeInput(champ)" [formControlName]="champ.nom" [placeholder]="'placeholder.meta-value' | t" />
                        }
                        <app-field-error [control]="champControl(champ.nom)" />
                      </label>
                    }
                  </div>
                </fieldset>
              }
              <div class="actions">
                <button type="button" class="btn btn-secondary" [disabled]="sauvegarde()" (click)="fermerCreation()">{{ 'modal.cancel' | t }}</button>
                <button type="submit" class="btn btn-primary" [disabled]="form.invalid || sauvegarde()">{{ (sauvegarde() ? 'documents.creating' : 'documents.create') | t }}</button>
              </div>
          </form>
      </app-modal>
    </main>
  `,
  styles: `
    :host { display:block; }
    .page { max-width:1440px; padding:2rem clamp(1rem,3vw,2.5rem); }
    .heading { display:flex; align-items:center; justify-content:space-between; gap:1rem; margin-bottom:1rem; }
    .kicker { color:var(--brand); font-size:.78rem; font-weight:700; letter-spacing:.08em; text-transform:uppercase; }
    .filters { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); align-items:end; gap:.2rem 1rem; margin-bottom:1rem; }
    .filters .field { margin:0; }
    .filter-apply { grid-column:1 / -1; justify-self:center; min-width:160px; margin-top:.4rem; }
    code { color:var(--brand); }
    .pagination,.actions { display:flex; justify-content:flex-end; align-items:center; gap:.7rem; margin-top:1rem; }
    .state { display:grid; justify-items:center; gap:.4rem; color:var(--muted); text-align:center; }
    .create-card { margin-top:1.2rem; }
    .grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:0 1rem; }
    .metadata { margin-top:1rem; padding:1rem; border:1px solid var(--border); border-radius:var(--r-sm); }
    .metadata legend { padding:0 .4rem; font-weight:700; }
    @media(max-width:900px) { .filters { grid-template-columns:repeat(2,minmax(0,1fr)); } }
    @media(max-width:720px) { .heading { align-items:flex-start; flex-direction:column; } .grid,.filters { grid-template-columns:1fr; } }
  `,
})
export class DocumentsComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly service = inject(DocumentsService);
  private readonly typesService = inject(TypesDocumentsService);
  private readonly dossiersService = inject(DossiersService);
  private readonly versionsService = inject(VersionsService);
  private readonly notifications = inject(NotificationService);
  private readonly auth = inject(AuthService);

  protected readonly documents = signal<DocumentListe[]>([]);
  protected readonly types = signal<TypeDocumentListe[]>([]);
  protected readonly dossiers = signal<Dossier[]>([]);
  protected readonly champs = signal<ChampMetadonnee[]>([]);
  protected readonly fichier = signal<File | null>(null);
  protected readonly page = signal(1);
  protected readonly pageSuivante = signal(false);
  protected readonly recherche = signal('');
  protected readonly filtreType = signal('');
  protected readonly filtreDossier = signal('');
  protected readonly filtreStatut = signal('');
  protected readonly filtreClassification = signal('');
  protected readonly filtreAnnee = signal('');
  protected readonly chargement = signal(false);
  protected readonly sauvegarde = signal(false);
  protected readonly erreur = signal('');
  protected readonly formulaireOuvert = signal(false);
  protected readonly chargementTypes = signal(false);

  protected readonly peutCreer = () => {
    this.auth.user?.();
    return this.auth.hasPermission('document.creer');
  };
  protected readonly peutConsulter = () => this.auth.hasPermission('document.consulter');
  protected readonly form = new FormGroup({
    reference: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(60)] }),
    titre: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(250)] }),
    titre_ar: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(250)] }),
    type_document: new FormControl<number | null>(null, Validators.required),
    dossier: new FormControl<number | null>(null),
    langue: this.fb.control<'fr' | 'ar' | 'fr-ar'>('fr'),
    annee_document: new FormControl<number | null>(null, [Validators.min(0), Validators.max(32767)]),
    classification: this.fb.control<'public' | 'interne' | 'confidentiel'>('interne'),
    metadonnees: new FormRecord<FormControl<ValeurMetadonnee>>({}),
  });

  constructor() {
    this.chargerInitial();
    if (typeof this.auth.user === 'function') {
      effect(() => {
        if (this.auth.user()) this.chargerInitial();
      });
    }
  }

  private chargerInitial(): void {
    if (this.peutConsulter() && this.documents().length === 0 && !this.chargement()) {
      this.charger();
    }
    if ((this.auth.hasPermission('type_document.consulter') || this.peutCreer()) && this.types().length === 0 && !this.chargementTypes()) {
      this.chargerTypes();
    }
    if (this.auth.hasPermission('dossier.consulter') && this.dossiers().length === 0) {
      this.dossiersService.lister().subscribe({
        next: (resultat) => this.dossiers.set(resultat.results),
        error: (err: HttpErrorResponse) =>
          this.notifications.erreur(messageApi(err, 'Impossible de charger les dossiers.')),
      });
    }
  }

  private chargerTypes(): void {
    this.chargementTypes.set(true);
    this.typesService.lister().subscribe({
      next: (resultat) => {
        this.types.set(resultat.results);
        this.chargementTypes.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.notifications.erreur(messageApi(err, 'Impossible de charger les types.'));
        this.chargementTypes.set(false);
      },
    });
  }

  protected ouvrirCreation(): void {
    this.sauvegarde.set(false);
    this.formulaireOuvert.set(true);
    if (this.types().length === 0 && !this.chargementTypes()) {
      this.chargerTypes();
    }
  }

  protected lireValeur(event: Event): string {
    return event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement
      ? event.target.value
      : '';
  }

  protected appliquerFiltres(): void {
    this.page.set(1);
    this.charger();
  }

  protected charger(): void {
    this.chargement.set(true);
    const typeId = Number(this.filtreType());
    const dossierId = Number(this.filtreDossier());
    const annee = Number(this.filtreAnnee());
    this.service.lister(this.page(), this.recherche(), {
      type_document: typeId > 0 ? typeId : undefined,
      dossier: dossierId > 0 ? dossierId : undefined,
      statut: this.filtreStatut(),
      classification: this.filtreClassification(),
      annee_document: annee > 0 ? annee : undefined,
    }).subscribe({
      next: (resultat: PageResultat<DocumentListe>) => {
        this.documents.set(resultat.results);
        this.pageSuivante.set(resultat.next !== null);
        this.chargement.set(false);
        this.erreur.set('');
      },
      error: (err: HttpErrorResponse) => {
        this.chargement.set(false);
        this.erreur.set(messageApi(err, 'Impossible de charger les documents.'));
      },
    });
  }

  protected changerPage(page: number): void {
    this.page.set(page);
    this.charger();
  }

  protected changerType(): void {
    this.effacerChampsMetadata();
    const typeId = this.form.controls.type_document.value;
    if (typeId === null) {
      this.champs.set([]);
      return;
    }
    this.typesService.obtenir(typeId).subscribe({
      next: (type) => {
        this.champs.set(type.champs);
        for (const champ of type.champs) {
          const valeur: ValeurMetadonnee = champ.type_champ === 'booleen' ? false : '';
          const validators = champ.obligatoire && champ.type_champ !== 'booleen'
            ? [Validators.required]
            : [];
          this.form.controls.metadonnees.addControl(
            champ.nom,
            new FormControl<ValeurMetadonnee>(valeur, validators),
          );
        }
      },
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de charger les champs du type.')),
    });
  }

  protected typeInput(champ: ChampMetadonnee): string {
    return champ.type_champ === 'nombre' ? 'number' : champ.type_champ === 'date' ? 'date' : 'text';
  }

  protected champControl(nom: string): FormControl<ValeurMetadonnee> | null {
    return this.form.controls.metadonnees.controls[nom] ?? null;
  }

  protected libelleStatut(statut: DocumentListe['statut']): string {
    const libelles: Record<DocumentListe['statut'], string> = {
      brouillon: 'Brouillon',
      en_indexation: 'En indexation',
      en_controle: 'En contrôle',
      valide: 'Validé',
      rejete: 'documents.status.rejected',
      archive: 'Archivé',
      a_eliminer: 'À éliminer',
      elimine: 'Éliminé',
    };
    return libelles[statut];
  }

  protected choisirFichier(event: Event): void {
    const input = event.target;
    this.fichier.set(input instanceof HTMLInputElement ? input.files?.[0] ?? null : null);
  }

  protected fermerCreation(): void {
    if (this.sauvegarde()) return;
    this.reinitialiserFormulaire();
  }

  protected creer(): void {
    if (this.form.invalid || this.sauvegarde()) {
      this.form.markAllAsTouched();
      return;
    }
    const values = this.form.getRawValue();
    const meta: Record<string, string | number | boolean> = {};
    for (const [cle, valeur] of Object.entries(values.metadonnees)) {
      if (valeur !== null && valeur !== '') meta[cle] = valeur;
    }
    const data: DocumentWrite = {
      reference: values.reference.trim(),
      titre: values.titre.trim(),
      titre_ar: values.titre_ar.trim(),
      type_document: values.type_document!,
      dossier: values.dossier,
      langue: values.langue,
      annee_document: values.annee_document,
      classification: values.classification,
      metadonnees: meta,
    };
    const fichierJoint = this.fichier();
    this.sauvegarde.set(true);
    this.service.creer(data).subscribe({
      next: (nouveauDoc) => {
        if (fichierJoint) {
          this.versionsService.creer(nouveauDoc.id, fichierJoint, 'Version initiale').subscribe({
            next: (event) => {
              if (event instanceof HttpResponse) {
                this.sauvegarde.set(false);
                this.notifications.succes('Document créé et fichier téléversé avec succès.');
                this.reinitialiserFormulaire();
                this.charger();
              }
            },
            error: (err: HttpErrorResponse) => {
              this.sauvegarde.set(false);
              this.notifications.avertissement('Fiche créée, mais le téléversement du fichier a échoué : ' + messageApi(err, 'format ou taille invalide.'));
              this.reinitialiserFormulaire();
              this.charger();
            },
          });
        } else {
          this.sauvegarde.set(false);
          this.notifications.succes('Fiche documentaire créée.');
          this.reinitialiserFormulaire();
          this.charger();
        }
      },
      error: (err: HttpErrorResponse) => {
        this.sauvegarde.set(false);
        appliquerErreursChamps(err, this.form.controls);
        const detail = err.error as { metadonnees?: Record<string, unknown> } | null;
        for (const [nom, valeur] of Object.entries(detail?.metadonnees ?? {})) {
          const messages = Array.isArray(valeur) ? valeur : [];
          const message = messages.filter((item): item is string => typeof item === 'string').join(' ');
          const controle = this.form.controls.metadonnees.controls[nom];
          if (controle && message) {
            controle.setErrors({ ...(controle.errors ?? {}), serveur: message });
            controle.markAsTouched();
          }
        }
        this.notifications.erreur(messageApi(err, 'Impossible de créer la fiche.'));
      },
    });
  }

  private reinitialiserFormulaire(): void {
    this.formulaireOuvert.set(false);
    this.form.reset({
      reference: '', titre: '', titre_ar: '', type_document: null, dossier: null,
      langue: 'fr', annee_document: null, classification: 'interne',
    });
    this.fichier.set(null);
    this.champs.set([]);
    this.effacerChampsMetadata();
  }

  private effacerChampsMetadata(): void {
    for (const nom of Object.keys(this.form.controls.metadonnees.controls)) {
      this.form.controls.metadonnees.removeControl(nom);
    }
  }
}
