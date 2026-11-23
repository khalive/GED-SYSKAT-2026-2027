import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';

import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { TraductionService } from '../../core/services/traduction.service';
import { messageApi } from '../../core/utils/http-erreur';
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

@Component({
  selector: 'app-conservation',
  imports: [ReactiveFormsModule, TraductionPipe],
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
          <h2 class="card-titre">{{ 'conservation.rules' | t }}</h2>
          @if (peutCreerRegle()) {
            <form class="form-grid" [formGroup]="regleForm" (ngSubmit)="creerRegle()">
              <label class="field"><span>{{ 'conservation.document-type' | t }}</span>
                <select formControlName="type_document">
                  <option [ngValue]="0">{{ 'conservation.choose-type' | t }}</option>
                  @for (type of types(); track type.id) {
                    <option [ngValue]="type.id">{{ type.libelle }} ({{ type.code }})</option>
                  }
                </select>
              </label>
              <label class="field"><span>{{ 'conservation.rule-name' | t }}</span>
                <input class="sans-icone" formControlName="libelle" maxlength="150" /></label>
              <label class="field"><span>{{ 'conservation.years' | t }}</span>
                <input class="sans-icone" type="number" min="1" formControlName="duree_annees" /></label>
              <label class="field"><span>{{ 'conservation.final-destiny' | t }}</span>
                <select formControlName="sort_final">
                  <option value="conserver">{{ 'conservation.keep' | t }}</option>
                  <option value="eliminer">{{ 'conservation.destroy' | t }}</option>
                  <option value="verser">{{ 'conservation.transfer' | t }}</option>
                </select>
              </label>
              <button class="btn btn-primary" type="submit"
                      [disabled]="regleForm.invalid || sauvegarde()">{{ 'conservation.add-rule' | t }}</button>
            </form>
          } @else if (peutGererRegles()) {
            <p class="muted">{{ 'conservation.types-permission-required' | t }}</p>
          }
          @if (chargement()) { <p class="muted" aria-live="polite">{{ 'documents.loading' | t }}</p> }
          @else if (regles().length === 0) { <p class="muted">{{ 'conservation.no-rules' | t }}</p> }
          <div class="rows">
            @for (regle of regles(); track regle.id) {
              <article class="row"><strong>{{ nomType(regle.type_document) }}</strong>
                <span>{{ regle.libelle }}</span>
                <span>{{ regle.duree_annees ?? ('conservation.unlimited' | t) }}</span>
                <span class="chip">{{ ('conservation.destiny.' + regle.sort_final) | t }}</span>
              </article>
            }
          </div>
        </section>
      }

      @if (onglet() === 'emplacements' && peutGererEmplacements()) {
        <section class="card">
          <h2 class="card-titre">{{ 'conservation.locations' | t }}</h2>
          <form class="form-grid" [formGroup]="emplacementForm" (ngSubmit)="creerEmplacement()">
            <label class="field"><span>{{ 'conservation.room' | t }}</span>
              <input class="sans-icone" formControlName="salle" maxlength="50" /></label>
            <label class="field"><span>{{ 'conservation.shelf' | t }}</span>
              <input class="sans-icone" formControlName="rayon" maxlength="50" /></label>
            <label class="field"><span>{{ 'conservation.box' | t }}</span>
              <input class="sans-icone" formControlName="boite" maxlength="50" /></label>
            <label class="field"><span>{{ 'conservation.condition' | t }}</span>
              <select formControlName="etat">
                <option value="bon">{{ 'conservation.condition.good' | t }}</option>
                <option value="moyen">{{ 'conservation.condition.medium' | t }}</option>
                <option value="degrade">{{ 'conservation.condition.damaged' | t }}</option>
                <option value="critique">{{ 'conservation.condition.critical' | t }}</option>
              </select>
            </label>
            <button class="btn btn-primary" type="submit"
                    [disabled]="emplacementForm.invalid || sauvegarde()">{{ 'conservation.add-location' | t }}</button>
          </form>
          @if (chargement()) { <p class="muted" aria-live="polite">{{ 'documents.loading' | t }}</p> }
          @else if (emplacements().length === 0) { <p class="muted">{{ 'conservation.no-locations' | t }}</p> }
          <div class="rows">
            @for (emplacement of emplacements(); track emplacement.id) {
              <article class="row">
                <strong>{{ emplacement.salle }} / {{ emplacement.rayon }} / {{ emplacement.boite }}</strong>
                <span class="chip">{{ ('conservation.condition.' + emplacement.etat) | t }}</span>
                <span>{{ emplacement.nombre_documents }} {{ 'conservation.documents-count' | t }}</span>
              </article>
            }
          </div>
        </section>
      }

      @if (onglet() === 'eliminations' && peutConsulterEliminations()) {
        <section class="card">
          <h2 class="card-titre">{{ 'conservation.eliminations' | t }}</h2>
          @if (peutEtablirBordereau()) {
            <form class="form-grid" [formGroup]="bordereauForm" (ngSubmit)="creerBordereau()">
              <label class="field"><span>{{ 'conservation.board-number' | t }}</span>
                <input class="sans-icone" formControlName="numero" maxlength="30" /></label>
              <label class="field"><span>{{ 'conservation.document-id' | t }}</span>
                <input class="sans-icone" type="number" min="1" formControlName="document" /></label>
              <button class="btn btn-primary" type="submit"
                      [disabled]="bordereauForm.invalid || sauvegarde()">{{ 'conservation.create-board' | t }}</button>
            </form>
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
                    <small>{{ ligne.document_reference }}</small>
                  }
                </div>
                @if (bordereau.statut === 'brouillon' && peutValiderBordereau()) {
                  <button class="btn btn-secondary" type="button"
                          [disabled]="sauvegarde()" (click)="agirBordereau(bordereau, 'valider')">
                    {{ 'conservation.validate' | t }}
                  </button>
                }
                @if (bordereau.statut === 'valide' && peutExecuterBordereau()) {
                  <button class="btn btn-secondary danger" type="button"
                          [disabled]="sauvegarde()" (click)="agirBordereau(bordereau, 'executer')">
                    {{ 'conservation.execute' | t }}
                  </button>
                }
              </article>
            }
          </div>
        </section>
      }
    </main>
  `,
  styles: `
    :host { display:block; }
    .page { max-width:1440px; padding:2rem clamp(1rem,3vw,2.5rem); }
    .heading,.tabs { display:flex; align-items:center; gap:1rem; margin-bottom:1rem; }
    .kicker { color:var(--brand); font-size:.78rem; font-weight:700; letter-spacing:.08em; text-transform:uppercase; }
    .tabs { flex-wrap:wrap; }
    .form-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:0 1rem; margin:1rem 0; }
    .form-grid button { align-self:center; justify-self:start; }
    .rows { margin-top:1rem; }
    .row,.board { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:.7rem; padding:.75rem 0; border-top:1px solid var(--border); }
    .board > div { display:grid; gap:.35rem; }
    .board small { color:var(--muted); }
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
    if (this.regleForm.invalid) return;
    const form = this.regleForm.getRawValue();
    this.sauvegarde.set(true);
    this.service.creerRegle({
      type_document: form.type_document,
      libelle: form.libelle.trim(),
      duree_annees: form.duree_annees || null,
      sort_final: form.sort_final,
    }).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.notifications.succes(this.traductions.traduire('conservation.rule-created'));
        this.regleForm.reset({ type_document: 0, libelle: '', duree_annees: null, sort_final: 'conserver' });
        this.chargerRegles();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'conservation.error.save'),
    });
  }

  protected creerEmplacement(): void {
    if (this.emplacementForm.invalid) return;
    this.sauvegarde.set(true);
    this.service.creerEmplacement(this.emplacementForm.getRawValue()).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.notifications.succes(this.traductions.traduire('conservation.location-created'));
        this.emplacementForm.reset({ salle: '', rayon: '', boite: '', etat: 'bon' });
        this.chargerEmplacements();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'conservation.error.save'),
    });
  }

  protected creerBordereau(): void {
    if (this.bordereauForm.invalid) return;
    const data = this.bordereauForm.getRawValue();
    this.sauvegarde.set(true);
    this.service.creerBordereau(data.numero.trim(), data.document).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.notifications.succes(this.traductions.traduire('conservation.board-created'));
        this.bordereauForm.reset({ numero: '', document: 0 });
        this.chargerBordereaux();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'conservation.error.save'),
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
