import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { AuthService } from '../../../../core/services/auth.service';
import { NotificationService } from '../../../../core/services/notification.service';
import { TraductionService } from '../../../../core/services/traduction.service';
import { appliquerErreursChamps, messageApi } from '../../../../core/utils/http-erreur';
import { FieldErrorComponent } from '../../../../shared/field-error/field-error.component';
import { ConfirmModalComponent } from '../../../../shared/modal/confirm-modal.component';
import { ModalComponent } from '../../../../shared/modal/modal.component';
import { TraductionPipe } from '../../../../shared/traduction.pipe';
import { DocumentListe, Dossier, DossierWrite } from '../../models/ged.models';
import { DocumentsService } from '../../services/documents.service';
import { DossiersService } from '../../services/dossiers.service';

@Component({
  selector: 'app-dossiers',
  imports: [ReactiveFormsModule, RouterLink, ModalComponent, ConfirmModalComponent, FieldErrorComponent, TraductionPipe],
  template: `
    <main class="page">
      <header class="heading">
        <div><span class="kicker">{{ 'folders.kicker' | t }}</span><h1 class="titre">{{ 'folders.title' | t }}</h1>
          <p class="sous-titre">{{ 'folders.description' | t }}</p></div>
        @if (peutGerer()) {
          <button type="button" class="btn btn-primary" (click)="nouveau()">{{ 'folders.create' | t }}</button>
        }
      </header>

      <div class="workspace">
        <section class="card tree">
          <h2 class="card-titre">{{ 'folders.tree' | t }}</h2>
          @if (chargement()) { <p class="muted" aria-live="polite">{{ 'folders.loading' | t }}</p> }
          @else if (racines().length === 0) { <p class="muted">{{ 'folders.no-root' | t }}</p> }
          @else {
            @for (racine of racines(); track racine.id) {
              <button type="button" class="tree-item" [class.selected]="selection()?.id === racine.id"
                      (click)="ouvrir(racine)"><span>▸</span><span>{{ racine.cote }} · {{ racine.intitule }}</span></button>
              @if (selection()?.id === racine.id) {
                @for (enfant of enfants(); track enfant.id) {
                  <button type="button" class="tree-item child" [class.selected]="selection()?.id === enfant.id"
                          (click)="ouvrir(enfant)"><span>└</span><span>{{ enfant.cote }} · {{ enfant.intitule }}</span></button>
                }
              }
            }
          }
        </section>

        <section class="card content">
          @if (selection()) {
            <header class="content-heading">
              <div><span class="muted">{{ 'folders.selected' | t }}</span><h2 class="card-titre">{{ selection()?.cote }} · {{ selection()?.intitule }}</h2></div>
              @if (peutGerer()) {
                <div class="actions">
                  <button type="button" class="btn btn-secondary" (click)="editer()">{{ 'folders.move-edit' | t }}</button>
                  <button type="button" class="btn btn-secondary danger" (click)="supprimer()">{{ 'folders.delete' | t }}</button>
                </div>
              }
            </header>
            <h3 class="section-title">{{ 'folders.subfolders' | t }}</h3>
            @if (enfants().length === 0) { <p class="muted">{{ 'folders.no-subfolders' | t }}</p> }
            @for (enfant of enfants(); track enfant.id) {
              <button type="button" class="child-card" (click)="ouvrir(enfant)"><strong>{{ enfant.cote }}</strong><span>{{ enfant.intitule }}</span></button>
            }
            <h3 class="section-title">{{ 'folders.documents' | t }} ({{ documents().length }})</h3>
            @if (documents().length === 0) { <p class="muted">{{ 'folders.no-documents' | t }}</p> }
            @for (document of documents(); track document.id) {
              <a class="doc-row" [routerLink]="['/documents', document.id]"><span><strong>{{ document.reference }}</strong> · {{ document.titre }}</span><span class="chip">{{ libelleStatut(document.statut) | t }}</span></a>
            }
          } @else {
            <p class="state">{{ 'folders.select-hint' | t }}</p>
          }
        </section>
      </div>

      <app-modal
        [open]="formulaireOuvert() && peutGerer()"
        [title]="(dossierId() === null ? 'folders.create' : 'folders.edit') | t"
        (closed)="fermer()">
        <form [formGroup]="form" (ngSubmit)="enregistrer()" novalidate>
          <div class="grid">
            <label class="field"><span>{{ 'folders.code' | t }}</span><input class="sans-icone" formControlName="cote" maxlength="50" [placeholder]="'placeholder.folder-code' | t" />
              <app-field-error [control]="form.controls.cote" /></label>
            <label class="field"><span>{{ 'folders.label' | t }}</span><input class="sans-icone" formControlName="intitule" maxlength="200" [placeholder]="'placeholder.folder-title' | t" />
              <app-field-error [control]="form.controls.intitule" /></label>
            <label class="field"><span>{{ 'folders.type' | t }}</span>
              <select formControlName="type_dossier"><option value="etudiant">{{ 'folders.student' | t }}</option><option value="personnel">{{ 'folders.staff' | t }}</option><option value="administratif">{{ 'folders.administrative' | t }}</option><option value="financier">{{ 'folders.financial' | t }}</option></select>
              <app-field-error [control]="form.controls.type_dossier" />
            </label>
            <label class="field"><span>{{ 'folders.registration-optional' | t }}</span><input class="sans-icone" formControlName="matricule" maxlength="30" [placeholder]="'placeholder.matricule' | t" />
              <app-field-error [control]="form.controls.matricule" /></label>
            <label class="field"><span>{{ 'folders.parent' | t }}</span>
              <select formControlName="parent"><option [ngValue]="null">{{ 'folders.root' | t }}</option>
                @for (dossier of racines(); track dossier.id) { @if (dossier.id !== dossierId()) { <option [ngValue]="dossier.id">{{ dossier.cote }} · {{ dossier.intitule }}</option> } }
                @if (selection() && selection()?.id !== dossierId()) { <option [ngValue]="selection()!.id">{{ selection()!.cote }} · {{ selection()!.intitule }}</option> }
              </select>
              <app-field-error [control]="form.controls.parent" />
            </label>
            <label class="field"><span>{{ 'documents.classification' | t }}</span><select formControlName="classification"><option value="public">{{ 'documents.public' | t }}</option><option value="interne">{{ 'documents.internal' | t }}</option><option value="confidentiel">{{ 'documents.confidential' | t }}</option></select>
              <app-field-error [control]="form.controls.classification" /></label>
            <label class="field"><span>{{ 'folders.start-year' | t }}</span><input class="sans-icone" type="number" formControlName="annee_debut" [placeholder]="'placeholder.year' | t" />
              <app-field-error [control]="form.controls.annee_debut" /></label>
            <label class="field"><span>{{ 'folders.end-year' | t }}</span><input class="sans-icone" type="number" formControlName="annee_fin" [placeholder]="'placeholder.year' | t" />
              <app-field-error [control]="form.controls.annee_fin" /></label>
          </div>
          <div class="actions editor-actions">
            <button type="button" class="btn btn-ghost" [disabled]="sauvegarde()" (click)="fermer()">{{ 'folders.cancel' | t }}</button>
            <button type="submit" class="btn btn-primary" [disabled]="form.invalid || sauvegarde()">{{ 'folders.save' | t }}</button>
          </div>
        </form>
      </app-modal>

      <app-confirm-modal
        [open]="suppressionOuverte()"
        [title]="'modal.delete-title' | t"
        [message]="messageSuppression()"
        [confirmLabel]="'folders.delete' | t"
        [busy]="sauvegarde()"
        (confirmed)="confirmerSuppression()"
        (cancelled)="suppressionOuverte.set(false)" />
    </main>
  `,
  styles: `
    :host { display:block; }
    .page { max-width:1440px; padding:2rem clamp(1rem,3vw,2.5rem); }
    .heading,.content-heading { display:flex; align-items:center; justify-content:space-between; gap:1rem; margin-bottom:1rem; }
    .kicker { color:var(--brand); font-size:.78rem; font-weight:700; letter-spacing:.08em; text-transform:uppercase; }
    .workspace { display:grid; grid-template-columns:minmax(230px,.8fr) minmax(0,2fr); gap:1rem; }
    .tree { align-self:start; }
    .tree-item { display:flex; gap:.5rem; width:100%; padding:.65rem; border:0; border-radius:8px; background:transparent; color:var(--text); text-align:start; cursor:pointer; }
    .tree-item:hover,.tree-item.selected { background:var(--brand-soft); color:var(--brand); }
    .child { padding-inline-start:1.6rem; }
    .content { min-height:18rem; }
    .content-heading { align-items:flex-start; }
    .actions { display:flex; flex-wrap:wrap; gap:.75rem; justify-content:space-between; align-items:center; }
    .editor-actions { width:100%; margin-top:1.5rem; padding-top:1rem; border-top:1px solid var(--border); }
    .section-title { margin:1.4rem 0 .6rem; font-size:.95rem; }
    .child-card,.doc-row { display:flex; justify-content:space-between; align-items:center; gap:1rem; width:100%; padding:.7rem; border:1px solid var(--border); border-radius:9px; background:var(--surface); color:var(--text); text-align:start; }
    .child-card { cursor:pointer; }
    .doc-row { margin-top:.45rem; }
    .danger { color:var(--danger); }
    .state { display:grid; min-height:12rem; place-items:center; color:var(--muted); }
    .editor { margin-top:1.25rem; }
    .grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:1.25rem 1.4rem; margin-top:1rem; }
    .grid .field { display:grid; gap:.55rem; margin-bottom:0; }
    .grid .field > span { font-size:.88rem; font-weight:600; }
    .grid .field input, .grid .field select { width:100%; padding:.72rem .9rem; border:1px solid var(--border); border-radius:var(--r-sm); background:var(--surface); color:var(--text); font:inherit; }
    @media(max-width:850px) { .workspace { grid-template-columns:1fr; } .heading,.content-heading { align-items:flex-start; flex-direction:column; } }
    @media(max-width:600px) { .grid { grid-template-columns:1fr; } }
  `,
})
export class DossiersComponent {
  private readonly auth = inject(AuthService);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly dossiersService = inject(DossiersService);
  private readonly documentsService = inject(DocumentsService);
  private readonly notifications = inject(NotificationService);
  private readonly traductions = inject(TraductionService);

