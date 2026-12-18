import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../environments/environment';
import {
  ConfigurationSysteme,
  NotificationPage,
  PreferenceNotification,
  Sauvegarde,
  SauvegardePage,
  SupervisionSysteme,
} from '../models/core.models';

@Injectable({ providedIn: 'root' })
export class CoreApiService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiUrl;

  notifications(): Observable<NotificationPage> {
    return this.http.get<NotificationPage>(`${this.base}/notifications/`);
  }

  notificationsEnvoyees(): Observable<NotificationPage> {
    return this.http.get<NotificationPage>(`${this.base}/notifications/envoyees/`);
  }

  preferencesNotification(): Observable<PreferenceNotification> {
    return this.http.get<PreferenceNotification>(`${this.base}/notifications/preferences/`);
  }

  majPreferencesNotification(payload: PreferenceNotification): Observable<PreferenceNotification> {
    return this.http.patch<PreferenceNotification>(`${this.base}/notifications/preferences/`, payload);
  }

  marquerNotificationLue(id: number): Observable<unknown> {
    return this.http.post(`${this.base}/notifications/${id}/lire/`, {});
  }

  marquerToutesNotificationsLues(): Observable<void> {
    return this.http.post<void>(`${this.base}/notifications/lire-toutes/`, {});
  }

  sauvegardes(): Observable<SauvegardePage> {
    return this.http.get<SauvegardePage>(`${this.base}/sauvegardes/`);
  }

  lancerSauvegarde(type: Sauvegarde['type']): Observable<unknown> {
    return this.http.post(`${this.base}/sauvegardes/lancer/`, { type });
  }

  restaurerSauvegarde(id: number): Observable<{ detail: string; sauvegarde: Sauvegarde }> {
    return this.http.post<{ detail: string; sauvegarde: Sauvegarde }>(
      `${this.base}/sauvegardes/${id}/restaurer/`,
      {},
    );
  }

  telechargerSauvegarde(id: number): Observable<Blob> {
    return this.http.get(`${this.base}/sauvegardes/${id}/telecharger/`, {
      responseType: 'blob',
    });
  }

  supervision(): Observable<SupervisionSysteme> {
    return this.http.get<SupervisionSysteme>(`${this.base}/supervision/`);
  }

  parametresSysteme(): Observable<ConfigurationSysteme> {
    return this.http.get<ConfigurationSysteme>(`${this.base}/parametres-systeme/`);
  }

  majParametresSysteme(
    payload: Partial<ConfigurationSysteme>,
  ): Observable<ConfigurationSysteme> {
    return this.http.patch<ConfigurationSysteme>(
      `${this.base}/parametres-systeme/`,
      payload,
    );
  }
}
