import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';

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
  readonly historique = computed(() =>
    [...this._serveur(), ...this._historique()].slice(0, 20),
  );
  readonly nonLues = computed(
    () =>
      this._serveur().filter((n) => !n.lue).length
      + this._historique().filter((n) => !n.lue).length,
  );

  private suivant = 0;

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

  chargerServeur(): void {
    this.coreApi.notifications().subscribe({
      next: (page) =>
        this._serveur.set(
          page.results.map((notification) => ({
            id: notification.id,
            type: 'info',
            sujet: notification.sujet,
            message: notification.message,
            date: new Date(notification.date_envoi ?? Date.now()),
            lue: notification.lue,
            source: 'serveur',
          })),
        ),
      error: (err: HttpErrorResponse) =>
          this.erreurRequete(err, 'Impossible de charger les notifications du serveur.'),
    });
  }

  viderHistorique(): void {
    this._historique.set([]);
    this._serveur.set([]);
  }

  private erreurRequete(err: HttpErrorResponse, message: string): void {
    this.afficher('erreur', err.error?.detail ?? message, 7000);
  }
}