  protected readonly peutGerer = () => this.auth.hasPermission('dossier.gerer');

  protected readonly racines = signal<Dossier[]>([]);
  protected readonly enfants = signal<Dossier[]>([]);
  protected readonly documents = signal<DocumentListe[]>([]);
  protected readonly selection = signal<Dossier | null>(null);
  protected readonly chargement = signal(false);
  protected readonly sauvegarde = signal(false);
  protected readonly formulaireOuvert = signal(false);
  protected readonly suppressionOuverte = signal(false);
  protected readonly dossierId = signal<number | null>(null);
  private readonly pageDocuments = signal(1);

  protected readonly form = this.fb.group({
    cote: ['', [Validators.required, Validators.maxLength(50)]],
    intitule: ['', [Validators.required, Validators.maxLength(200)]],
    type_dossier: 'administratif' as Dossier['type_dossier'],
    matricule: '',
    parent: this.fb.control<number | null>(null),
    classification: 'interne' as Dossier['classification'],
    annee_debut: this.fb.control<number | null>(null),
    annee_fin: this.fb.control<number | null>(null),
  });

  constructor() {
    this.chargerRacines();
  }

  protected ouvrir(dossier: Dossier): void {
    this.selection.set(dossier);
    this.chargement.set(true);
    this.dossiersService.sousDossiers(dossier.id).subscribe({
      next: (resultat) => this.enfants.set(resultat.results),
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de charger les sous-dossiers.')),
    });
    this.documentsService.lister(1, '', { dossier: dossier.id }).subscribe({
      next: (resultat) => {
        this.documents.set(resultat.results);
        this.chargement.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.chargement.set(false);
        this.notifications.erreur(messageApi(err, 'Impossible de charger le contenu du dossier.'));
      },
    });
  }

