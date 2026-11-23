import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { PageDocument, PageResultat } from '../models/ged.models';

@Injectable({ providedIn: 'root' })
export class PagesService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiUrl;

  lister(versionId: number, page = 1): Observable<PageResultat<PageDocument>> {
    return this.http.get<PageResultat<PageDocument>>(
      `${this.base}/versions/${versionId}/pages/`,
      { params: new HttpParams().set('page', page) },
    );
  }

  modifier(
    id: number,
    data: Partial<Pick<PageDocument, 'texte_ocr' | 'rotation'>>,
  ): Observable<PageDocument> {
    return this.http.patch<PageDocument>(`${this.base}/pages/${id}/`, data);
  }

  image(id: number): Observable<Blob> {
    return this.http.get(`${this.base}/pages/${id}/image/`, { responseType: 'blob' });
  }
}
