import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../environments/environment';
import {
  BordereauElimination,
  EmplacementPhysique,
  PageResultat,
  RegleConservation,
} from './conservation.models';

@Injectable({ providedIn: 'root' })
export class ConservationService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiUrl;

  regles(): Observable<PageResultat<RegleConservation>> {
    return this.http.get<PageResultat<RegleConservation>>(
      `${this.base}/regles-conservation/`,
    );
  }

  creerRegle(data: Omit<RegleConservation, 'id'>): Observable<RegleConservation> {
    return this.http.post<RegleConservation>(
      `${this.base}/regles-conservation/`,
      data,
    );
  }

  emplacements(): Observable<PageResultat<EmplacementPhysique>> {
    return this.http.get<PageResultat<EmplacementPhysique>>(
      `${this.base}/emplacements/`,
    );
  }

  creerEmplacement(
    data: Pick<EmplacementPhysique, 'salle' | 'rayon' | 'boite' | 'etat'>,
  ): Observable<EmplacementPhysique> {
    return this.http.post<EmplacementPhysique>(
      `${this.base}/emplacements/`,
      data,
    );
  }

  bordereaux(statut = ''): Observable<PageResultat<BordereauElimination>> {
    let params = new HttpParams();
    if (statut) params = params.set('statut', statut);
    return this.http.get<PageResultat<BordereauElimination>>(
      `${this.base}/bordereaux-elimination/`,
      { params },
    );
  }

  creerBordereau(numero: string, document: number): Observable<BordereauElimination> {
    return this.http.post<BordereauElimination>(
      `${this.base}/bordereaux-elimination/`,
      { numero, lignes: [{ document }] },
    );
  }

  validerBordereau(id: number): Observable<BordereauElimination> {
    return this.http.post<BordereauElimination>(
      `${this.base}/bordereaux-elimination/${id}/valider/`,
      {},
    );
  }

  executerBordereau(id: number): Observable<BordereauElimination> {
    return this.http.post<BordereauElimination>(
      `${this.base}/bordereaux-elimination/${id}/executer/`,
      {},
    );
  }
}
