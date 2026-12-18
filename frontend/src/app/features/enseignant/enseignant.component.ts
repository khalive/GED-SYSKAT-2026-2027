import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';

import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { IconComponent } from '../../shared/icon/icon.component';
import { StatutDocumentPipe } from '../../shared/statut-document.pipe';
import { TraductionPipe } from '../../shared/traduction.pipe';
import { environment } from '../../../environments/environment';

interface DocumentPvItem {
  id: number;
  reference: string;
  titre: string;
  statut: string;
  annee_document: number | null;
  type_document_libelle?: string;
  date_creation: string;
}

interface DossierPedagogique {
  id: number;
  cote: string;
  intitule: string;
  annee_debut: number | null;
  nb_documents?: number;
}

@Component({
  selector: 'app-enseignant',
  imports: [RouterLink, DatePipe, FormsModule, IconComponent, StatutDocumentPipe, TraductionPipe],
  template: `
    <main class="page">
      <header class="heading">
        <div>
          <span class="kicker">{{ 'enseignant.kicker' | t }}</span>
          <h1 class="titre">{{ 'enseignant.title' | t }}</h1>
          <p class="sous-titre">{{ 'enseignant.subtitle' | t }}</p>
        </div>
        <div class="header-actions">
          <span class="readonly-badge">
            <app-icon name="eye" [size]="15" />
            {{ 'enseignant.readonly' | t }}
          </span>
          <button type="button" class="btn btn-secondary" (click)="charger()" [disabled]="chargement()">
            <app-icon name="refresh" [size]="16" />
            {{ 'enseignant.refresh' | t }}
          </button>
        </div>
      </header>

      <section class="stats-row">
        <div class="stat-card accent-blue">
          <app-icon name="file-text" [size]="28" />
          <div>
            <span class="stat-val">{{ documents().length }}</span>
            <span class="stat-label">{{ 'enseignant.stat.docs' | t }}</span>
          </div>
        </div>
        <div class="stat-card accent-green">
          <app-icon name="check-circle" [size]="28" />
          <div>
            <span class="stat-val">{{ totalValides() }}</span>
            <span class="stat-label">{{ 'enseignant.stat.valides' | t }}</span>
          </div>
        </div>
        <div class="stat-card accent-purple">
          <app-icon name="archive" [size]="28" />
          <div>
            <span class="stat-val">{{ dossiers().length }}</span>
            <span class="stat-label">{{ 'enseignant.stat.dossiers' | t }}</span>
          </div>
        </div>
      </section>

      <section class="card">
        <div class="card-head-row">
          <h2 class="card-titre">{{ 'enseignant.pv.title' | t }}</h2>
          <div class="search-box">
            <app-icon name="search" [size]="16" />
            <input
              type="search"
              [ngModel]="recherche()"
              (ngModelChange)="recherche.set($event)"
              [placeholder]="'enseignant.search.placeholder' | t" />
          </div>
        </div>

        @if (chargement()) {
          <div class="empty-state"><app-icon name="refresh" [size]="28" /><p>{{ 'enseignant.loading' | t }}</p></div>
        } @else if (documentsFiltres().length === 0) {
          <div class="empty-state"><app-icon name="file-text" [size]="28" /><p>{{ 'enseignant.no-docs' | t }}</p></div>
        } @else {
          <div class="table-wrapper">
            <table class="data-table">
              <thead>
                <tr>
                  <th scope="col">{{ 'enseignant.th.ref' | t }}</th>
                  <th scope="col">{{ 'enseignant.th.titre' | t }}</th>
                  <th scope="col">{{ 'enseignant.th.type' | t }}</th>
                  <th scope="col">{{ 'enseignant.th.annee' | t }}</th>
                  <th scope="col">{{ 'enseignant.th.date' | t }}</th>
                  <th scope="col">{{ 'enseignant.th.statut' | t }}</th>
                  <th scope="col">{{ 'enseignant.th.actions' | t }}</th>
                </tr>
              </thead>
              <tbody>
                @for (doc of documentsFiltres(); track doc.id) {
                  <tr>
                    <td><code class="ref">{{ doc.reference }}</code></td>
                    <td><strong>{{ doc.titre }}</strong></td>
                    <td>{{ doc.type_document_libelle || '—' }}</td>
                    <td>{{ doc.annee_document ?? '—' }}</td>
                    <td>{{ doc.date_creation | date:'dd/MM/yyyy' }}</td>
                    <td><span class="chip" [class]="'chip-' + doc.statut">{{ doc.statut | statutDoc }}</span></td>
                    <td>
                      <a [routerLink]="['/documents', doc.id]" class="btn btn-sm btn-primary">
                        <app-icon name="eye" [size]="14" />
                        {{ 'enseignant.action.consulter' | t }}
                      </a>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>

      <section class="card">
        <h2 class="card-titre">{{ 'enseignant.dossiers.title' | t }}</h2>
        @if (dossiers().length === 0) {
          <div class="empty-state"><app-icon name="archive" [size]="28" /><p>{{ 'enseignant.no-dossiers' | t }}</p></div>
        } @else {
          <div class="dossiers-grid">
            @for (d of dossiers(); track d.id) {
              <div class="dossier-item">
                <div class="dossier-icon"><app-icon name="archive" [size]="20" /></div>
                <div class="dossier-info">
                  <code class="ref">{{ d.cote }}</code>
                  <strong>{{ d.intitule }}</strong>
                  <small>{{ d.annee_debut ?? '—' }} · {{ d.nb_documents ?? 0 }} {{ 'enseignant.docs-count' | t }}</small>
                </div>
              </div>
            }
          </div>
        }
      </section>
    </main>
  `,
  styles: [`
    .page { max-width: 1200px; margin: 0 auto; padding: 2rem 1.5rem; }
    .heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; flex-wrap: wrap; margin-bottom: 2rem; }
    .heading h1 { margin: .25rem 0 .5rem; }
    .header-actions { display: flex; align-items: center; gap: .75rem; flex-wrap: wrap; }
    .kicker { font-size: .75rem; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--brand); }
    .sous-titre { margin: 0; color: var(--muted); font-size: .95rem; }
    .readonly-badge { display: inline-flex; align-items: center; gap: .4rem; padding: .35rem .85rem; border-radius: 999px; background: #eff6ff; color: #1d4ed8; font-size: .8rem; font-weight: 600; }

    .stats-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem; margin-bottom: 1.5rem; }
    .stat-card { display: flex; align-items: center; gap: 1rem; background: var(--surface-2); border: 1px solid var(--border); border-radius: 12px; padding: 1.25rem 1.5rem; }
    .stat-val { display: block; font-size: 1.75rem; font-weight: 700; line-height: 1; }
    .stat-label { display: block; font-size: .8rem; color: var(--muted); margin-top: 2px; }
    .accent-blue app-icon { color: #3b82f6; }
    .accent-green app-icon { color: #22c55e; }
    .accent-purple app-icon { color: #a855f7; }

    .card { background: var(--surface-2); border: 1px solid var(--border); border-radius: 12px; padding: 1.5rem; margin-bottom: 1.5rem; }
    .card-titre { margin: 0 0 1rem; font-size: 1rem; font-weight: 600; }
    .card-head-row { display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap; margin-bottom: 1rem; }
    .card-head-row .card-titre { margin-bottom: 0; }

    .search-box { display: flex; align-items: center; gap: .5rem; padding: .4rem .8rem; border: 1px solid var(--border); border-radius: 8px; background: var(--surface-1, #fff); min-width: 240px; }
    .search-box input { border: none; outline: none; background: transparent; width: 100%; font-size: .88rem; color: var(--text); }

    .ref { font-size: .8rem; background: var(--surface-1, #f5f5f5); padding: .15rem .45rem; border-radius: 4px; }

    .chip { display: inline-block; padding: .2rem .65rem; border-radius: 999px; font-size: .75rem; font-weight: 600; background: var(--muted); color: #fff; }
    .chip-valide, .chip-archive { background: #22c55e; }
    .chip-en_cours, .chip-a_valider { background: #3b82f6; }
    .chip-brouillon { background: #9ca3af; }

    .dossiers-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: .85rem; }
    .dossier-item { display: flex; align-items: flex-start; gap: .85rem; padding: 1rem; background: var(--surface-1, #fff); border: 1px solid var(--border); border-radius: 10px; }
    .dossier-icon { color: var(--brand); padding-top: .15rem; }
    .dossier-info strong { display: block; margin: .3rem 0 .15rem; font-size: .92rem; }
    .dossier-info small { color: var(--muted); font-size: .78rem; }

    .btn { display: inline-flex; align-items: center; gap: .4rem; padding: .5rem 1rem; border-radius: 8px; border: none; font-size: .9rem; font-weight: 500; cursor: pointer; text-decoration: none; transition: opacity .15s; }
    .btn-primary { background: var(--brand); color: #fff; }
    .btn-secondary { background: var(--surface-2); border: 1px solid var(--border); color: var(--text); }
    .btn-sm { padding: .3rem .7rem; font-size: .8rem; }
    .empty-state { display: flex; flex-direction: column; align-items: center; gap: .6rem; padding: 2rem; color: var(--muted); text-align: center; }
    .empty-state p { margin: 0; }
  `],
})
export class EnseignantComponent {
  protected readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly notifs = inject(NotificationService);
  private readonly base = environment.apiUrl;

