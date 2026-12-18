import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import {
  LotNumerisation,
  LotNumerisationWrite,
  AffectationArchivage,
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

  importerDocuments(id: number, typeDocumentId: number, fichiers: File[]): Observable<{
    detail: string;
    nb_documents_importes: number;
    progression: number;
    statut: LotNumerisation['statut'];
  }> {
    const formData = new FormData();
    formData.append('type_document', String(typeDocumentId));
    for (const f of fichiers) {
      formData.append('fichiers', f);
    }
    return this.http.post<{
      detail: string;
      nb_documents_importes: number;
      progression: number;
      statut: LotNumerisation['statut'];
    }>(`${this.base}/lots-numerisation/${id}/importer/`, formData);
  }

  archiverLot(id: number, documents: AffectationArchivage[]): Observable<{
    detail: string;
    nb_documents_archives: number;
    lot: LotNumerisation;
  }> {
    return this.http.post<{
      detail: string;
      nb_documents_archives: number;
      lot: LotNumerisation;
    }>(`${this.base}/lots-numerisation/${id}/archiver/`, { documents });
  }
}
