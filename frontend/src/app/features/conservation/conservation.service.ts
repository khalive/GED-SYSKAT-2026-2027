import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../environments/environment';
import {
  BordereauElimination,
  EmplacementPhysique,
  PageResultat,
  LigneBordereau,
  RegleConservation,
} from './conservation.models';

@Injectable({ providedIn: 'root' })
export class ConservationService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiUrl;

  regles(page = 1): Observable<PageResultat<RegleConservation>> {
    return this.http.get<PageResultat<RegleConservation>>(
      `${this.base}/regles-conservation/`,
      { params: new HttpParams().set('page', page) },
    );
  }

  creerRegle(data: Omit<RegleConservation, 'id'>): Observable<RegleConservation> {
    return this.http.post<RegleConservation>(
      `${this.base}/regles-conservation/`,
      data,
    );
  }

  modifierRegle(
    id: number,
    data: Omit<RegleConservation, 'id'>,
  ): Observable<RegleConservation> {
    return this.http.patch<RegleConservation>(
      `${this.base}/regles-conservation/${id}/`,
      data,
    );
  }

  supprimerRegle(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/regles-conservation/${id}/`);
  }

  emplacements(page = 1): Observable<PageResultat<EmplacementPhysique>> {
    return this.http.get<PageResultat<EmplacementPhysique>>(
      `${this.base}/emplacements/`,
      { params: new HttpParams().set('page', page) },
    );
  }

  modifierEmplacement(
    id: number,
    data: Pick<EmplacementPhysique, 'salle' | 'rayon' | 'boite' | 'etat'>,
  ): Observable<EmplacementPhysique> {
    return this.http.patch<EmplacementPhysique>(
      `${this.base}/emplacements/${id}/`,
      data,
    );
  }

  supprimerEmplacement(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/emplacements/${id}/`);
  }

  creerEmplacement(
    data: Pick<EmplacementPhysique, 'salle' | 'rayon' | 'boite' | 'etat'>,
  ): Observable<EmplacementPhysique> {
    return this.http.post<EmplacementPhysique>(
      `${this.base}/emplacements/`,
      data,
    );
  }

  modifierBordereau(id: number, numero: string): Observable<BordereauElimination> {
    return this.http.patch<BordereauElimination>(
      `${this.base}/bordereaux-elimination/${id}/`,
      { numero },
    );
  }

  supprimerBordereau(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/bordereaux-elimination/${id}/`);
  }

  rejeterBordereau(id: number, motif: string): Observable<BordereauElimination> {
    return this.http.post<BordereauElimination>(
      `${this.base}/bordereaux-elimination/${id}/rejeter/`,
      { motif },
    );
  }

  ajouterDocumentAuBordereau(
    bordereau: number,
    document: number,
  ): Observable<LigneBordereau> {
    return this.http.post<LigneBordereau>(
      `${this.base}/lignes-bordereaux/`,
      { bordereau, document },
    );
  }

  supprimerLigneBordereau(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/lignes-bordereaux/${id}/`);
  }

  modifierObservationLigne(
    id: number,
    observation: string,
  ): Observable<LigneBordereau> {
    return this.http.patch<LigneBordereau>(
      `${this.base}/lignes-bordereaux/${id}/`,
      { observation },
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
