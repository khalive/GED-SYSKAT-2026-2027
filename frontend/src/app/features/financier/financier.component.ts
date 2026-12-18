import { CurrencyPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize } from 'rxjs';

import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { TraductionService } from '../../core/services/traduction.service';
import { appliquerErreursChamps, messageApi } from '../../core/utils/http-erreur';
import { FieldErrorComponent } from '../../shared/field-error/field-error.component';
import { IconComponent } from '../../shared/icon/icon.component';
import { ModalComponent } from '../../shared/modal/modal.component';
import { TraductionPipe } from '../../shared/traduction.pipe';
import { Paiement } from '../workflow/workflow.models';
import { WorkflowService } from '../workflow/workflow.service';

type FiltreStatut = '' | 'en_attente' | 'valide' | 'refuse';

@Component({
  selector: 'app-financier',
  imports: [CurrencyPipe, ReactiveFormsModule, IconComponent, ModalComponent, FieldErrorComponent, TraductionPipe],
  template: `
    <main class="page">
      <header class="heading">
        <div>
          <span class="kicker">{{ 'financier.kicker' | t }}</span>
          <h1 class="titre">{{ 'financier.title' | t }}</h1>
          <p class="sous-titre">{{ 'financier.subtitle' | t }}</p>
        </div>
        <button type="button" class="btn btn-secondary" (click)="charger()" [disabled]="chargement()">
          <app-icon name="refresh" [size]="16" />
          {{ 'financier.refresh' | t }}
        </button>
      </header>

      <section class="stats-row">
        <div class="stat-card accent-amber">
          <app-icon name="inbox" [size]="28" />
          <div>
            <span class="stat-val">{{ nbAttente() }}</span>
            <span class="stat-label">{{ 'financier.stat.attente' | t }}</span>
          </div>
        </div>
        <div class="stat-card accent-green">
          <app-icon name="check-circle" [size]="28" />
          <div>
            <span class="stat-val">{{ nbValides() }}</span>
            <span class="stat-label">{{ 'financier.stat.valides' | t }}</span>
          </div>
        </div>
        <div class="stat-card accent-red">
          <app-icon name="x" [size]="28" />
          <div>
            <span class="stat-val">{{ nbRefuses() }}</span>
            <span class="stat-label">{{ 'financier.stat.refuses' | t }}</span>
          </div>
        </div>
        <div class="stat-card accent-blue">
          <app-icon name="file-text" [size]="28" />
          <div>
            <span class="stat-val">{{ totalMontant() | currency:'MRU':'symbol':'1.0-0' }}</span>
            <span class="stat-label">{{ 'financier.stat.total' | t }}</span>
          </div>
        </div>
      </section>

      <section class="section-card">
        <div class="filtres-grille">
          <label class="field">
            <span>{{ 'documents.search' | t }}</span>
            <input class="sans-icone" type="search" [value]="recherche()"
                   [placeholder]="'financier.search-placeholder' | t"
                   (input)="recherche.set(lireValeur($event))" />
          </label>
          <label class="field">
            <span>{{ 'financier.th.mode' | t }}</span>
            <select [value]="filtreMode()" (change)="filtreMode.set(lireValeur($event)); appliquerFiltres()">
              <option value="">{{ 'financier.mode-all' | t }}</option>
              <option value="mobile_money">Mobile Money</option>
              <option value="virement">Virement</option>
              <option value="especes">Espèces</option>
            </select>
          </label>
          <label class="field">
            <span>{{ 'audit.from' | t }}</span>
            <input class="sans-icone" type="date" [value]="filtreDate()"
                   (change)="filtreDate.set(lireValeur($event)); appliquerFiltres()" />
          </label>
          <button type="button" class="btn btn-secondary" (click)="appliquerFiltres()">
            {{ 'documents.apply' | t }}
          </button>
        </div>

        <div class="filtres-bar">
          <span class="filtres-label">{{ 'financier.filter' | t }}</span>
          <div class="filtres-btns">
            @for (f of filtres; track f.val) {
              <button
                type="button"
                class="filtre-btn"
                [class.actif]="filtreActif() === f.val"
                (click)="filtreActif.set(f.val); appliquerFiltres()">
                {{ f.label | t }}
              </button>
            }
          </div>
        </div>
      </section>

      @if (erreur()) {
        <p class="alert alert-error" role="alert">{{ erreur() }}</p>
      }

      <section class="section-card">
        <div class="section-header">
          <app-icon name="list" [size]="20" />
          <h2>{{ 'financier.pending.title' | t }}</h2>
          <span class="badge badge-blue">{{ paiements().length }}</span>
        </div>

        @if (chargement()) {
          <div class="etat-vide" aria-live="polite"><app-icon name="refresh" [size]="32" /><p>{{ 'financier.loading' | t }}</p></div>
        } @else if (paiements().length === 0) {
          <div class="etat-vide"><app-icon name="inbox" [size]="32" /><p>{{ 'financier.no-data' | t }}</p></div>
        } @else {
          <div class="table-wrapper">
            <table class="data-table">
              <thead>
                <tr>
                  <th scope="col">{{ 'financier.th.demande' | t }}</th>
                  <th scope="col">{{ 'financier.th.montant' | t }}</th>
                  <th scope="col">{{ 'financier.th.mode' | t }}</th>
                  <th scope="col">{{ 'financier.th.recu' | t }}</th>
                  <th scope="col">{{ 'financier.th.statut' | t }}</th>
                  <th scope="col">{{ 'financier.th.actions' | t }}</th>
                </tr>
              </thead>
              <tbody>
                @for (p of paiements(); track p.id) {
                  <tr>
                    <td><span class="ref-badge">{{ p.demande_numero }}</span></td>
                    <td><strong class="montant">{{ p.montant | currency:'MRU':'symbol':'1.0-0' }}</strong></td>
                    <td><span class="chip chip-mode">{{ labelMode(p.mode) }}</span></td>
                    <td class="recu">{{ p.numero_recu || p.reference_externe || '—' }}</td>
                    <td>
                      <span class="chip" [class]="'chip-' + p.statut">
                        {{ labelStatut(p.statut) | t }}
                      </span>
                    </td>
                    <td class="actions-cell">
                      @if (p.statut === 'en_attente') {
                        @if (p.mode === 'bankily') {
                          <small>{{ 'financier.bankily.awaiting-provider' | t }}</small>
                        } @else {
                          <button
                            type="button"
                            class="btn btn-primary btn-sm"
                            [disabled]="actionEnCours().has(p.id)"
                            (click)="ouvrirVerification(p)">
                            <app-icon name="check" [size]="14" />
                            {{ 'financier.action.verify' | t }}
                          </button>
                        }
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <nav class="pagination">
            <button type="button" class="btn btn-secondary btn-sm" [disabled]="page() <= 1 || chargement()"
                    (click)="changerPage(page() - 1)">{{ 'documents.previous' | t }}</button>
            <span>{{ 'documents.page' | t }} {{ page() }}</span>
            <button type="button" class="btn btn-secondary btn-sm" [disabled]="!pageSuivante() || chargement()"
                    (click)="changerPage(page() + 1)">{{ 'documents.next' | t }}</button>
          </nav>
        }
      </section>

      <app-modal
        [open]="paiementSelectionne() !== null"
        [title]="'financier.verify-modal-title' | t"
        (closed)="fermerVerification()">
        @if (paiementSelectionne(); as p) {
          <div class="verify-details">
            <p><strong>{{ 'financier.th.demande' | t }} :</strong> <span class="ref-badge">{{ p.demande_numero }}</span></p>
            <p><strong>{{ 'financier.th.montant' | t }} :</strong> <strong class="montant">{{ p.montant | currency:'MRU':'symbol':'1.0-0' }}</strong></p>
            <p><strong>{{ 'financier.th.mode' | t }} :</strong> {{ labelMode(p.mode) }}</p>
            <p><strong>{{ 'financier.th.recu' | t }} :</strong> <code class="recu">{{ p.numero_recu || p.reference_externe || '—' }}</code></p>
          </div>

          <form [formGroup]="refusForm" (ngSubmit)="refuserSelection()" novalidate>
            <label class="field">
              <span>{{ 'financier.refuse-reason' | t }}</span>
              <textarea rows="3" formControlName="motif" [placeholder]="'placeholder.reason' | t"></textarea>
              <app-field-error [control]="refusForm.controls.motif" />
            </label>

            <div class="actions">
              <button type="button" class="btn btn-danger"
                      [disabled]="refusForm.invalid || actionEnCours().has(p.id)"
                      (click)="refuserSelection()">
                <app-icon name="x" [size]="14" />
                {{ 'financier.action.refuser' | t }}
              </button>
              <button type="button" class="btn btn-secondary"
                      [disabled]="actionEnCours().has(p.id)"
                      (click)="fermerVerification()">
                {{ 'modal.cancel' | t }}
              </button>
              <button type="button" class="btn btn-success"
                      [disabled]="actionEnCours().has(p.id)"
                      (click)="validerSelection()">
                <app-icon name="check" [size]="14" />
                {{ 'financier.action.validate' | t }}
              </button>
            </div>
          </form>
        }
      </app-modal>
    </main>
  `,
  styles: [`
    .page { padding: 2rem; max-width: 1200px; margin: 0 auto; }
    .heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; margin-bottom: 2rem; flex-wrap: wrap; }
    .kicker { display: block; font-size: .75rem; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--brand, #2563eb); margin-bottom: .25rem; }
    .titre { font-size: 1.75rem; font-weight: 700; margin: 0 0 .25rem; color: var(--text, #111); }
    .sous-titre { margin: 0; color: var(--muted, #6b7280); font-size: .9rem; }

    .stats-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem; margin-bottom: 1.75rem; }
    .stat-card {
      display: flex; align-items: center; gap: 1rem; padding: 1.25rem 1.5rem;
      background: var(--surface, #fff); border-radius: 12px;
      border: 1px solid var(--border, #e5e7eb); border-inline-start: 4px solid transparent;
    }
    .stat-card.accent-amber { border-color: #f59e0b; color: #d97706; }
    .stat-card.accent-green { border-color: #22c55e; color: #16a34a; }
    .stat-card.accent-red   { border-color: #ef4444; color: #dc2626; }
    .stat-card.accent-blue  { border-color: #3b82f6; color: #2563eb; }
    .stat-val { display: block; font-size: 1.5rem; font-weight: 800; line-height: 1; color: var(--text, #111); }
    .stat-label { font-size: .78rem; color: var(--muted, #6b7280); margin-top: .2rem; }

    .filtres-grille { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); align-items: end; gap: .75rem 1rem; margin-bottom: 1rem; }
    .filtres-bar { display: flex; align-items: center; gap: .75rem; flex-wrap: wrap; }
    .filtres-label { font-size: .85rem; font-weight: 600; color: var(--muted, #6b7280); }
    .filtres-btns { display: flex; gap: .5rem; flex-wrap: wrap; }
    .filtre-btn {
      padding: .35rem .9rem; border-radius: 999px; border: 1.5px solid var(--border, #e5e7eb);
      background: transparent; cursor: pointer; font-size: .82rem; font-weight: 500;
      color: var(--muted, #6b7280); transition: all .15s;
    }
    .filtre-btn.actif { background: var(--brand, #2563eb); border-color: var(--brand, #2563eb); color: #fff; }

    .section-card {
      background: var(--surface, #fff); border-radius: 12px;
      border: 1px solid var(--border, #e5e7eb); padding: 1.5rem; margin-bottom: 1.5rem;
    }
    .section-header { display: flex; align-items: center; gap: .6rem; margin-bottom: 1.25rem; }
    .section-header h2 { font-size: 1rem; font-weight: 700; margin: 0; color: var(--text, #111); flex: 1; }
    .badge { padding: .15rem .6rem; border-radius: 999px; font-size: .72rem; font-weight: 700; }
    .badge-blue  { background: #dbeafe; color: #2563eb; }
    .recu { font-family: monospace; font-size: .82rem; }
    .montant { color: var(--brand, #2563eb); font-weight: 700; }
    .ref-badge { background: var(--brand-soft, #eff6ff); color: var(--brand, #1d4ed8); padding: .2rem .55rem; border-radius: 6px; font-size: .78rem; font-weight: 600; font-family: monospace; }

    .chip { display: inline-block; padding: .2rem .65rem; border-radius: 999px; font-size: .75rem; font-weight: 600; }
    .chip-mode { background: var(--surface-2, #f3f4f6); color: var(--text, #374151); }
    .chip-en_attente { background: #fef3c7; color: #d97706; }
    .chip-valide     { background: #dcfce7; color: #16a34a; }
    .chip-refuse     { background: #fee2e2; color: #dc2626; }

    .actions-cell { display: flex; gap: .5rem; }
    .btn { display: inline-flex; align-items: center; gap: .4rem; padding: .5rem 1rem; border-radius: 8px; border: none; cursor: pointer; font-size: .875rem; font-weight: 600; }
    .btn:disabled { opacity: .5; cursor: not-allowed; }
    .btn-primary { background: var(--brand, #2563eb); color: #fff; }
    .btn-secondary { background: var(--surface-2, #f3f4f6); color: var(--text, #374151); }
    .btn-success { background: #22c55e; color: #fff; }
    .btn-danger  { background: #ef4444; color: #fff; }
    .btn-sm { padding: .3rem .7rem; font-size: .8rem; }
    .pagination { display: flex; justify-content: flex-end; align-items: center; gap: .75rem; margin-top: 1rem; }
    .verify-details { display: grid; gap: .4rem; margin-bottom: .5rem; }
    .verify-details p { margin: 0; }
    .etat-vide { display: flex; flex-direction: column; align-items: center; gap: .75rem; padding: 3rem 1rem; color: var(--muted, #6b7280); text-align: center; }

    @media (max-width: 720px) {
      .page { padding: 1rem; }
      .filtres-grille { grid-template-columns: 1fr; }
      .stats-row { grid-template-columns: 1fr 1fr; }
    }
  `],
})
export class FinancierComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  protected readonly auth = inject(AuthService);
  private readonly workflow = inject(WorkflowService);
  private readonly notifs = inject(NotificationService);
  private readonly traductions = inject(TraductionService);

  protected readonly paiements = signal<Paiement[]>([]);
  protected readonly chargement = signal(false);
  protected readonly erreur = signal('');
  protected readonly actionEnCours = signal<Set<number>>(new Set());
  protected readonly filtreActif = signal<FiltreStatut>('');
  protected readonly filtreMode = signal('');
  protected readonly filtreDate = signal('');
  protected readonly recherche = signal('');
  protected readonly page = signal(1);
  protected readonly pageSuivante = signal(false);
  protected readonly paiementSelectionne = signal<Paiement | null>(null);

  protected readonly refusForm = this.fb.group({
    motif: ['', [Validators.required, Validators.maxLength(500)]],
  });

  protected readonly filtres: { val: FiltreStatut; label: string }[] = [
    { val: '',           label: 'financier.filter.tous' },
    { val: 'en_attente', label: 'financier.filter.attente' },
    { val: 'valide',     label: 'financier.filter.valides' },
    { val: 'refuse',     label: 'financier.filter.refuses' },
  ];

  protected readonly nbAttente = computed(() => this.paiements().filter((p) => p.statut === 'en_attente').length);
  protected readonly nbValides = computed(() => this.paiements().filter((p) => p.statut === 'valide').length);
  protected readonly nbRefuses = computed(() => this.paiements().filter((p) => p.statut === 'refuse').length);
  protected readonly totalMontant = computed(() =>
    this.paiements()
      .filter((p) => p.statut === 'valide')
      .reduce((sum, p) => sum + parseFloat(p.montant), 0),
  );

  constructor() {
    this.charger();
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

  protected changerPage(nouvellePage: number): void {
    this.page.set(nouvellePage);
    this.charger();
  }

  protected charger(): void {
    this.chargement.set(true);
    this.erreur.set('');
    this.workflow
      .listerPaiements({
        page: this.page(),
        statut: this.filtreActif(),
        mode: this.filtreMode(),
        date: this.filtreDate(),
        search: this.recherche().trim(),
      })
      .pipe(finalize(() => this.chargement.set(false)))
      .subscribe({
        next: (res) => {
          this.paiements.set(res.results ?? []);
          this.pageSuivante.set(res.next !== null);
        },
        error: (err: HttpErrorResponse) => {
          const msg = messageApi(err, this.traductions.traduire('financier.error.load'));
          this.erreur.set(msg);
          this.notifs.erreur(msg);
        },
      });
  }

  protected ouvrirVerification(paiement: Paiement): void {
    this.paiementSelectionne.set(paiement);
    this.refusForm.reset({ motif: '' });
  }

  protected fermerVerification(): void {
    if (this.actionEnCours().size > 0) return;
    this.paiementSelectionne.set(null);
    this.refusForm.reset({ motif: '' });
  }

  protected validerSelection(): void {
    const p = this.paiementSelectionne();
    if (!p || this.actionEnCours().has(p.id)) return;
    this.marquerEnCours(p.id);
    this.workflow
      .validerPaiement(p.id)
      .pipe(finalize(() => this.retirerEnCours(p.id)))
      .subscribe({
        next: (updated) => {
          this.mettreAJour(updated);
          this.paiementSelectionne.set(null);
          this.notifs.succes(this.traductions.traduire('financier.validated-ok'));
        },
        error: (err: HttpErrorResponse) => {
          this.notifs.erreur(messageApi(err, 'Échec de la validation.'));
        },
      });
  }

  protected refuserSelection(): void {
    const p = this.paiementSelectionne();
    if (!p || this.actionEnCours().has(p.id)) return;
    if (this.refusForm.invalid) {
      this.refusForm.markAllAsTouched();
      return;
    }
    const motif = this.refusForm.controls.motif.value.trim();
    this.marquerEnCours(p.id);
    this.workflow
      .refuserPaiement(p.id, motif)
      .pipe(finalize(() => this.retirerEnCours(p.id)))
      .subscribe({
        next: (updated) => {
          this.mettreAJour(updated);
          this.paiementSelectionne.set(null);
          this.refusForm.reset({ motif: '' });
          this.notifs.succes(this.traductions.traduire('financier.refused-ok'));
        },
        error: (err: HttpErrorResponse) => {
          appliquerErreursChamps(err, this.refusForm.controls);
          this.notifs.erreur(messageApi(err, 'Échec du refus.'));
        },
      });
  }

  protected labelMode(mode: Paiement['mode']): string {
    const labels: Record<Paiement['mode'], string> = {
      especes: 'Espèces',
      virement: 'Virement',
      mobile_money: 'Mobile Money',
      bankily: 'Bankily (En ligne)',
    };
    return labels[mode] ?? mode;
  }

  protected labelStatut(statut: Paiement['statut']): string {
    const map: Record<Paiement['statut'], string> = {
      en_attente: 'financier.statut.attente',
      valide:     'financier.statut.valide',
      refuse:     'financier.statut.refuse',
      annule:     'financier.statut.annule',
      expire:     'financier.statut.expire',
    };
    return map[statut] ?? statut;
  }

  private marquerEnCours(id: number): void {
    const s = new Set(this.actionEnCours());
    s.add(id);
    this.actionEnCours.set(s);
  }

  private retirerEnCours(id: number): void {
    const s = new Set(this.actionEnCours());
    s.delete(id);
    this.actionEnCours.set(s);
  }

  private mettreAJour(updated: Paiement): void {
    this.paiements.update((list) =>
      list.map((p) => (p.id === updated.id ? updated : p)),
    );
  }
}
