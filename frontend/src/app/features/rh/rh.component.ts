import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';

import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { IconComponent } from '../../shared/icon/icon.component';
import { StatutDocumentPipe } from '../../shared/statut-document.pipe';
import { TraductionPipe } from '../../shared/traduction.pipe';
import { environment } from '../../../environments/environment';

interface DossierItem {
  id: number;
  cote: string;
  intitule: string;
  annee_debut: number | null;
  nb_documents?: number;
}

interface DocumentItem {
  id: number;
  reference: string;
  titre: string;
  statut: string;
  type_document_libelle?: string;
  date_creation: string;
}

@Component({
  selector: 'app-rh',
  imports: [RouterLink, DatePipe, IconComponent, StatutDocumentPipe, TraductionPipe],
  template: `
    <main class="page">
      <header class="heading">
        <div>
          <span class="kicker">{{ 'rh.kicker' | t }}</span>
          <h1 class="titre">{{ 'rh.title' | t }}</h1>
          <p class="sous-titre">{{ 'rh.subtitle' | t }}</p>
        </div>
        <div class="header-actions">
          <button type="button" class="btn btn-secondary" (click)="charger()" [disabled]="chargement()">
            <app-icon name="refresh" [size]="16" />
            {{ 'rh.refresh' | t }}
          </button>
          @if (auth.hasPermission('document.creer')) {
            <a routerLink="/documents" class="btn btn-primary">
              <app-icon name="file-plus" [size]="16" />
              {{ 'rh.action.new-doc' | t }}
            </a>
          }
        </div>
      </header>

      <section class="stats-row">
        <div class="stat-card accent-blue">
          <app-icon name="archive" [size]="28" />
          <div>
            <span class="stat-val">{{ totalDossiers() }}</span>
            <span class="stat-label">{{ 'rh.stat.dossiers' | t }}</span>
          </div>
        </div>
        <div class="stat-card accent-green">
          <app-icon name="file-text" [size]="28" />
          <div>
            <span class="stat-val">{{ totalDocuments() }}</span>
            <span class="stat-label">{{ 'rh.stat.docs' | t }}</span>
          </div>
        </div>
        <div class="stat-card accent-amber">
          <app-icon name="edit" [size]="28" />
          <div>
            <span class="stat-val">{{ totalBrouillons() }}</span>
            <span class="stat-label">{{ 'rh.stat.brouillons' | t }}</span>
          </div>
        </div>
        <div class="stat-card accent-purple">
          <app-icon name="users" [size]="28" />
          <div>
            <span class="stat-val">{{ totalValides() }}</span>
            <span class="stat-label">{{ 'rh.stat.valides' | t }}</span>
          </div>
        </div>
      </section>

      <section class="card">
        <h2 class="card-titre">{{ 'rh.quick-actions' | t }}</h2>
        <div class="actions-grid">
          <a routerLink="/documents/dossiers" class="action-btn">
            <app-icon name="archive" [size]="22" />
            <span>{{ 'rh.action.dossiers' | t }}</span>
          </a>
          <a routerLink="/documents" class="action-btn">
            <app-icon name="file-text" [size]="22" />
            <span>{{ 'rh.action.docs' | t }}</span>
          </a>
          @if (auth.hasPermission('document.creer')) {
            <a routerLink="/documents" class="action-btn">
              <app-icon name="file-plus" [size]="22" />
              <span>{{ 'rh.action.new-doc' | t }}</span>
            </a>
          }
          <a routerLink="/documents/types" class="action-btn">
            <app-icon name="list" [size]="22" />
            <span>{{ 'rh.action.types' | t }}</span>
          </a>
        </div>
      </section>

      <section class="card">
        <div class="card-head-row">
          <h2 class="card-titre">{{ 'rh.dossiers.title' | t }}</h2>
          <a routerLink="/documents/dossiers" class="lien">{{ 'rh.see-all' | t }}</a>
        </div>
        @if (chargement()) {
          <div class="empty-state"><app-icon name="refresh" [size]="28" /><p>{{ 'rh.loading' | t }}</p></div>
        } @else if (dossiers().length === 0) {
          <div class="empty-state"><app-icon name="archive" [size]="28" /><p>{{ 'rh.no-dossiers' | t }}</p></div>
        } @else {
          <div class="table-wrapper">
            <table class="data-table">
              <thead>
                <tr>
                  <th scope="col">{{ 'rh.th.cote' | t }}</th>
                  <th scope="col">{{ 'rh.th.intitule' | t }}</th>
                  <th scope="col">{{ 'rh.th.annee' | t }}</th>
                  <th scope="col">{{ 'rh.th.nb-docs' | t }}</th>
                  <th scope="col">{{ 'rh.th.actions' | t }}</th>
                </tr>
              </thead>
              <tbody>
                @for (d of dossiers().slice(0, 8); track d.id) {
                  <tr>
                    <td><code class="ref">{{ d.cote }}</code></td>
                    <td><strong>{{ d.intitule }}</strong></td>
                    <td>{{ d.annee_debut ?? '—' }}</td>
                    <td><span class="chip chip-neutral">{{ d.nb_documents ?? 0 }}</span></td>
                    <td>
                      <a [routerLink]="['/documents']" [queryParams]="{ dossier: d.id }" class="btn btn-sm btn-secondary">
                        {{ 'rh.action.ouvrir' | t }}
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
        <div class="card-head-row">
          <h2 class="card-titre">{{ 'rh.docs.title' | t }}</h2>
          <a routerLink="/documents" class="lien">{{ 'rh.see-all' | t }}</a>
        </div>
        @if (chargement()) {
          <div class="empty-state"><app-icon name="refresh" [size]="28" /><p>{{ 'rh.loading' | t }}</p></div>
        } @else if (documents().length === 0) {
          <div class="empty-state"><app-icon name="file-text" [size]="28" /><p>{{ 'rh.no-docs' | t }}</p></div>
        } @else {
          <div class="table-wrapper">
            <table class="data-table">
              <thead>
                <tr>
                  <th scope="col">{{ 'rh.th.ref' | t }}</th>
                  <th scope="col">{{ 'rh.th.titre' | t }}</th>
                  <th scope="col">{{ 'rh.th.type' | t }}</th>
                  <th scope="col">{{ 'rh.th.date' | t }}</th>
                  <th scope="col">{{ 'rh.th.statut' | t }}</th>
                  <th scope="col">{{ 'rh.th.actions' | t }}</th>
                </tr>
              </thead>
              <tbody>
                @for (doc of documents().slice(0, 8); track doc.id) {
                  <tr>
                    <td><code class="ref">{{ doc.reference }}</code></td>
                    <td><strong>{{ doc.titre }}</strong></td>
                    <td>{{ doc.type_document_libelle || '—' }}</td>
                    <td>{{ doc.date_creation | date:'dd/MM/yyyy' }}</td>
                    <td><span class="chip" [class]="'chip-' + doc.statut">{{ doc.statut | statutDoc }}</span></td>
                    <td>
                      <a [routerLink]="['/documents', doc.id]" class="btn btn-sm btn-secondary">
                        {{ 'rh.action.consulter' | t }}
                      </a>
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
    .header-actions { display: flex; gap: .75rem; flex-wrap: wrap; }
    .kicker { font-size: .75rem; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--brand); }
    .sous-titre { margin: 0; color: var(--muted); font-size: .95rem; }

    .stats-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 1rem; margin-bottom: 1.5rem; }
    .stat-card { display: flex; align-items: center; gap: 1rem; background: var(--surface-2); border: 1px solid var(--border); border-radius: 12px; padding: 1.25rem 1.5rem; }
    .stat-val { display: block; font-size: 1.75rem; font-weight: 700; line-height: 1; }
    .stat-label { display: block; font-size: .8rem; color: var(--muted); margin-top: 2px; }
    .accent-blue app-icon { color: #3b82f6; }
    .accent-green app-icon { color: #22c55e; }
    .accent-amber app-icon { color: #f59e0b; }
    .accent-purple app-icon { color: #a855f7; }

    .card { background: var(--surface-2); border: 1px solid var(--border); border-radius: 12px; padding: 1.5rem; margin-bottom: 1.5rem; }
    .card-titre { margin: 0 0 1rem; font-size: 1rem; font-weight: 600; }
    .card-head-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 1rem; }
    .card-head-row .card-titre { margin-bottom: 0; }
    .lien { font-size: .85rem; color: var(--brand); text-decoration: none; }
    .lien:hover { text-decoration: underline; }

    .actions-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: .75rem; }
    .action-btn { display: flex; flex-direction: column; align-items: center; gap: .5rem; padding: 1.25rem 1rem; background: var(--surface-1, #fff); border: 1px solid var(--border); border-radius: 10px; text-decoration: none; color: var(--text); font-size: .85rem; font-weight: 500; text-align: center; transition: border-color .2s, box-shadow .2s; }
    .action-btn:hover { border-color: var(--brand); box-shadow: 0 0 0 3px color-mix(in srgb, var(--brand) 15%, transparent); }
    .action-btn app-icon { color: var(--brand); }

    .ref { font-size: .8rem; background: var(--surface-1, #f5f5f5); padding: .15rem .45rem; border-radius: 4px; }

    .chip { display: inline-block; padding: .2rem .65rem; border-radius: 999px; font-size: .75rem; font-weight: 600; background: var(--muted); color: #fff; }
    .chip-neutral { background: #e5e7eb; color: #374151; }
    .chip-brouillon { background: #9ca3af; }
    .chip-en_cours, .chip-a_valider { background: #3b82f6; }
    .chip-valide, .chip-archive { background: #22c55e; }
    .chip-rejete { background: #ef4444; }

    .btn { display: inline-flex; align-items: center; gap: .4rem; padding: .5rem 1rem; border-radius: 8px; border: none; font-size: .9rem; font-weight: 500; cursor: pointer; text-decoration: none; transition: opacity .15s; }
    .btn-primary { background: var(--brand); color: #fff; }
    .btn-secondary { background: var(--surface-2); border: 1px solid var(--border); color: var(--text); }
    .btn-sm { padding: .3rem .7rem; font-size: .8rem; }
    .empty-state { display: flex; flex-direction: column; align-items: center; gap: .6rem; padding: 2rem; color: var(--muted); text-align: center; }
    .empty-state p { margin: 0; }
  `],
})
export class RhComponent {
  protected readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly notifs = inject(NotificationService);
  private readonly base = environment.apiUrl;