  protected readonly chargement = signal(false);
  protected readonly documents = signal<DocumentPvItem[]>([]);
  protected readonly dossiers = signal<DossierPedagogique[]>([]);
  protected readonly recherche = signal('');

  protected readonly totalValides = computed(
    () => this.documents().filter((d) => d.statut === 'valide' || d.statut === 'archive').length,
  );

  protected readonly documentsFiltres = computed(() => {
    const q = this.recherche().trim().toLowerCase();
    if (!q) return this.documents();
    return this.documents().filter(
      (d) =>
        d.titre.toLowerCase().includes(q) ||
        d.reference.toLowerCase().includes(q) ||
        (d.type_document_libelle ?? '').toLowerCase().includes(q),
    );
  });

  constructor() {
    this.charger();
  }

  protected charger(): void {
    this.chargement.set(true);
    this.http
      .get<{ results?: DossierPedagogique[] } | DossierPedagogique[]>(`${this.base}/dossiers/`)
      .subscribe({
        next: (res) => this.dossiers.set(Array.isArray(res) ? res : (res.results ?? [])),
        error: (err: HttpErrorResponse) =>
          this.notifs.erreur(err.error?.detail ?? 'Erreur lors du chargement des dossiers.'),
      });

    this.http
      .get<{ results?: DocumentPvItem[] } | DocumentPvItem[]>(`${this.base}/documents/`)
      .pipe(finalize(() => this.chargement.set(false)))
      .subscribe({
        next: (res) => this.documents.set(Array.isArray(res) ? res : (res.results ?? [])),
        error: (err: HttpErrorResponse) =>
          this.notifs.erreur(err.error?.detail ?? 'Erreur lors du chargement des PV et notes.'),
      });
  }
}
