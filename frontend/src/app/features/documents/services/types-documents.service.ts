import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import {
  ChampMetadonnee,
  ChampMetadonneeWrite,
  PageResultat,
  TypeDocument,
  TypeDocumentListe,
  TypeDocumentWrite,
} from '../models/ged.models';

@Injectable({ providedIn: 'root' })
export class TypesDocumentsService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/types-documents/`;

  lister(page = 1, search = ''): Observable<PageResultat<TypeDocumentListe>> {
    let params = new HttpParams().set('page', page);
    if (search.trim()) params = params.set('search', search.trim());
    return this.http.get<PageResultat<TypeDocumentListe>>(this.url, { params });
  }

  obtenir(id: number): Observable<TypeDocument> {
    return this.http.get<TypeDocument>(`${this.url}${id}/`);
  }

  creer(data: TypeDocumentWrite): Observable<TypeDocument> {
    return this.http.post<TypeDocument>(this.url, data);
  }

  modifier(id: number, data: Partial<TypeDocumentWrite>): Observable<TypeDocument> {
    return this.http.patch<TypeDocument>(`${this.url}${id}/`, data);
  }

  supprimer(id: number): Observable<void> {
    return this.http.delete<void>(`${this.url}${id}/`);
  }

  listerChamps(typeId: number): Observable<ChampMetadonnee[]> {
    return this.http.get<ChampMetadonnee[]>(`${this.url}${typeId}/champs/`);
  }

  ajouterChamp(typeId: number, data: ChampMetadonneeWrite): Observable<ChampMetadonnee> {
    return this.http.post<ChampMetadonnee>(`${this.url}${typeId}/champs/`, data);
  }

  modifierChamp(
    typeId: number,
    champId: number,
    data: Partial<ChampMetadonneeWrite>,
  ): Observable<ChampMetadonnee> {
    return this.http.patch<ChampMetadonnee>(
      `${this.url}${typeId}/champs/${champId}/`,
      data,
    );
  }

  supprimerChamp(typeId: number, champId: number): Observable<void> {
    return this.http.delete<void>(`${this.url}${typeId}/champs/${champId}/`);
  }
}
