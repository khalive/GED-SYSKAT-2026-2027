import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';

import {
  ConfigurationSysteme,
  Sauvegarde,
  SupervisionSysteme,
} from '../../core/models/core.models';
import { AuthService } from '../../core/services/auth.service';
import { CoreApiService } from '../../core/services/core-api.service';
import { NotificationService } from '../../core/services/notification.service';
import { TraductionService } from '../../core/services/traduction.service';
import { messageApi } from '../../core/utils/http-erreur';
import { TraductionPipe } from '../../shared/traduction.pipe';

@Component({
  selector: 'app-systeme',
  imports: [DatePipe, ReactiveFormsModule, TraductionPipe],
  template: `
    <main class="page">
      <header class="heading">
        <div>
          <span class="kicker">{{ 'system.kicker' | t }}</span>
          <h1 class="titre">{{ 'system.title' | t }}</h1>
          <p class="sous-titre">{{ 'system.description' | t }}</p>
        </div>
        @if (peutSuperviser()) {
          <button type="button" class="btn btn-secondary" [disabled]="chargementSupervision()" (click)="chargerSupervision()">
            Actualiser la supervision
          </button>
        }
      </header>

      @if (peutSuperviser()) {
        <section class="card bloc">
          <div class="bloc-tete">
            <h2 class="card-titre">Supervision système</h2>
            @if (supervision(); as sup) {
              <span class="chip" [class.ok]="sup.bdd.operationnelle" [class.ko]="!sup.bdd.operationnelle">
                BDD {{ sup.bdd.operationnelle ? 'Opérationnelle' : 'Hors ligne' }} ({{ sup.bdd.moteur }})
              </span>
            }
          </div>

          @if (chargementSupervision() && !supervision()) {
            <p class="muted" aria-live="polite">Chargement des indicateurs système…</p>
          } @else if (supervision(); as sup) {
            <div class="kpi-grid">
              <article class="kpi">
                <span class="kpi-val">{{ sup.compteurs.utilisateurs_actifs }} / {{ sup.compteurs.utilisateurs_total }}</span>
                <span class="muted">Utilisateurs actifs</span>
              </article>
              <article class="kpi">
                <span class="kpi-val">{{ sup.compteurs.documents_total }}</span>
                <span class="muted">Documents en base</span>
              </article>
              <article class="kpi">
                <span class="kpi-val">{{ sup.compteurs.lots_total }}</span>
                <span class="muted">Lots de numérisation</span>
              </article>
              <article class="kpi">
                <span class="kpi-val">{{ sup.compteurs.evenements_audit }}</span>
                <span class="muted">Événements d’audit</span>
              </article>
              <article class="kpi">
                <span class="kpi-val">{{ formatOctets(sup.stockage.media_octets) }}</span>
                <span class="muted">Stockage médias ({{ sup.stockage.media_fichiers }} fichiers)</span>
              </article>
              <article class="kpi">
                <span class="kpi-val">{{ formatOctets(sup.stockage.sauvegardes_octets) }}</span>
                <span class="muted">Archives sauvegarde ({{ sup.stockage.sauvegardes_fichiers }})</span>
              </article>
            </div>
            <p class="env-line">
              Environnement : Python {{ sup.environnement.python }} · Django {{ sup.environnement.django }} · {{ sup.environnement.systeme }}
              @if (sup.environnement.mode_maintenance) {
                · <strong class="warn-text">Mode maintenance activé</strong>
              }
            </p>
          }
        </section>
      }

      @if (peutSauvegarder()) {
        <section class="card bloc">
          <div class="bloc-tete">
            <h2 class="card-titre">{{ 'system.backups' | t }}</h2>
            <span class="chip">Fournisseur local intégré (ZIP + SHA-256)</span>
          </div>

          <form class="backup-form" [formGroup]="form" (ngSubmit)="lancer()">
            <label class="field">
              <span>{{ 'system.backup-type' | t }}</span>
              <select formControlName="type">
                <option value="complete">{{ 'system.backup.complete' | t }}</option>
                <option value="base_donnees">{{ 'system.backup.database' | t }}</option>
                <option value="fichiers">{{ 'system.backup.files' | t }}</option>
              </select>
            </label>
            <button type="submit" class="btn btn-primary" [disabled]="chargement()">
              {{ chargement() ? 'Sauvegarde en cours…' : ('system.start-backup' | t) }}
            </button>
          </form>

          @if (chargement() && sauvegardes().length === 0) {
            <p class="muted" aria-live="polite">{{ 'system.loading' | t }}</p>
          } @else if (sauvegardes().length === 0) {
            <p class="muted">{{ 'system.empty' | t }}</p>
          }

          @for (backup of sauvegardes(); track backup.id) {
            <article class="row">
              <div>
                <strong>
                  {{ ('system.backup.' + backup.type) | t }}
                  @if (backup.verifiee) { <span class="badge-verif">Vérifiée</span> }
                </strong>
                <small>
                  {{ backup.date | date:'dd/MM/yyyy HH:mm' }} · {{ backup.lancee_par_username || '—' }}
                  @if (backup.taille_octets) { · {{ formatOctets(backup.taille_octets) }} }
                </small>
                @if (backup.emplacement) { <small class="mono">{{ backup.emplacement }}</small> }
              </div>
              <div class="row-actions">
                <span class="chip">{{ ('system.status.' + backup.statut) | t }}</span>
                @if (backup.telechargeable) {
                  <button type="button" class="btn btn-secondary" [disabled]="chargement()" (click)="telecharger(backup)">
                    Télécharger (.zip)
                  </button>
                }
                @if (backup.statut === 'terminee') {
                  <button type="button" class="btn btn-secondary" [disabled]="chargement()" (click)="restaurer(backup)">
                    {{ 'system.restore' | t }}
                  </button>
                }
              </div>
            </article>
          }
        </section>
      }

      @if (peutParametrer()) {
        <section class="card bloc">
          <div class="bloc-tete">
            <h2 class="card-titre">Paramètres système</h2>
            @if (config()?.date_modification) {
              <small class="muted">
                Dernière mise à jour : {{ config()!.date_modification | date:'dd/MM/yyyy HH:mm' }}
                @if (config()?.modifie_par_username) { ({{ config()!.modifie_par_username }}) }
              </small>
            }
          </div>

          <form class="config-grid" [formGroup]="configForm" (ngSubmit)="enregistrerConfig()">
            <label class="field">
              <span>Nom de la plateforme</span>
              <input class="sans-icone" formControlName="nom_plateforme" maxlength="120" />
            </label>
            <label class="field">
              <span>Taille maximale par fichier (Mo)</span>
              <input class="sans-icone" type="number" min="1" max="500" formControlName="taille_max_fichier_mo" />
            </label>
            <label class="field">
              <span>Rétention des sauvegardes (jours)</span>
              <input class="sans-icone" type="number" min="1" max="3650" formControlName="retention_sauvegardes_jours" />
            </label>
            <label class="field">
              <span>Fréquence de sauvegarde automatique</span>
              <select formControlName="frequence_sauvegarde">
                <option value="quotidienne">Quotidienne</option>
                <option value="hebdomadaire">Hebdomadaire</option>
                <option value="mensuelle">Mensuelle</option>
              </select>
            </label>
            <label class="check-field">
              <input type="checkbox" formControlName="sauvegarde_auto_active" />
              <span>Activer la sauvegarde automatique</span>
            </label>
            <label class="check-field">
              <input type="checkbox" formControlName="mode_maintenance" />
              <span>Mode maintenance</span>
            </label>
            <div class="config-actions">
              <button type="submit" class="btn btn-primary" [disabled]="configForm.invalid || sauvegardeConfig()">
                {{ sauvegardeConfig() ? 'Enregistrement…' : 'Enregistrer les paramètres' }}
              </button>
            </div>
          </form>
        </section>
      }
    </main>
  `,
  styles: `
    :host { display:block; }
    .page { max-width:1180px; padding:2rem clamp(1rem,3vw,2.5rem); display:grid; gap:1.15rem; }
    .heading { display:flex; align-items:flex-end; justify-content:space-between; gap:1rem; flex-wrap:wrap; }
    .kicker { color:var(--brand); font-size:.78rem; font-weight:700; letter-spacing:.08em; text-transform:uppercase; }
    .bloc { display:grid; gap:.9rem; }
    .bloc-tete { display:flex; align-items:center; justify-content:space-between; gap:.8rem; flex-wrap:wrap; }
    .kpi-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:.8rem; }
    .kpi { display:grid; gap:.25rem; padding:.9rem 1rem; border-radius:var(--r-md); background:var(--surface-2); border:1px solid var(--border); }
    .kpi-val { font-size:1.25rem; font-weight:700; color:var(--text); }
    .env-line { margin:0; font-size:.82rem; color:var(--muted); }
    .warn-text { color:var(--danger); }
    .chip.ok { background:rgb(45 157 92 / 14%); color:#2d9d5c; }
    .chip.ko { background:rgb(220 38 38 / 14%); color:var(--danger); }
    .backup-form { display:flex; flex-wrap:wrap; align-items:end; gap:.6rem 1rem; }
    .backup-form .field { min-width:min(100%,260px); }
    .row { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:.8rem; padding:.8rem 0; border-top:1px solid var(--border); }
    .row > div:first-child { display:grid; gap:.22rem; }
    .row small { color:var(--muted); }
    .mono { font-family:monospace; font-size:.78rem; }
    .row-actions { display:flex; align-items:center; gap:.5rem; flex-wrap:wrap; }
    .badge-verif { display:inline-block; margin-inline-start:.4rem; padding:.12rem .45rem; border-radius:999px; font-size:.72rem; font-weight:600; background:rgb(45 157 92 / 14%); color:#2d9d5c; }
    .config-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(240px,1fr)); gap:.9rem 1rem; }
    .check-field { display:flex; align-items:center; gap:.55rem; padding:.5rem 0; cursor:pointer; }
    .config-actions { grid-column:1 / -1; display:flex; justify-content:flex-end; }
  `,
})
export class SystemeComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(CoreApiService);
  private readonly notifications = inject(NotificationService);
  private readonly traductions = inject(TraductionService);
  protected readonly auth = inject(AuthService);

  protected readonly sauvegardes = signal<Sauvegarde[]>([]);
  protected readonly supervision = signal<SupervisionSysteme | null>(null);
  protected readonly config = signal<ConfigurationSysteme | null>(null);
  protected readonly chargement = signal(false);
  protected readonly chargementSupervision = signal(false);
  protected readonly sauvegardeConfig = signal(false);

  protected readonly peutSauvegarder = computed(() => this.auth.hasPermission('sauvegardes.gerer'));
  protected readonly peutSuperviser = computed(() => this.auth.hasPermission('supervision.consulter'));
  protected readonly peutParametrer = computed(() => this.auth.hasPermission('systeme.parametres.gerer'));

  protected readonly form = this.fb.group({
    type: 'complete' as Sauvegarde['type'],
  });

  protected readonly configForm = this.fb.group({
    nom_plateforme: ['GED ENG', [Validators.required, Validators.maxLength(120)]],
    taille_max_fichier_mo: [25, [Validators.required, Validators.min(1), Validators.max(500)]],
    retention_sauvegardes_jours: [30, [Validators.required, Validators.min(1), Validators.max(3650)]],
    frequence_sauvegarde: 'quotidienne' as ConfigurationSysteme['frequence_sauvegarde'],
    sauvegarde_auto_active: true,
    mode_maintenance: false,
  });

  constructor() {
    if (this.peutSauvegarder()) this.charger();
    if (this.peutSuperviser()) this.chargerSupervision();
    if (this.peutParametrer()) this.chargerConfig();
  }

  protected formatOctets(octets: number): string {
    if (octets < 1024) return `${octets} o`;
    if (octets < 1024 * 1024) return `${(octets / 1024).toFixed(1)} Ko`;
    return `${(octets / (1024 * 1024)).toFixed(2)} Mo`;
  }

  protected lancer(): void {
    this.chargement.set(true);
    this.api.lancerSauvegarde(this.form.getRawValue().type).subscribe({
      next: () => {
        this.chargement.set(false);
        this.notifications.succes('Sauvegarde créée et vérifiée avec succès.');
        this.charger();
        if (this.peutSuperviser()) this.chargerSupervision();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'system.error.load'),
    });
  }

  protected telecharger(backup: Sauvegarde): void {
    this.api.telechargerSauvegarde(backup.id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const lien = document.createElement('a');
        lien.href = url;
        lien.download = backup.emplacement || `sauvegarde-${backup.id}.zip`;
        document.body.appendChild(lien);
        lien.click();
        lien.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'system.error.load'),
    });
  }

  protected restaurer(backup: Sauvegarde): void {
    this.chargement.set(true);
    this.api.restaurerSauvegarde(backup.id).subscribe({
      next: (res) => {
        this.chargement.set(false);
        this.notifications.succes(res.detail || this.traductions.traduire('system.restored'));
        if (this.peutSuperviser()) this.chargerSupervision();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'system.restore-pending'),
    });
  }

  protected chargerSupervision(): void {
    this.chargementSupervision.set(true);
    this.api.supervision().subscribe({
      next: (data) => {
        this.supervision.set(data);
        this.chargementSupervision.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.chargementSupervision.set(false);
        this.notifications.erreur(messageApi(err, 'Impossible de charger la supervision système.'));
      },
    });
  }

  protected enregistrerConfig(): void {
    if (this.configForm.invalid) return;
    this.sauvegardeConfig.set(true);
    this.api.majParametresSysteme(this.configForm.getRawValue()).subscribe({
      next: (cfg) => {
        this.config.set(cfg);
        this.sauvegardeConfig.set(false);
        this.notifications.succes('Paramètres système enregistrés.');
        if (this.peutSuperviser()) this.chargerSupervision();
      },
      error: (err: HttpErrorResponse) => {
        this.sauvegardeConfig.set(false);
        this.notifications.erreur(messageApi(err, 'Impossible d’enregistrer les paramètres.'));
      },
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

  private chargerConfig(): void {
    this.api.parametresSysteme().subscribe({
      next: (cfg) => {
        this.config.set(cfg);
        this.configForm.patchValue({
          nom_plateforme: cfg.nom_plateforme,
          taille_max_fichier_mo: cfg.taille_max_fichier_mo,
          retention_sauvegardes_jours: cfg.retention_sauvegardes_jours,
          frequence_sauvegarde: cfg.frequence_sauvegarde,
          sauvegarde_auto_active: cfg.sauvegarde_auto_active,
          mode_maintenance: cfg.mode_maintenance,
        });
      },
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de charger les paramètres système.')),
    });
  }

  private echec(err: HttpErrorResponse, cle: string): void {
    this.chargement.set(false);
    this.notifications.erreur(messageApi(err, this.traductions.traduire(cle)));
  }
}
