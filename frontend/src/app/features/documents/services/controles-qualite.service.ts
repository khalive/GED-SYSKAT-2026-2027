import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import {
  ControleQualite,
  ControleQualiteWrite,
  PageResultat,
} from '../models/ged.models';

@Injectable({ providedIn: 'root' })
export class ControlesQualiteService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiUrl;

  lister(lotId: number): Observable<PageResultat<ControleQualite>> {
    return this.http.get<PageResultat<ControleQualite>>(
      `${this.base}/lots-numerisation/${lotId}/controles/`,
    );
  }

  creer(lotId: number, data: ControleQualiteWrite): Observable<ControleQualite> {
    return this.http.post<ControleQualite>(
      `${this.base}/lots-numerisation/${lotId}/controles/`,
      data,
    );
  }
}