  protected nouveau(): void {
    this.dossierId.set(null);
    this.form.reset({
      cote: '', intitule: '', type_dossier: 'administratif', matricule: '',
      parent: this.selection()?.id ?? null, classification: 'interne',
      annee_debut: null, annee_fin: null,
    });
    this.formulaireOuvert.set(true);
  }

  protected editer(): void {
    const dossier = this.selection();
    if (!dossier) return;
    this.dossierId.set(dossier.id);
    this.form.setValue({
      cote: dossier.cote,
      intitule: dossier.intitule,
      type_dossier: dossier.type_dossier,
      matricule: dossier.matricule,
      parent: dossier.parent,
      classification: dossier.classification,
      annee_debut: dossier.annee_debut,
      annee_fin: dossier.annee_fin,
    });
    this.formulaireOuvert.set(true);
  }

  protected enregistrer(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const data: DossierWrite = this.form.getRawValue();
    const id = this.dossierId();
    this.sauvegarde.set(true);
    const requete = id === null
      ? this.dossiersService.creer(data)
      : this.dossiersService.modifier(id, data);
    requete.subscribe({
      next: (dossier) => {
        this.sauvegarde.set(false);
        this.notifications.succes(id === null ? 'Dossier créé.' : 'Dossier modifié.');
        this.formulaireOuvert.set(false);
        this.chargerRacines();
        this.ouvrir(dossier);
      },
      error: (err: HttpErrorResponse) => {
        this.sauvegarde.set(false);
        appliquerErreursChamps(err, this.form.controls);
        this.notifications.erreur(messageApi(err, 'Impossible d’enregistrer le dossier.'));
      },
    });
  }

