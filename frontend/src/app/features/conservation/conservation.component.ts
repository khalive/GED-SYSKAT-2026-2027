import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';

import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { TraductionService } from '../../core/services/traduction.service';
import { messageApi } from '../../core/utils/http-erreur';
import { appliquerErreursChamps } from '../../core/utils/http-erreur';
import { FieldErrorComponent } from '../../shared/field-error/field-error.component';
import { ModalComponent } from '../../shared/modal/modal.component';
import { TraductionPipe } from '../../shared/traduction.pipe';
import { TypeDocumentListe } from '../documents/models/ged.models';
import { TypesDocumentsService } from '../documents/services/types-documents.service';
import {
  BordereauElimination,
  EmplacementPhysique,
  RegleConservation,
} from './conservation.models';
import { ConservationService } from './conservation.service';

type OngletConservation = 'regles' | 'emplacements' | 'eliminations';
type ActionConfirmation =
  | { kind: 'regle' | 'emplacement' | 'bordereau'; id: number }
  | { kind: 'executer'; id: number };

@Component({
  selector: 'app-conservation',
  imports: [ReactiveFormsModule, ModalComponent, FieldErrorComponent, TraductionPipe],
  template: `
    <main class="page">
      <header class="heading">
        <div><span class="kicker">{{ 'conservation.kicker' | t }}</span>
          <h1 class="titre">{{ 'conservation.title' | t }}</h1>
          <p class="sous-titre">{{ 'conservation.description' | t }}</p></div>
      </header>

      <nav class="tabs" [attr.aria-label]="'conservation.tabs' | t">
        @if (peutGererRegles()) {
          <button type="button" class="btn" [class.btn-primary]="onglet() === 'regles'"
                  (click)="ouvrirOnglet('regles')">{{ 'conservation.rules' | t }}</button>
        }
        @if (peutGererEmplacements()) {
          <button type="button" class="btn" [class.btn-primary]="onglet() === 'emplacements'"
                  (click)="ouvrirOnglet('emplacements')">{{ 'conservation.locations' | t }}</button>
        }
        @if (peutConsulterEliminations()) {
          <button type="button" class="btn" [class.btn-primary]="onglet() === 'eliminations'"
                  (click)="ouvrirOnglet('eliminations')">{{ 'conservation.eliminations' | t }}</button>
        }
      </nav>

      @if (onglet() === 'regles' && peutGererRegles()) {
        <section class="card">
          <div class="section-heading">
            <h2 class="card-titre">{{ 'conservation.rules' | t }}</h2>
            @if (peutCreerRegle()) {
              <button class="btn btn-primary" type="button" (click)="ouvrirCreationRegle()">
                {{ 'conservation.add-rule' | t }}
              </button>
            }
          </div>
          @if (!peutCreerRegle()) {
            <p class="muted">{{ 'conservation.types-permission-required' | t }}</p>
          }
          @if (chargement()) { <p class="muted" aria-live="polite">{{ 'documents.loading' | t }}</p> }
          @else if (regles().length === 0) { <p class="muted">{{ 'conservation.no-rules' | t }}</p> }
          @if (regles().length > 0) {
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th scope="col">{{ 'conservation.document-type' | t }}</th>
                    <th scope="col">{{ 'conservation.rule-name' | t }}</th>
                    <th scope="col">{{ 'conservation.years' | t }}</th>
                    <th scope="col">{{ 'conservation.final-destiny' | t }}</th>
                        <th scope="col">{{ 'conservation.edit' | t }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (regle of regles(); track regle.id) {
                    <tr>
                      <td>{{ nomType(regle.type_document) }}</td>
                      <td>{{ regle.libelle }}</td>
                      <td>{{ regle.duree_annees ?? ('conservation.unlimited' | t) }}</td>
                      <td><span class="chip">{{ ('conservation.destiny.' + regle.sort_final) | t }}</span></td>
                      <td>
                        @if (peutCreerRegle()) {
                          <button class="btn btn-ghost" type="button" (click)="modifierRegle(regle)">
                            {{ 'conservation.edit' | t }}
                          </button>
                          <button class="btn btn-ghost danger" type="button" (click)="demanderSuppression('regle', regle.id)">
                            {{ 'conservation.delete' | t }}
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
      }

      @if (onglet() === 'emplacements' && peutGererEmplacements()) {
        <section class="card">
          <div class="section-heading">
            <h2 class="card-titre">{{ 'conservation.locations' | t }}</h2>
            <button type="button" class="btn btn-primary" (click)="ouvrirCreationEmplacement()">
              {{ 'conservation.add-location' | t }}
            </button>
          </div>
          @if (chargement()) { <p class="muted" aria-live="polite">{{ 'documents.loading' | t }}</p> }
          @else if (emplacements().length === 0) { <p class="muted">{{ 'conservation.no-locations' | t }}</p> }
          @if (emplacements().length > 0) {
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th scope="col">{{ 'conservation.room' | t }}</th>
                    <th scope="col">{{ 'conservation.shelf' | t }}</th>
                    <th scope="col">{{ 'conservation.box' | t }}</th>
                    <th scope="col">{{ 'conservation.condition' | t }}</th>
                    <th scope="col">{{ 'conservation.documents-count-header' | t }}</th>
                    <th scope="col">{{ 'conservation.edit' | t }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (emplacement of emplacements(); track emplacement.id) {
                    <tr>
                      <td>{{ emplacement.salle }}</td>
                      <td>{{ emplacement.rayon }}</td>
                      <td>{{ emplacement.boite }}</td>
                      <td><span class="chip">{{ ('conservation.condition.' + emplacement.etat) | t }}</span></td>
                      <td>{{ emplacement.nombre_documents }} {{ 'conservation.documents-count' | t }}</td>
                      <td>
                        <button class="btn btn-ghost" type="button" (click)="modifierEmplacement(emplacement)">
                          {{ 'conservation.edit' | t }}
                        </button>
                        <button class="btn btn-ghost danger" type="button"
                          [disabled]="emplacement.nombre_documents > 0"
                          (click)="demanderSuppression('emplacement', emplacement.id)">
                          {{ 'conservation.delete' | t }}
                        </button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </section>
      }

      @if (onglet() === 'eliminations' && peutConsulterEliminations()) {
        <section class="card">
          <h2 class="card-titre">{{ 'conservation.eliminations' | t }}</h2>
          <p class="muted">{{ 'conservation.board-help' | t }}</p>
          @if (peutEtablirBordereau()) {
            <button class="btn btn-primary" type="button" (click)="ouvrirCreationBordereau()">
              {{ 'conservation.create-board' | t }}
            </button>
          }
          @if (chargement()) { <p class="muted" aria-live="polite">{{ 'documents.loading' | t }}</p> }
          @else if (bordereaux().length === 0) { <p class="muted">{{ 'conservation.no-boards' | t }}</p> }
          <div class="rows">
            @for (bordereau of bordereaux(); track bordereau.id) {
              <article class="board">
                <div><strong>{{ bordereau.numero }}</strong>
                  <span class="chip">{{ ('conservation.status.' + bordereau.statut) | t }}</span>
                  <small>{{ bordereau.etabli_par_nom }} · {{ bordereau.date_creation }}</small>
                  @for (ligne of bordereau.lignes; track ligne.id) {
                    <div class="board-line">
                      <small>{{ ligne.document_reference }}</small>
                      @if (bordereau.statut === 'brouillon' && peutEtablirBordereau()) {
                        <button class="btn btn-ghost danger" type="button"
                          [disabled]="sauvegarde()" (click)="supprimerLigne(bordereau, ligne.id)">
                          {{ 'conservation.delete' | t }}
                        </button>
                      }
                    </div>
                  }
                </div>
                @if (bordereau.statut === 'brouillon' && peutEtablirBordereau()) {
                  <div class="board-actions">
                    <input #nouveauDocument class="sans-icone" type="number" min="1"
                      [attr.aria-label]="'conservation.document-id' | t" />
                    <button class="btn btn-secondary" type="button"
                      [disabled]="sauvegarde()" (click)="ajouterLigne(bordereau, nouveauDocument)">
                      {{ 'conservation.add-document' | t }}
                    </button>
                    <button class="btn btn-secondary" type="button" (click)="modifierBordereau(bordereau)">
                      {{ 'conservation.edit' | t }}
                    </button>
                    <button class="btn btn-ghost danger" type="button"
                      (click)="demanderSuppression('bordereau', bordereau.id)">
                      {{ 'conservation.delete' | t }}
                    </button>
                  </div>
                }
                @if (bordereau.statut === 'brouillon' && peutDeciderBordereau(bordereau)) {
                  <button class="btn btn-secondary" type="button"
                          [disabled]="sauvegarde()" (click)="agirBordereau(bordereau, 'valider')">
                    {{ 'conservation.validate' | t }}
                  </button>
                }
                @if (bordereau.statut === 'brouillon' && peutDeciderBordereau(bordereau)) {
                  <button class="btn btn-ghost danger" type="button"
                    (click)="ouvrirRejet(bordereau)">
                    {{ 'conservation.reject' | t }}
                  </button>
                }
                @if (bordereau.statut === 'valide' && peutExecuterBordereau()) {
                  <button class="btn btn-secondary danger" type="button"
                          [disabled]="sauvegarde()" (click)="demanderExecution(bordereau)">
                    {{ 'conservation.execute' | t }}
                  </button>
                }
              </article>
            }
          </div>
        </section>
      }

      <app-modal [open]="formRegleOuvert()"
        [title]="(regleIdEdition() ? 'conservation.edit' : 'conservation.add-rule') | t"
        (closed)="fermerFormRegle()">
        <form class="form-grid" [formGroup]="regleForm" (ngSubmit)="creerRegle()" novalidate>
          <label class="field"><span>{{ 'conservation.document-type' | t }}</span>
            <select formControlName="type_document">
              <option [ngValue]="0">{{ 'conservation.choose-type' | t }}</option>
              @for (type of types(); track type.id) {
                <option [ngValue]="type.id"
                  [disabled]="estTypeDejaRegle(type.id) && regleForm.controls.type_document.value !== type.id">
                  {{ type.libelle }} ({{ type.code }})
                </option>
              }
            </select>
            <app-field-error [control]="regleForm.controls.type_document" />
          </label>
          <label class="field"><span>{{ 'conservation.rule-name' | t }}</span>
            <input class="sans-icone" formControlName="libelle" maxlength="150" [placeholder]="'placeholder.rule-label' | t" />
            <app-field-error [control]="regleForm.controls.libelle" />
          </label>
          <label class="field"><span>{{ 'conservation.years' | t }}</span>
            <input class="sans-icone" type="number" min="1" formControlName="duree_annees" [placeholder]="'placeholder.count' | t" />
            <app-field-error [control]="regleForm.controls.duree_annees" />
          </label>
          <label class="field"><span>{{ 'conservation.final-destiny' | t }}</span>
            <select formControlName="sort_final">
              <option value="conserver">{{ 'conservation.keep' | t }}</option>
              <option value="eliminer">{{ 'conservation.destroy' | t }}</option>
              <option value="verser">{{ 'conservation.transfer' | t }}</option>
            </select>
            <app-field-error [control]="regleForm.controls.sort_final" />
          </label>
          <div class="form-actions">
            <button type="button" class="btn" [disabled]="sauvegarde()" (click)="fermerFormRegle()">{{ 'modal.cancel' | t }}</button>
            <button class="btn btn-primary" type="submit" [disabled]="regleForm.invalid || sauvegarde()">
              {{ (regleIdEdition() ? 'conservation.save' : 'conservation.add-rule') | t }}
            </button>
          </div>
        </form>
      </app-modal>

      <app-modal [open]="formEmplacementOuvert()"
        [title]="(emplacementIdEdition() ? 'conservation.edit' : 'conservation.add-location') | t"
        (closed)="fermerFormEmplacement()">
        <form class="form-grid" [formGroup]="emplacementForm" (ngSubmit)="enregistrerEmplacement()" novalidate>
          <label class="field"><span>{{ 'conservation.room' | t }}</span>
            <input class="sans-icone" formControlName="salle" maxlength="50" [placeholder]="'placeholder.room' | t" />
            <app-field-error [control]="emplacementForm.controls.salle" />
          </label>
          <label class="field"><span>{{ 'conservation.shelf' | t }}</span>
            <input class="sans-icone" formControlName="rayon" maxlength="50" [placeholder]="'placeholder.shelf' | t" />
            <app-field-error [control]="emplacementForm.controls.rayon" />
          </label>
          <label class="field"><span>{{ 'conservation.box' | t }}</span>
            <input class="sans-icone" formControlName="boite" maxlength="50" [placeholder]="'placeholder.box' | t" />
            <app-field-error [control]="emplacementForm.controls.boite" />
          </label>
          <label class="field"><span>{{ 'conservation.condition' | t }}</span>
            <select formControlName="etat">
              <option value="bon">{{ 'conservation.condition.good' | t }}</option>
              <option value="moyen">{{ 'conservation.condition.medium' | t }}</option>
              <option value="degrade">{{ 'conservation.condition.damaged' | t }}</option>
              <option value="critique">{{ 'conservation.condition.critical' | t }}</option>
            </select>
            <app-field-error [control]="emplacementForm.controls.etat" />
          </label>
          <div class="form-actions">
            <button type="button" class="btn" [disabled]="sauvegarde()" (click)="fermerFormEmplacement()">{{ 'modal.cancel' | t }}</button>
            <button class="btn btn-primary" type="submit" [disabled]="emplacementForm.invalid || sauvegarde()">
              {{ (emplacementIdEdition() ? 'conservation.save' : 'conservation.add-location') | t }}
            </button>
          </div>
        </form>
      </app-modal>

      <app-modal [open]="formBordereauOuvert()"
        [title]="(bordereauIdEdition() ? 'conservation.edit' : 'conservation.create-board') | t"
        (closed)="fermerFormBordereau()">
        <form class="form-grid" [formGroup]="bordereauForm" (ngSubmit)="enregistrerBordereau()" novalidate>
          <label class="field"><span>{{ 'conservation.board-number' | t }}</span>
            <input class="sans-icone" formControlName="numero" maxlength="30" [placeholder]="'placeholder.board-number' | t" />
            <app-field-error [control]="bordereauForm.controls.numero" />
          </label>
          @if (!bordereauIdEdition()) {
          <label class="field"><span>{{ 'conservation.document-id' | t }}</span>
            <input class="sans-icone" type="number" min="1" formControlName="document" [placeholder]="'placeholder.count' | t" />
            <app-field-error [control]="bordereauForm.controls.document" />
          </label>
          }
          <div class="form-actions">
            <button type="button" class="btn" [disabled]="sauvegarde()" (click)="fermerFormBordereau()">{{ 'modal.cancel' | t }}</button>
            <button class="btn btn-primary" type="submit"
              [disabled]="(bordereauIdEdition() ? bordereauForm.controls.numero.invalid : bordereauForm.invalid) || sauvegarde()">
              {{ (bordereauIdEdition() ? 'conservation.save' : 'conservation.create-board') | t }}
            </button>
          </div>
        </form>
      </app-modal>

      <app-modal [open]="bordereauRejetId() !== null" [title]="'conservation.reject' | t"
        (closed)="bordereauRejetId.set(null)">
        <form [formGroup]="motifRejetForm" (ngSubmit)="confirmerRejet()" novalidate>
          <label class="field"><span>{{ 'conservation.reject-reason' | t }}</span>
            <textarea formControlName="motif" rows="4" maxlength="1000"></textarea>
            <app-field-error [control]="motifRejetForm.controls.motif" />
          </label>
          <div class="form-actions">
            <button type="button" class="btn" [disabled]="sauvegarde()" (click)="bordereauRejetId.set(null)">{{ 'modal.cancel' | t }}</button>
            <button type="submit" class="btn btn-primary" [disabled]="motifRejetForm.invalid || sauvegarde()">
              {{ 'conservation.confirm-reject' | t }}
            </button>
          </div>
        </form>
      </app-modal>

      <app-modal [open]="confirmation() !== null" [title]="'conservation.confirm-action' | t"
        (closed)="confirmation.set(null)">
        <p>{{ confirmationMessage() | t }}</p>
        <div class="form-actions">
          <button type="button" class="btn" [disabled]="sauvegarde()" (click)="confirmation.set(null)">{{ 'modal.cancel' | t }}</button>
          <button type="button" class="btn btn-primary" [disabled]="sauvegarde()" (click)="confirmerAction()">
            {{ confirmation()?.kind === 'executer' ? ('conservation.execute' | t) : ('conservation.delete' | t) }}
          </button>
        </div>
      </app-modal>
    </main>
  `,
  styles: `
    :host { display:block; }
    .page { max-width:1440px; padding:2rem clamp(1rem,3vw,2.5rem); }
    .heading,.tabs { display:flex; align-items:center; gap:1rem; margin-bottom:1rem; }
    .kicker { color:var(--brand); font-size:.78rem; font-weight:700; letter-spacing:.08em; text-transform:uppercase; }
    .tabs { flex-wrap:wrap; }
    .form-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:1.25rem 1.4rem; margin:1.25rem 0 1.5rem; }
    .form-grid .field { display:grid; gap:.55rem; margin-bottom:0; }
    .form-grid .field > span { font-size:.88rem; font-weight:600; }
    .form-grid .field input, .form-grid .field select { width:100%; padding:.72rem .9rem; border:1px solid var(--border); border-radius:var(--r-sm); background:var(--surface); color:var(--text); font:inherit; }
    .form-grid button { grid-column:1 / -1; align-self:center; justify-self:center; margin-top:.35rem; }
    .form-actions { grid-column:1 / -1; display:flex; justify-content:flex-end; gap:.7rem; }
    .rows { margin-top:1rem; }
    .row,.board { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:.7rem; padding:.75rem 0; border-top:1px solid var(--border); }
    .board > div { display:grid; gap:.35rem; }
    .board small { color:var(--muted); }
    .board-line,.board-actions { display:flex; flex-wrap:wrap; align-items:center; gap:.45rem; }
    .danger { color:var(--danger); }
    @media(max-width:650px) { .form-grid { grid-template-columns:1fr; } }
  `,
})
export class ConservationComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly service = inject(ConservationService);
  private readonly typesService = inject(TypesDocumentsService);
  private readonly notifications = inject(NotificationService);
  private readonly traductions = inject(TraductionService);

  protected readonly onglet = signal<OngletConservation>('regles');
  protected readonly regles = signal<RegleConservation[]>([]);
  protected readonly emplacements = signal<EmplacementPhysique[]>([]);
  protected readonly bordereaux = signal<BordereauElimination[]>([]);
  protected readonly types = signal<TypeDocumentListe[]>([]);
  protected readonly chargement = signal(false);
  protected readonly sauvegarde = signal(false);
  protected readonly formRegleOuvert = signal(false);
  protected readonly formEmplacementOuvert = signal(false);
  protected readonly formBordereauOuvert = signal(false);
  protected readonly regleIdEdition = signal<number | null>(null);
  protected readonly emplacementIdEdition = signal<number | null>(null);
  protected readonly bordereauIdEdition = signal<number | null>(null);
  protected readonly bordereauRejetId = signal<number | null>(null);
  protected readonly confirmation = signal<ActionConfirmation | null>(null);
  protected readonly confirmationMessage = computed(() => {
    const action = this.confirmation();
    if (!action) return '';
    return action.kind === 'executer'
      ? 'conservation.confirm-execute'
      : 'conservation.confirm-delete';
  });

  protected readonly peutGererRegles = computed(() => this.auth.hasPermission('conservation.gerer'));
  protected readonly peutCreerRegle = computed(() =>
    this.peutGererRegles() && this.auth.hasPermission('type_document.consulter'),
  );
  protected readonly peutGererEmplacements = computed(() => this.auth.hasPermission('emplacements.gerer'));
  protected readonly peutEtablirBordereau = computed(() => this.auth.hasPermission('eliminations.etablir'));
  protected readonly peutValiderBordereau = computed(() => this.auth.hasPermission('eliminations.valider'));
  protected readonly peutExecuterBordereau = computed(() => this.auth.hasPermission('eliminations.executer'));
  protected readonly peutConsulterEliminations = computed(() =>
    this.peutEtablirBordereau() || this.peutValiderBordereau() || this.peutExecuterBordereau(),
  );

  protected readonly regleForm = this.fb.group({
    type_document: [0, [Validators.required, Validators.min(1)]],
    libelle: ['', [Validators.required, Validators.maxLength(150)]],
    duree_annees: [null as number | null, [Validators.min(1)]],
    sort_final: 'conserver' as RegleConservation['sort_final'],
  });
  protected readonly emplacementForm = this.fb.group({
    salle: ['', [Validators.required, Validators.maxLength(50)]],
    rayon: ['', [Validators.required, Validators.maxLength(50)]],
    boite: ['', [Validators.required, Validators.maxLength(50)]],
    etat: 'bon' as EmplacementPhysique['etat'],
  });
  protected readonly bordereauForm = this.fb.group({
    numero: ['', [Validators.required, Validators.maxLength(30)]],
    document: [0, [Validators.required, Validators.min(1)]],
  });
  protected readonly motifRejetForm = this.fb.group({
    motif: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(1000)]],
  });

  constructor() {
    if (this.peutGererRegles()) {
      this.chargerRegles();
      if (this.auth.hasPermission('type_document.consulter')) {
        this.typesService.lister().subscribe({
          next: (page) => this.types.set(page.results),
          error: (err: HttpErrorResponse) =>
            this.notifications.erreur(messageApi(err, 'Impossible de charger les types de document.')),
        });
      }
    } else if (this.peutGererEmplacements()) {
      this.onglet.set('emplacements');
      this.chargerEmplacements();
    } else {
      this.onglet.set('eliminations');
      this.chargerBordereaux();
    }
  }

  protected nomType(id: number): string {
    return this.types().find((type) => type.id === id)?.libelle ?? `#${id}`;
  }

  protected peutDeciderBordereau(bordereau: BordereauElimination): boolean {
    const utilisateur = this.auth.user();
    if (!utilisateur) return false;
    return this.peutValiderBordereau()
      && utilisateur.roles.some((role) => role.code === 'direction')
      && !utilisateur.roles.some((role) => role.code === 'administrateur')
      && utilisateur.id !== bordereau.etabli_par;
  }

  protected estTypeDejaRegle(typeId: number): boolean {
    return this.regles().some((regle) => regle.type_document === typeId);
  }

  protected ouvrirCreationRegle(): void {
    this.regleIdEdition.set(null);
    this.regleForm.reset({
      type_document: 0,
      libelle: '',
      duree_annees: null,
      sort_final: 'conserver',
    });
    this.formRegleOuvert.set(true);
  }

  protected modifierRegle(regle: RegleConservation): void {
    if (!this.peutCreerRegle()) return;
    this.regleIdEdition.set(regle.id);
    this.regleForm.setValue({
      type_document: regle.type_document,
      libelle: regle.libelle,
      duree_annees: regle.duree_annees,
      sort_final: regle.sort_final,
    });
    this.formRegleOuvert.set(true);
  }

  protected fermerFormRegle(): void {
    this.formRegleOuvert.set(false);
    this.regleIdEdition.set(null);
    this.regleForm.reset({
      type_document: 0,
      libelle: '',
      duree_annees: null,
      sort_final: 'conserver',
    });
  }

  protected ouvrirCreationEmplacement(): void {
    this.emplacementIdEdition.set(null);
    this.emplacementForm.reset({ salle: '', rayon: '', boite: '', etat: 'bon' });
    this.formEmplacementOuvert.set(true);
  }

  protected modifierEmplacement(emplacement: EmplacementPhysique): void {
    this.emplacementIdEdition.set(emplacement.id);
    this.emplacementForm.setValue({
      salle: emplacement.salle,
      rayon: emplacement.rayon,
      boite: emplacement.boite,
      etat: emplacement.etat,
    });
    this.formEmplacementOuvert.set(true);
  }

  protected fermerFormEmplacement(): void {
    this.formEmplacementOuvert.set(false);
    this.emplacementIdEdition.set(null);
    this.emplacementForm.reset({ salle: '', rayon: '', boite: '', etat: 'bon' });
  }

  protected ouvrirCreationBordereau(): void {
    this.bordereauIdEdition.set(null);
    this.bordereauForm.reset({ numero: '', document: 0 });
    this.formBordereauOuvert.set(true);
  }

  protected modifierBordereau(bordereau: BordereauElimination): void {
    if (!this.peutEtablirBordereau() || bordereau.statut !== 'brouillon') return;
    this.bordereauIdEdition.set(bordereau.id);
    this.bordereauForm.reset({ numero: bordereau.numero, document: 0 });
    this.formBordereauOuvert.set(true);
  }

  protected fermerFormBordereau(): void {
    this.formBordereauOuvert.set(false);
    this.bordereauIdEdition.set(null);
    this.bordereauForm.reset({ numero: '', document: 0 });
  }

  protected ouvrirOnglet(onglet: OngletConservation): void {
    this.onglet.set(onglet);
    if (onglet === 'regles' && this.peutGererRegles() && this.regles().length === 0) {
      this.chargerRegles();
    } else if (
      onglet === 'emplacements'
      && this.peutGererEmplacements()
      && this.emplacements().length === 0
    ) {
      this.chargerEmplacements();
    } else if (
      onglet === 'eliminations'
      && this.peutConsulterEliminations()
      && this.bordereaux().length === 0
    ) {
      this.chargerBordereaux();
    }
  }

  protected creerRegle(): void {
    if (this.regleForm.invalid || this.sauvegarde()) {
      this.regleForm.markAllAsTouched();
      return;
    }
    const form = this.regleForm.getRawValue();
    const id = this.regleIdEdition();
    this.sauvegarde.set(true);
    const donnees = {
      type_document: form.type_document,
      libelle: form.libelle.trim(),
      duree_annees: form.duree_annees || null,
      sort_final: form.sort_final,
    };
    const requete = id
      ? this.service.modifierRegle(id, donnees)
      : this.service.creerRegle(donnees);
    requete.subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.fermerFormRegle();
        this.notifications.succes(this.traductions.traduire(
          id ? 'conservation.rule-updated' : 'conservation.rule-created',
        ));
        this.chargerRegles();
      },
      error: (err: HttpErrorResponse) => {
        appliquerErreursChamps(err, this.regleForm.controls);
        this.echec(err, 'conservation.error.save');
      },
    });
  }

  protected enregistrerEmplacement(): void {
    if (this.emplacementForm.invalid || this.sauvegarde()) {
      this.emplacementForm.markAllAsTouched();
      return;
    }
    const id = this.emplacementIdEdition();
    this.sauvegarde.set(true);
    const donnees = this.emplacementForm.getRawValue();
    const requete = id
      ? this.service.modifierEmplacement(id, donnees)
      : this.service.creerEmplacement(donnees);
    requete.subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.fermerFormEmplacement();
        this.notifications.succes(this.traductions.traduire(
          id ? 'conservation.location-updated' : 'conservation.location-created',
        ));
        this.chargerEmplacements();
      },
      error: (err: HttpErrorResponse) => {
        appliquerErreursChamps(err, this.emplacementForm.controls);
        this.echec(err, 'conservation.error.save');
      },
    });
  }

  protected enregistrerBordereau(): void {
    const id = this.bordereauIdEdition();
    if (
      (id ? this.bordereauForm.controls.numero.invalid : this.bordereauForm.invalid)
      || this.sauvegarde()
    ) {
      this.bordereauForm.markAllAsTouched();
      return;
    }
    const data = this.bordereauForm.getRawValue();
    this.sauvegarde.set(true);
    const requete = id
      ? this.service.modifierBordereau(id, data.numero.trim())
      : this.service.creerBordereau(data.numero.trim(), data.document);
    requete.subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.fermerFormBordereau();
        this.notifications.succes(this.traductions.traduire(
          id ? 'conservation.board-updated' : 'conservation.board-created',
        ));
        this.chargerBordereaux();
      },
      error: (err: HttpErrorResponse) => {
        appliquerErreursChamps(err, this.bordereauForm.controls);
        this.echec(err, 'conservation.error.save');
      },
    });
  }

  protected agirBordereau(
    bordereau: BordereauElimination,
    action: 'valider' | 'executer',
  ): void {
    this.sauvegarde.set(true);
    const requete = action === 'valider'
      ? this.service.validerBordereau(bordereau.id)
      : this.service.executerBordereau(bordereau.id);
    requete.subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.confirmation.set(null);
        this.notifications.succes(
          this.traductions.traduire(
            action === 'valider' ? 'conservation.board-validated' : 'conservation.board-executed',
          ),
        );
        this.chargerBordereaux();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'conservation.error.action'),
    });
  }

  protected demanderSuppression(
    kind: 'regle' | 'emplacement' | 'bordereau',
    id: number,
  ): void {
    this.confirmation.set({ kind, id });
  }

  protected demanderExecution(bordereau: BordereauElimination): void {
    if (!this.peutExecuterBordereau() || bordereau.statut !== 'valide') return;
    this.confirmation.set({ kind: 'executer', id: bordereau.id });
  }

  protected confirmerAction(): void {
    const action = this.confirmation();
    if (!action || this.sauvegarde()) return;
    if (action.kind === 'executer') {
      const bordereau = this.bordereaux().find((item) => item.id === action.id);
      if (bordereau) this.agirBordereau(bordereau, 'executer');
      return;
    }

    const requete = action.kind === 'regle'
      ? this.service.supprimerRegle(action.id)
      : action.kind === 'emplacement'
        ? this.service.supprimerEmplacement(action.id)
        : this.service.supprimerBordereau(action.id);
    this.sauvegarde.set(true);
    requete.subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.confirmation.set(null);
        this.notifications.succes(this.traductions.traduire(
          action.kind === 'regle'
            ? 'conservation.rule-deleted'
            : action.kind === 'emplacement'
              ? 'conservation.location-deleted'
              : 'conservation.board-deleted',
        ));
        if (action.kind === 'regle') this.chargerRegles();
        else if (action.kind === 'emplacement') this.chargerEmplacements();
        else this.chargerBordereaux();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'conservation.error.action'),
    });
  }

  protected ajouterLigne(
    bordereau: BordereauElimination,
    champ: HTMLInputElement,
  ): void {
    const documentId = Number(champ.value);
    if (
      !this.peutEtablirBordereau()
      || bordereau.statut !== 'brouillon'
      || !Number.isInteger(documentId)
      || documentId < 1
      || this.sauvegarde()
    ) return;
    this.sauvegarde.set(true);
    this.service.ajouterDocumentAuBordereau(bordereau.id, documentId).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        champ.value = '';
        this.notifications.succes(this.traductions.traduire('conservation.line-added'));
        this.chargerBordereaux();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'conservation.error.action'),
    });
  }

  protected supprimerLigne(bordereau: BordereauElimination, ligneId: number): void {
    if (
      !this.peutEtablirBordereau()
      || bordereau.statut !== 'brouillon'
      || this.sauvegarde()
    ) return;
    this.sauvegarde.set(true);
    this.service.supprimerLigneBordereau(ligneId).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.notifications.succes(this.traductions.traduire('conservation.line-deleted'));
        this.chargerBordereaux();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'conservation.error.action'),
    });
  }

  protected ouvrirRejet(bordereau: BordereauElimination): void {
    if (!this.peutDeciderBordereau(bordereau) || bordereau.statut !== 'brouillon') return;
    this.motifRejetForm.reset({ motif: '' });
    this.bordereauRejetId.set(bordereau.id);
  }

  protected confirmerRejet(): void {
    const id = this.bordereauRejetId();
    if (!id || this.motifRejetForm.invalid || this.sauvegarde()) {
      this.motifRejetForm.markAllAsTouched();
      return;
    }
    this.sauvegarde.set(true);
    this.service.rejeterBordereau(id, this.motifRejetForm.controls.motif.value.trim()).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.bordereauRejetId.set(null);
        this.notifications.succes(this.traductions.traduire('conservation.board-rejected'));
        this.chargerBordereaux();
      },
      error: (err: HttpErrorResponse) => {
        this.sauvegarde.set(false);
        appliquerErreursChamps(err, this.motifRejetForm.controls);
        this.notifications.erreur(
          messageApi(err, this.traductions.traduire('conservation.error.action')),
        );
      },
    });
  }

  private chargerRegles(): void {
    this.chargement.set(true);
    this.service.regles().subscribe({
      next: (page) => { this.regles.set(page.results); this.chargement.set(false); },
      error: (err: HttpErrorResponse) => this.echec(err, 'conservation.error.load'),
    });
  }

  private chargerEmplacements(): void {
    this.chargement.set(true);
    this.service.emplacements().subscribe({
      next: (page) => { this.emplacements.set(page.results); this.chargement.set(false); },
      error: (err: HttpErrorResponse) => this.echec(err, 'conservation.error.load'),
    });
  }

  private chargerBordereaux(): void {
    this.chargement.set(true);
    this.service.bordereaux().subscribe({
      next: (page) => { this.bordereaux.set(page.results); this.chargement.set(false); },
      error: (err: HttpErrorResponse) => this.echec(err, 'conservation.error.load'),
    });
  }

  private echec(err: HttpErrorResponse, cle: string): void {
    this.sauvegarde.set(false);
    this.chargement.set(false);
    this.notifications.erreur(
      messageApi(err, this.traductions.traduire(cle)),
    );
  }
}
