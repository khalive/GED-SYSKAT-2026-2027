import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';

import { NotificationServeur, StatutSuiviNotification } from '../models/core.models';
import { CoreApiService } from './core-api.service';
import { TraductionService } from './traduction.service';

export type TypeNotification = 'succes' | 'erreur' | 'avertissement' | 'info' | 'confirmation';

export interface Notification {
  id: number;
  type: TypeNotification;
  message: string;
  sujet?: string;
  date: Date;
  lue: boolean;
  statut?: StatutSuiviNotification;
  expediteur?: string | null;
  source?: 'serveur' | 'session';
}

/**
 * Messages de l'interface : toasts éphémères + historique de la session (cloche).
 * Les messages de session et les notifications persistées sont affichés ensemble dans la cloche.
 */
@Injectable({ providedIn: 'root' })
export class NotificationService {
  private readonly traductions = inject(TraductionService);
  private readonly coreApi = inject(CoreApiService);

  /** Toasts actuellement affichés. */
  private readonly _liste = signal<Notification[]>([]);
  readonly liste = this._liste.asReadonly();

  /** Historique de la session (20 derniers messages). */
  private readonly _historique = signal<Notification[]>([]);
  private readonly _serveur = signal<Notification[]>([]);
  private readonly _envoyees = signal<NotificationServeur[]>([]);
  readonly sonActif = signal<boolean>(false);
  readonly envoyees = this._envoyees.asReadonly();
  readonly historique = computed(() =>
    [...this._serveur(), ...this._historique()].slice(0, 20),
  );
  readonly nonLues = computed(
    () =>
      this._serveur().filter((n) => !n.lue).length
      + this._historique().filter((n) => !n.lue).length,
  );

  private suivant = 0;
  private readonly sonsJoues = new Set<number>();
  private premierChargementServeur = true;
  private timerSync: number | null = null;

  private jouerSon(type: TypeNotification): void {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        ctx.resume();
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      const maintenant = ctx.currentTime;
      if (type === 'erreur') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(320, maintenant);
        osc.frequency.setValueAtTime(240, maintenant + 0.1);
        gain.gain.setValueAtTime(0.12, maintenant);
        gain.gain.exponentialRampToValueAtTime(0.001, maintenant + 0.3);
        osc.start(maintenant);
        osc.stop(maintenant + 0.3);
      } else {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, maintenant);
        osc.frequency.setValueAtTime(880, maintenant + 0.08);
        gain.gain.setValueAtTime(0.08, maintenant);
        gain.gain.exponentialRampToValueAtTime(0.001, maintenant + 0.25);
        osc.start(maintenant);
        osc.stop(maintenant + 0.25);
      }
      setTimeout(() => ctx.close(), 500);
    } catch {
      // Audio ignoré si bloqué ou indisponible
    }
  }

  afficher(type: TypeNotification, message: string, duree = 5000): void {
    const notif: Notification = {
      id: ++this.suivant,
      type,
      message: this.traductions.traduireTexte(message),
      date: new Date(),
      lue: false,
      source: 'session',
    };
    this._liste.update((l) => [...l, notif]);
    this._historique.update((h) => [notif, ...h].slice(0, 20));
    if (this.sonActif()) {
      this.jouerSon(type);
    }
    window.setTimeout(() => this.fermer(notif.id), duree);
  }

  succes(message: string): void { this.afficher('succes', message); }
  erreur(message: string): void { this.afficher('erreur', message, 7000); }
  avertissement(message: string): void { this.afficher('avertissement', message); }
  info(message: string): void { this.afficher('info', message); }
  confirmation(message: string): void { this.afficher('confirmation', message); }

  fermer(id: number): void {
    this._liste.update((l) => l.filter((n) => n.id !== id));
  }

  marquerToutesLues(): void {
    this._historique.update((h) => h.map((n) => ({ ...n, lue: true })));
    this.coreApi.marquerToutesNotificationsLues().subscribe({
      next: () => this.chargerServeur(),
      error: (err: HttpErrorResponse) =>
        this.erreurRequete(err, 'Impossible de marquer les notifications comme lues.'),
    });
  }

  marquerLue(notification: Notification): void {
    if (notification.lue) return;
    if (notification.source === 'serveur') {
      this.coreApi.marquerNotificationLue(notification.id).subscribe({
        next: () => this.chargerServeur(),
        error: (err: HttpErrorResponse) =>
          this.erreurRequete(err, 'Impossible de marquer la notification comme lue.'),
      });
      return;
    }
    this._historique.update((historique) =>
      historique.map((item) =>
        item.id === notification.id ? { ...item, lue: true } : item,
      ),
    );
  }

  chargerPreferences(): void {
    this.coreApi.preferencesNotification().subscribe({
      next: (pref) => this.sonActif.set(Boolean(pref.son_actif)),
      error: () => { /* préférence par défaut conservée */ },
    });
  }

  basculerSon(): void {
    const cible = !this.sonActif();
    this.sonActif.set(cible);
    this.coreApi.majPreferencesNotification({ son_actif: cible }).subscribe({
      next: (pref) => {
        this.sonActif.set(Boolean(pref.son_actif));
        if (pref.son_actif) this.jouerSon('info');
      },
      error: (err: HttpErrorResponse) => {
        this.sonActif.set(!cible);
        this.erreurRequete(err, 'Impossible d’enregistrer la préférence sonore.');
      },
    });
  }

  chargerEnvoyees(): void {
    this.coreApi.notificationsEnvoyees().subscribe({
      next: (page) => this._envoyees.set(page.results),
      error: () => { /* silencieux lors de la synchronisation périodique */ },
    });
  }

  demarrerSynchronisation(): void {
    if (this.timerSync !== null) return;
    this.timerSync = window.setInterval(() => {
      this.chargerServeur();
      this.chargerEnvoyees();
    }, 30000);
  }

  arreterSynchronisation(): void {
    if (this.timerSync !== null) {
      window.clearInterval(this.timerSync);
      this.timerSync = null;
    }
  }

  chargerServeur(): void {
    this.coreApi.notifications().subscribe({
      next: (page) => {
        const nouvelles = page.results;
        let aJouer = false;
        for (const n of nouvelles) {
          if (!this.sonsJoues.has(n.id)) {
            this.sonsJoues.add(n.id);
            if (!this.premierChargementServeur && !n.lue) {
              aJouer = true;
            }
          }
        }
        this.premierChargementServeur = false;
        if (aJouer && this.sonActif()) {
          this.jouerSon('info');
        }
        this._serveur.set(
          nouvelles.map((notification) => ({
            id: notification.id,
            type: 'info',
            sujet: notification.sujet,
            message: notification.message,
            date: new Date(notification.date_envoi ?? Date.now()),
            lue: notification.lue,
            statut: notification.statut ?? (notification.lue ? 'lu' : 'recu'),
            expediteur: notification.expediteur_username ?? null,
            source: 'serveur',
          })),
        );
      },
      error: (err: HttpErrorResponse) =>
        this.erreurRequete(err, 'Impossible de charger les notifications du serveur.'),
    });
  }

  viderHistorique(): void {
    this.arreterSynchronisation();
    this._historique.set([]);
    this._serveur.set([]);
    this._envoyees.set([]);
    this.sonsJoues.clear();
    this.premierChargementServeur = true;
  }

  private erreurRequete(err: HttpErrorResponse, message: string): void {
    this.afficher('erreur', err.error?.detail ?? message, 7000);
  }
}
