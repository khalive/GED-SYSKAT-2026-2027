import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';

import { AuthService } from '../../../../core/services/auth.service';
import { NotificationService } from '../../../../core/services/notification.service';
import { TraductionService } from '../../../../core/services/traduction.service';
import { appliquerErreursChamps, messageApi } from '../../../../core/utils/http-erreur';
import { FieldErrorComponent } from '../../../../shared/field-error/field-error.component';
import { ConfirmModalComponent } from '../../../../shared/modal/confirm-modal.component';
import { ModalComponent } from '../../../../shared/modal/modal.component';
import { TraductionPipe } from '../../../../shared/traduction.pipe';
import { ChampMetadonnee, TypeChamp, TypeDocumentListe } from '../../models/ged.models';
import { TypesDocumentsService } from '../../services/types-documents.service';

@Component({
  selector: 'app-types-documents',
  imports: [ReactiveFormsModule, ModalComponent, ConfirmModalComponent, FieldErrorComponent, TraductionPipe],
  template: `
    <main class="page">
      <header class="heading">
        <div>
          <span class="kicker">{{ 'types.kicker' | t }}</span>
          <h1 class="titre">{{ 'types.title' | t }}</h1>
          <p class="sous-titre">{{ 'types.description' | t }}</p>
        </div>
        @if (peutGerer()) {
          <button type="button" class="btn btn-primary" (click)="nouveau()">{{ 'types.new' | t }}</button>
        }
      </header>

      <section class="card filters" [attr.aria-label]="'types.search-label' | t">
        <label class="field">
          <span>{{ 'types.search' | t }}</span>
          <input class="sans-icone" type="search" [value]="recherche()"
                 (input)="recherche.set(lireValeur($event)); charger()" />
        </label>
      </section>

      @if (chargement()) {
        <p class="state" aria-live="polite">{{ 'types.loading' | t }}</p>
      } @else if (erreur()) {
        <p class="alert alert-error" role="alert">{{ erreur() | t }}</p>
      } @else if (types().length === 0) {
        <section class="card state"><strong>{{ 'types.empty' | t }}</strong><span>{{ 'types.create-help' | t }}</span></section>
      } @else {
        <section class="card table-wrap">
          <table class="data-table">
            <thead><tr><th scope="col">{{ 'types.code' | t }}</th><th scope="col">{{ 'types.label' | t }}</th><th scope="col">{{ 'types.confidentiality' | t }}</th><th scope="col">{{ 'types.fields' | t }}</th><th scope="col">{{ 'documents.actions' | t }}</th></tr></thead>
            <tbody>
              @for (type of types(); track type.id) {
                <tr>
                  <td><code>{{ type.code }}</code></td>
                  <td>{{ type.libelle }} @if (type.libelle_ar) { <span dir="rtl">{{ type.libelle_ar }}</span> }</td>
                  <td><span class="chip" [class.chip-neutre]="!type.confidentiel">{{ (type.confidentiel ? 'types.confidential' : 'types.standard') | t }}</span></td>
                  <td>{{ nbChamps(type.id) }}</td>
                  <td>
                    @if (peutGerer()) {
                      <button type="button" class="btn btn-secondary" (click)="modifier(type)">{{ 'types.manage' | t }}</button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
          <nav class="pagination" [attr.aria-label]="'types.pagination' | t">
            <button type="button" class="btn btn-secondary" [disabled]="page() <= 1" (click)="changerPage(page() - 1)">{{ 'types.previous' | t }}</button>
            <span>{{ 'types.page' | t }} {{ page() }}</span>
            <button type="button" class="btn btn-secondary" [disabled]="!pageSuivante()" (click)="changerPage(page() + 1)">{{ 'types.next' | t }}</button>
          </nav>
        </section>
      }

      <app-modal
        [open]="edition()"
        [title]="(typeId() === null ? 'types.create' : 'types.edit') | t"
        [subtitle]="'types.required-help' | t"
        size="lg"
        (closed)="annuler()">
        <form [formGroup]="form" (ngSubmit)="enregistrer()" novalidate>
          <div class="grid">
            <label class="field"><span>{{ 'types.code-technical' | t }}</span><input class="sans-icone" formControlName="code" maxlength="50" [placeholder]="'placeholder.type-code' | t" />
              <app-field-error [control]="form.controls.code" />
            </label>
            <label class="field"><span>{{ 'types.label-fr' | t }}</span><input class="sans-icone" formControlName="libelle" maxlength="150" [placeholder]="'placeholder.type-label' | t" />
              <app-field-error [control]="form.controls.libelle" />
            </label>
            <label class="field"><span>{{ 'types.label-ar' | t }}</span><input class="sans-icone" dir="rtl" formControlName="libelle_ar" maxlength="150" [placeholder]="'placeholder.type-label-ar' | t" />
              <app-field-error [control]="form.controls.libelle_ar" />
            </label>
            <label class="check"><input type="checkbox" formControlName="confidentiel" /> {{ 'types.confidential' | t }}</label>
            <label class="field roles"><span>{{ 'types.allowed-roles' | t }}</span>
              <input class="sans-icone" [value]="rolesSaisis()" (input)="rolesSaisis.set(lireValeur($event))" [placeholder]="'placeholder.roles-csv' | t" />
            </label>
          </div>
          <div class="actions">
            <button class="btn btn-ghost" type="button" [disabled]="sauvegarde()" (click)="annuler()">{{ 'types.close' | t }}</button>
            @if (typeId() !== null) {
              <button class="btn btn-secondary" type="button" [disabled]="sauvegarde()" (click)="supprimerType()">{{ 'types.delete' | t }}</button>
            }
            <button class="btn btn-primary" type="submit" [disabled]="form.invalid || sauvegarde()">{{ (sauvegarde() ? 'types.saving' : 'types.save') | t }}</button>
          </div>
        </form>

          @if (typeId() !== null) {
            <div class="fields">
              <h3 class="card-titre">{{ 'types.metadata-fields' | t }}</h3>
              @if (champs().length === 0) { <p class="muted">{{ 'types.no-fields' | t }}</p> }
              @for (champ of champs(); track champ.id) {
                <div class="field-row">
                  <strong>{{ champ.nom }}</strong><span class="chip chip-neutre">{{ champ.type_champ }}</span>
                  <label><input type="checkbox" [checked]="champ.obligatoire" (change)="basculerObligatoire(champ, $event)" /> {{ 'types.required' | t }}</label>
                  <button type="button" class="btn btn-ghost danger" (click)="supprimerChamp(champ)">{{ 'types.remove' | t }}</button>
                </div>
              }
              <form class="new-field" [formGroup]="champForm" (ngSubmit)="ajouterChamp()">
                <label class="field"><span>{{ 'types.field-name' | t }}</span><input class="sans-icone" formControlName="nom" [placeholder]="'placeholder.field-name' | t" />
                  <app-field-error [control]="champForm.controls.nom" /></label>
                <label class="field"><span>{{ 'types.type' | t }}</span>
                  <select formControlName="type_champ">
                    <option value="texte">{{ 'types.text' | t }}</option><option value="nombre">{{ 'types.number' | t }}</option>
                    <option value="date">{{ 'types.date' | t }}</option><option value="booleen">{{ 'types.boolean' | t }}</option>
                  </select>
                </label>
                <label class="check"><input type="checkbox" formControlName="obligatoire" /> {{ 'types.required' | t }}</label>
                <button class="btn btn-secondary" type="submit" [disabled]="champForm.invalid">{{ 'types.add-field' | t }}</button>
              </form>
            </div>
          }
      </app-modal>

      <app-confirm-modal
        [open]="suppressionCible() !== null"
        [title]="'modal.delete-title' | t"
        [message]="messageSuppression()"
        [confirmLabel]="'types.delete' | t"
        [busy]="sauvegarde()"
        (confirmed)="confirmerSuppression()"
        (cancelled)="suppressionCible.set(null)" />
    </main>
  `,
  styles: `
    :host { display:block; }
    .page { max-width: 1440px; padding: 2rem clamp(1rem, 3vw, 2.5rem); }
    .heading, .editor-heading { display:flex; align-items:center; justify-content:space-between; gap:1rem; }
    .kicker { color:var(--brand); font-size:.78rem; font-weight:700; letter-spacing:.08em; text-transform:uppercase; }
    .filters { margin-bottom:1rem; }
    .filters .field { max-width:30rem; margin:0; }
    code { color:var(--brand); }
    .pagination, .actions { display:flex; justify-content:flex-end; align-items:center; gap:.7rem; margin-top:1rem; }
    .state { display:grid; justify-items:center; gap:.4rem; color:var(--muted); }
    .editor { margin-top:1.2rem; }
    .editor-heading { margin-bottom:1.2rem; }
    .grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:0 1rem; }
    .roles { grid-column:1/-1; }
    .check { display:flex; align-items:center; gap:.55rem; margin:0 0 1rem; }
    .fields { margin-top:1.5rem; border-top:1px solid var(--border); padding-top:1.2rem; }
    .field-row { display:grid; grid-template-columns:minmax(8rem,1fr) auto auto auto; align-items:center; gap:1rem; padding:.7rem 0; border-bottom:1px solid var(--border); }
    .field-row label { display:flex; align-items:center; gap:.4rem; }
    .danger { color:var(--danger); }
    .new-field { display:grid; grid-template-columns:minmax(15rem,2fr) minmax(12rem,1.5fr) auto auto; align-items:center; gap:.8rem; margin-top:1rem; }
    .new-field .field { display:grid; grid-template-columns:max-content minmax(0,1fr); align-items:center; gap:.5rem; margin-bottom:0; }
    .new-field .field app-field-error { grid-column:2; }
    @media (max-width:760px) {
      .heading { align-items:flex-start; flex-direction:column; }
      .grid,.new-field,.field-row { grid-template-columns:1fr; }
      .new-field .field { grid-template-columns:1fr; }
      .new-field .field app-field-error { grid-column:1; }
    }
  `,
})
export class TypesDocumentsComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly service = inject(TypesDocumentsService);
  private readonly notifications = inject(NotificationService);
  private readonly traductions = inject(TraductionService);
  private readonly auth = inject(AuthService);

  protected readonly types = signal<TypeDocumentListe[]>([]);
  protected readonly champs = signal<ChampMetadonnee[]>([]);
  protected readonly typeId = signal<number | null>(null);
  protected readonly page = signal(1);
  protected readonly pageSuivante = signal(false);
  protected readonly recherche = signal('');
  protected readonly chargement = signal(false);
  protected readonly sauvegarde = signal(false);
  protected readonly suppressionCible = signal<{ kind: 'type' } | { kind: 'champ'; champ: ChampMetadonnee } | null>(null);
  protected readonly erreur = signal('');
  protected readonly edition = signal(false);
  protected readonly rolesSaisis = signal('');
  protected readonly peutGerer = computed(() => this.auth.hasPermission('type_document.gerer'));

  protected readonly form = this.fb.group({
    code: ['', [Validators.required, Validators.pattern(/^[A-Z0-9_]+$/)]],
    libelle: ['', [Validators.required, Validators.maxLength(150)]],
    libelle_ar: ['', Validators.maxLength(150)],
    confidentiel: false,
  });
  protected readonly champForm = this.fb.group({
    nom: ['', [Validators.required, Validators.pattern(/^[a-zA-Z][a-zA-Z0-9_]*$/)]],
    type_champ: 'texte' as TypeChamp,
    obligatoire: false,
  });

  constructor() {
    this.charger();
  }

  protected lireValeur(event: Event): string {
    return event.target instanceof HTMLInputElement ? event.target.value : '';
  }

  protected nbChamps(typeId: number): string {
    return this.typeId() === typeId ? String(this.champs().length) : '—';
  }

  protected charger(): void {
    this.chargement.set(true);
    this.service.lister(this.page(), this.recherche()).subscribe({
      next: (resultat) => {
        this.types.set(resultat.results);
        this.pageSuivante.set(resultat.next !== null);
        this.chargement.set(false);
        this.erreur.set('');
      },
      error: (err: HttpErrorResponse) => {
        this.chargement.set(false);
        this.erreur.set(messageApi(err, 'Impossible de charger les types.'));
      },
    });
  }

  protected changerPage(page: number): void {
    this.page.set(page);
    this.charger();
  }

  protected nouveau(): void {
    this.typeId.set(null);
    this.rolesSaisis.set('');
    this.form.reset({ code: '', libelle: '', libelle_ar: '', confidentiel: false });
    this.champs.set([]);
    this.edition.set(true);
  }

  protected modifier(type: TypeDocumentListe): void {
    this.service.obtenir(type.id).subscribe({
      next: (detail) => {
        this.typeId.set(detail.id);
        this.rolesSaisis.set(detail.roles_autorises.join(', '));
        this.form.setValue({
          code: detail.code,
          libelle: detail.libelle,
          libelle_ar: detail.libelle_ar,
          confidentiel: detail.confidentiel,
        });
        this.champs.set(detail.champs);
        this.edition.set(true);
      },
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de charger ce type.')),
    });
  }

  protected enregistrer(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const data = {
      ...this.form.getRawValue(),
      roles_autorises: this.rolesSaisis()
        .split(',')
        .map((valeur) => Number(valeur.trim()))
        .filter((valeur) => Number.isInteger(valeur) && valeur > 0),
    };
    const id = this.typeId();
    this.sauvegarde.set(true);
    const requete = id === null ? this.service.creer(data) : this.service.modifier(id, data);
    requete.subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.notifications.succes(id === null ? 'Type créé.' : 'Type mis à jour.');
        this.annuler();
        this.charger();
      },
      error: (err: HttpErrorResponse) => {
        this.sauvegarde.set(false);
        appliquerErreursChamps(err, this.form.controls);
        this.notifications.erreur(messageApi(err, 'Impossible d’enregistrer ce type.'));
      },
    });
  }

  protected ajouterChamp(): void {
    const typeId = this.typeId();
    if (typeId === null || this.champForm.invalid) {
      this.champForm.markAllAsTouched();
      return;
    }
    this.service.ajouterChamp(typeId, this.champForm.getRawValue()).subscribe({
      next: (champ) => {
        this.champs.update((items) => [...items, champ]);
        this.champForm.reset({ nom: '', type_champ: 'texte', obligatoire: false });
        this.notifications.succes('Champ ajouté.');
      },
      error: (err: HttpErrorResponse) => {
        appliquerErreursChamps(err, this.champForm.controls);
        this.notifications.erreur(messageApi(err, 'Impossible d’ajouter le champ.'));
      },
    });
  }

  protected basculerObligatoire(champ: ChampMetadonnee, event: Event): void {
    if (!(event.target instanceof HTMLInputElement)) return;
    const typeId = this.typeId();
    if (typeId === null) return;
    this.service.modifierChamp(typeId, champ.id, { obligatoire: event.target.checked }).subscribe({
      next: (misAJour) =>
        this.champs.update((items) => items.map((item) => item.id === misAJour.id ? misAJour : item)),
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de modifier ce champ.')),
    });
  }

  protected supprimerChamp(champ: ChampMetadonnee): void {
    if (this.typeId() === null) return;
    this.suppressionCible.set({ kind: 'champ', champ });
  }

  protected supprimerType(): void {
    if (this.typeId() === null) return;
    this.suppressionCible.set({ kind: 'type' });
  }

  protected messageSuppression(): string {
    const c = this.suppressionCible();
    if (!c) return '';
    return c.kind === 'champ'
      ? this.traductions.traduire('types.confirm.remove-field', { field: c.champ.nom })
      : this.traductions.traduire('types.confirm.delete');
  }

  protected confirmerSuppression(): void {
    const c = this.suppressionCible();
    const typeId = this.typeId();
    if (!c || typeId === null) return;
    this.sauvegarde.set(true);
    if (c.kind === 'champ') {
      this.service.supprimerChamp(typeId, c.champ.id).subscribe({
        next: () => {
          this.sauvegarde.set(false);
          this.suppressionCible.set(null);
          this.champs.update((items) => items.filter((item) => item.id !== c.champ.id));
          this.notifications.succes('Champ retiré.');
        },
        error: (err: HttpErrorResponse) => {
          this.sauvegarde.set(false);
          this.suppressionCible.set(null);
          this.notifications.erreur(messageApi(err, 'Impossible de retirer ce champ.'));
        },
      });
    } else {
      this.service.supprimer(typeId).subscribe({
        next: () => {
          this.sauvegarde.set(false);
          this.suppressionCible.set(null);
          this.notifications.succes('Type supprimé.');
          this.annuler();
          this.charger();
        },
        error: (err: HttpErrorResponse) => {
          this.sauvegarde.set(false);
          this.suppressionCible.set(null);
          this.notifications.erreur(messageApi(err, 'Impossible de supprimer ce type.'));
        },
      });
    }
  }

  protected annuler(): void {
    this.edition.set(false);
    this.typeId.set(null);
  }
}
