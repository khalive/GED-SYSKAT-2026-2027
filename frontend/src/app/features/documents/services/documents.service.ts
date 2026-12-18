import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import {
  DocumentDetail,
  DocumentListe,
  DocumentWrite,
  PageResultat,
  StatutDocument,
} from '../models/ged.models';

@Injectable({ providedIn: 'root' })
export class DocumentsService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/documents/`;

  lister(
    page = 1,
    search = '',
    filtres: {
      dossier?: number;
      type_document?: number;
      statut?: string;
      classification?: string;
      annee_document?: number;
      lot?: number;
    } = {},
  ): Observable<PageResultat<DocumentListe>> {
    let params = new HttpParams().set('page', page);
    if (search.trim()) params = params.set('search', search.trim());
    for (const [cle, valeur] of Object.entries(filtres)) {
      if (valeur !== undefined && valeur !== '') params = params.set(cle, valeur);
    }
    return this.http.get<PageResultat<DocumentListe>>(this.url, { params });
  }

  obtenir(id: number): Observable<DocumentDetail> {
    return this.http.get<DocumentDetail>(`${this.url}${id}/`);
  }

  creer(data: DocumentWrite): Observable<DocumentDetail> {
    return this.http.post<DocumentDetail>(this.url, data);
  }

  modifier(id: number, data: Partial<DocumentWrite>): Observable<DocumentDetail> {
    return this.http.patch<DocumentDetail>(`${this.url}${id}/`, data);
  }

  supprimer(id: number): Observable<void> {
    return this.http.delete<void>(`${this.url}${id}/`);
  }

  changerStatut(id: number, statut: StatutDocument): Observable<DocumentDetail> {
    return this.http.post<DocumentDetail>(`${this.url}${id}/changer-statut/`, { statut });
  }

  rejeter(id: number, motif: string): Observable<DocumentDetail> {
    return this.http.post<DocumentDetail>(`${this.url}${id}/rejeter/`, { motif });
  }

  desarchiver(id: number, motif: string): Observable<DocumentDetail> {
    return this.http.post<DocumentDetail>(`${this.url}${id}/desarchiver/`, { motif });
  }

  verifierIntegrite(
    id: number,
  ): Observable<{ integre: boolean; empreinte: string }> {
    return this.http.get<{ integre: boolean; empreinte: string }>(
      `${this.url}${id}/verifier-integrite/`,
    );
  }
}