  protected supprimer(): void {
    if (!this.selection()) return;
    this.suppressionOuverte.set(true);
  }

  protected messageSuppression(): string {
    const dossier = this.selection();
    return dossier
      ? this.traductions.traduire('folders.confirm.delete', { code: dossier.cote })
      : '';
  }

  protected confirmerSuppression(): void {
    const dossier = this.selection();
    if (!dossier) return;
    this.sauvegarde.set(true);
    this.dossiersService.supprimer(dossier.id).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.suppressionOuverte.set(false);
        this.notifications.succes('Dossier supprimé.');
        this.selection.set(null);
        this.enfants.set([]);
        this.documents.set([]);
        this.chargerRacines();
      },
      error: (err: HttpErrorResponse) => {
        this.sauvegarde.set(false);
        this.suppressionOuverte.set(false);
        this.notifications.erreur(messageApi(err, 'Impossible de supprimer ce dossier.'));
      },
    });
  }

  protected fermer(): void {
    this.formulaireOuvert.set(false);
  }

  protected libelleStatut(statut: DocumentListe['statut']): string {
    const libelles: Record<DocumentListe['statut'], string> = {
      brouillon: 'Brouillon',
      en_indexation: 'En indexation',
      en_controle: 'En contrôle',
      valide: 'Validé',
      rejete: 'Rejeté',
      archive: 'Archivé',
      a_eliminer: 'À éliminer',
      elimine: 'Éliminé',
    };
    return libelles[statut];
  }

  private chargerRacines(): void {
    this.chargement.set(true);
    this.dossiersService.arbre(null).subscribe({
      next: (resultat) => {
        this.racines.set(resultat.results);
        this.chargement.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.chargement.set(false);
        this.notifications.erreur(messageApi(err, 'Impossible de charger l’arborescence.'));
      },
    });
  }
}