  protected readonly chargement = signal(false);
  protected readonly dossiers = signal<DossierItem[]>([]);
  protected readonly documents = signal<DocumentItem[]>([]);

  protected readonly totalDossiers = computed(() => this.dossiers().length);
  protected readonly totalDocuments = computed(() => this.documents().length);
  protected readonly totalBrouillons = computed(
    () => this.documents().filter((d) => d.statut === 'brouillon').length,
  );
  protected readonly totalValides = computed(
    () => this.documents().filter((d) => d.statut === 'valide' || d.statut === 'archive').length,
  );

  constructor() {
    this.charger();
  }

  protected charger(): void {
    this.chargement.set(true);
    this.http
      .get<{ results?: DossierItem[] } | DossierItem[]>(`${this.base}/dossiers/`)
      .subscribe({
        next: (res) => this.dossiers.set(Array.isArray(res) ? res : (res.results ?? [])),
        error: (err: HttpErrorResponse) =>
          this.notifs.erreur(err.error?.detail ?? 'Erreur lors du chargement des dossiers.'),
      });

    this.http
      .get<{ results?: DocumentItem[] } | DocumentItem[]>(`${this.base}/documents/`)
      .pipe(finalize(() => this.chargement.set(false)))
      .subscribe({
        next: (res) => this.documents.set(Array.isArray(res) ? res : (res.results ?? [])),
        error: (err: HttpErrorResponse) =>
          this.notifs.erreur(err.error?.detail ?? 'Erreur lors du chargement des documents.'),
      });
  }
}
