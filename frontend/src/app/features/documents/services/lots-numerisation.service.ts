import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import {
  LotNumerisation,
  LotNumerisationWrite,
  PageResultat,
} from '../models/ged.models';

@Injectable({ providedIn: 'root' })
export class LotsNumerisationService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiUrl;

  lister(page = 1): Observable<PageResultat<LotNumerisation>> {
    return this.http.get<PageResultat<LotNumerisation>>(
      `${this.base}/lots-numerisation/`,
      { params: new HttpParams().set('page', page) },
    );
  }

  creer(data: LotNumerisationWrite): Observable<LotNumerisation> {
    return this.http.post<LotNumerisation>(`${this.base}/lots-numerisation/`, data);
  }

  changerStatut(
    id: number,
    statut: LotNumerisation['statut'],
  ): Observable<LotNumerisation> {
    return this.http.post<LotNumerisation>(
      `${this.base}/lots-numerisation/${id}/changer-statut/`,
      { statut },
    );
  }
}
