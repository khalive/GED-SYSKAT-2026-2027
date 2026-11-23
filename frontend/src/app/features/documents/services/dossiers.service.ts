import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { Dossier, DossierWrite, PageResultat } from '../models/ged.models';

@Injectable({ providedIn: 'root' })
export class DossiersService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/dossiers/`;

  lister(page = 1, search = ''): Observable<PageResultat<Dossier>> {
    let params = new HttpParams().set('page', page);
    if (search.trim()) params = params.set('search', search.trim());
    return this.http.get<PageResultat<Dossier>>(this.url, { params });
  }

  arbre(parent: number | null, page = 1): Observable<PageResultat<Dossier>> {
    let params = new HttpParams().set('page', page);
    if (parent !== null) params = params.set('parent', parent);
    return this.http.get<PageResultat<Dossier>>(`${this.url}arbre/`, { params });
  }

  sousDossiers(id: number, page = 1): Observable<PageResultat<Dossier>> {
    return this.http.get<PageResultat<Dossier>>(`${this.url}${id}/sous-dossiers/`, {
      params: new HttpParams().set('page', page),
    });
  }

  creer(data: DossierWrite): Observable<Dossier> {
    return this.http.post<Dossier>(this.url, data);
  }

  modifier(id: number, data: Partial<DossierWrite>): Observable<Dossier> {
    return this.http.patch<Dossier>(`${this.url}${id}/`, data);
  }

  supprimer(id: number): Observable<void> {
    return this.http.delete<void>(`${this.url}${id}/`);
  }
}
