import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';

import { CoreApiService } from '../../core/services/core-api.service';
import { NotificationService } from '../../core/services/notification.service';
import { TraductionService } from '../../core/services/traduction.service';
import { messageApi } from '../../core/utils/http-erreur';
import { Sauvegarde } from '../../core/models/core.models';
import { TraductionPipe } from '../../shared/traduction.pipe';

@Component({
  selector: 'app-systeme',
  imports: [DatePipe, ReactiveFormsModule, TraductionPipe],
  template: `
    <main class="page">
      <header class="heading">
        <div><span class="kicker">{{ 'system.kicker' | t }}</span>
          <h1 class="titre">{{ 'system.title' | t }}</h1>
          <p class="sous-titre">{{ 'system.description' | t }}</p></div>
      </header>

      <section class="card">
        <h2 class="card-titre">{{ 'system.backups' | t }}</h2>
        <p class="notice">{{ 'system.provider-pending' | t }}</p>
        <form class="backup-form" [formGroup]="form" (ngSubmit)="lancer()">
          <label class="field"><span>{{ 'system.backup-type' | t }}</span>
            <select formControlName="type">
              <option value="complete">{{ 'system.backup.complete' | t }}</option>
              <option value="base_donnees">{{ 'system.backup.database' | t }}</option>
              <option value="fichiers">{{ 'system.backup.files' | t }}</option>
            </select>
          </label>
          <button type="submit" class="btn btn-primary" [disabled]="chargement()">
            {{ 'system.start-backup' | t }}
          </button>
        </form>

        @if (chargement()) { <p class="muted" aria-live="polite">{{ 'system.loading' | t }}</p> }
        @else if (sauvegardes().length === 0) { <p class="muted">{{ 'system.empty' | t }}</p> }
        @for (backup of sauvegardes(); track backup.id) {
          <article class="row">
            <div><strong>{{ ('system.backup.' + backup.type) | t }}</strong>
              <small>{{ backup.date | date:'dd/MM/yyyy HH:mm' }} · {{ backup.lancee_par_username || '—' }}</small>
              @if (backup.emplacement) { <small>{{ backup.emplacement }}</small> }
            </div>
            <span class="chip">{{ ('system.status.' + backup.statut) | t }}</span>
            @if (backup.statut === 'terminee') {
              <button type="button" class="btn btn-secondary" [disabled]="chargement()"
                      (click)="restaurer(backup)">{{ 'system.restore' | t }}</button>
            }
          </article>
        }
      </section>
    </main>
  `,
  styles: `
    :host { display:block; }
    .page { max-width:1100px; padding:2rem clamp(1rem,3vw,2.5rem); }
    .kicker { color:var(--brand); font-size:.78rem; font-weight:700; letter-spacing:.08em; text-transform:uppercase; }
    .notice { padding:.85rem 1rem; border-inline-start:3px solid var(--warning); border-radius:var(--r-sm); background:var(--surface-2); }
    .backup-form { display:flex; flex-wrap:wrap; align-items:end; gap:.6rem 1rem; margin-block:1rem; }
    .backup-form .field { min-width:min(100%,260px); }
    .row { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:.8rem; padding:.8rem 0; border-top:1px solid var(--border); }
    .row > div { display:grid; gap:.25rem; }
    .row small { color:var(--muted); }
  `,
})
export class SystemeComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(CoreApiService);
  private readonly notifications = inject(NotificationService);
  private readonly traductions = inject(TraductionService);

  protected readonly sauvegardes = signal<Sauvegarde[]>([]);
  protected readonly chargement = signal(false);
  protected readonly form = this.fb.group({
    type: 'complete' as Sauvegarde['type'],
  });

  constructor() {
    this.charger();
  }

  protected lancer(): void {
    this.chargement.set(true);
    this.api.lancerSauvegarde(this.form.getRawValue().type).subscribe({
      next: () => {
        this.chargement.set(false);
        this.notifications.succes(this.traductions.traduire('system.started'));
        this.charger();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'system.provider-pending'),
    });
  }

  protected restaurer(backup: Sauvegarde): void {
    this.chargement.set(true);
    this.api.restaurerSauvegarde(backup.id).subscribe({
      next: () => {
        this.chargement.set(false);
        this.notifications.succes(this.traductions.traduire('system.restored'));
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'system.restore-pending'),
    });
  }

  private charger(): void {
    this.chargement.set(true);
    this.api.sauvegardes().subscribe({
      next: (page) => {
        this.sauvegardes.set(page.results);
        this.chargement.set(false);
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'system.error.load'),
    });
  }

  private echec(err: HttpErrorResponse, cle: string): void {
    this.chargement.set(false);
    this.notifications.erreur(
      messageApi(err, this.traductions.traduire(cle)),
    );
  }
}
