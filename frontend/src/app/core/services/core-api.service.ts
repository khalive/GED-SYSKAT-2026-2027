import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../environments/environment';
import { NotificationPage, Sauvegarde, SauvegardePage } from '../models/core.models';

@Injectable({ providedIn: 'root' })
export class CoreApiService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiUrl;

  notifications(): Observable<NotificationPage> {
    return this.http.get<NotificationPage>(`${this.base}/notifications/`);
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

  restaurerSauvegarde(id: number): Observable<unknown> {
    return this.http.post(`${this.base}/sauvegardes/${id}/restaurer/`, {});
  }
}
