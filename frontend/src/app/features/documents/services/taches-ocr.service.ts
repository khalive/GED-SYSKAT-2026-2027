import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { PageResultat, TacheOCR, TacheOCRWrite } from '../models/ged.models';

@Injectable({ providedIn: 'root' })
export class TachesOCRService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiUrl;

  lister(page = 1): Observable<PageResultat<TacheOCR>> {
    return this.http.get<PageResultat<TacheOCR>>(`${this.base}/taches-ocr/`, {
      params: new HttpParams().set('page', page),
    });
  }

  creer(data: TacheOCRWrite): Observable<TacheOCR> {
    return this.http.post<TacheOCR>(`${this.base}/taches-ocr/`, data);
  }

  relancer(id: number): Observable<TacheOCR> {
    return this.http.post<TacheOCR>(`${this.base}/taches-ocr/${id}/relancer/`, {});
  }
}
