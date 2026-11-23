import { HttpClient, HttpEvent, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { PageResultat, VersionDocument } from '../models/ged.models';

@Injectable({ providedIn: 'root' })
export class VersionsService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiUrl;

  lister(documentId: number, page = 1): Observable<PageResultat<VersionDocument>> {
    return this.http.get<PageResultat<VersionDocument>>(
      `${this.base}/documents/${documentId}/versions/`,
      { params: new HttpParams().set('page', page) },
    );
  }

  creer(
    documentId: number,
    fichier: File,
    commentaire: string,
  ): Observable<HttpEvent<VersionDocument>> {
    const body = new FormData();
    body.append('fichier', fichier);
    body.append('commentaire', commentaire);
    return this.http.post<VersionDocument>(
      `${this.base}/documents/${documentId}/versions/`,
      body,
      { reportProgress: true, observe: 'events' },
    );
  }

  telecharger(versionId: number): Observable<Blob> {
    return this.http.get(`${this.base}/versions/${versionId}/telecharger/`, {
      responseType: 'blob',
    });
  }

  definirCourante(versionId: number): Observable<VersionDocument> {
    return this.http.post<VersionDocument>(
      `${this.base}/versions/${versionId}/definir-courante/`,
      {},
    );
  }
}
