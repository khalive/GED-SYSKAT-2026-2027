import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../environments/environment';
import {
  DemandeDuplicata,
  EtapeWorkflow,
  PageResultat,
  Paiement,
  PieceJustificative,
} from './workflow.models';

@Injectable({ providedIn: 'root' })
export class WorkflowService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiUrl;

  demandes(statut = ''): Observable<PageResultat<DemandeDuplicata>> {
    let params = new HttpParams();
    if (statut) params = params.set('statut', statut);
    return this.http.get<PageResultat<DemandeDuplicata>>(
      `${this.base}/demandes-duplicata/`,
      { params },
    );
  }

  creerDemande(type_demande: string, motif: string): Observable<DemandeDuplicata> {
    return this.http.post<DemandeDuplicata>(
      `${this.base}/demandes-duplicata/`,
      { type_demande, motif },
    );
  }

  transitionDemande(
    id: number,
    action: 'soumettre' | 'annuler' | 'verifier' | 'demander-paiement' | 'demarrer-validation' | 'accepter' | 'rejeter' | 'livrer',
    payload: Record<string, string> = {},
  ): Observable<DemandeDuplicata> {
    return this.http.post<DemandeDuplicata>(
      `${this.base}/demandes-duplicata/${id}/${action}/`,
      payload,
    );
  }

  deposerPiece(demande: number, type_piece: string, fichier: File): Observable<PieceJustificative> {
    const data = new FormData();
    data.append('type_piece', type_piece);
    data.append('fichier', fichier);
    return this.http.post<PieceJustificative>(
      `${this.base}/pieces-justificatives/deposer/${demande}/`,
      data,
    );
  }

  verifierPiece(id: number): Observable<PieceJustificative> {
    return this.http.post<PieceJustificative>(
      `${this.base}/pieces-justificatives/${id}/verifier/`,
      {},
    );
  }

  creerEtape(demande: number, ordre: number, role_requis: string): Observable<EtapeWorkflow> {
    return this.http.post<EtapeWorkflow>(`${this.base}/etapes-workflow/`, {
      demande,
      ordre,
      role_requis,
    });
  }

  traiterEtape(
    id: number,
    action: 'approuver' | 'rejeter',
    payload: Record<string, string>,
  ): Observable<EtapeWorkflow> {
    return this.http.post<EtapeWorkflow>(
      `${this.base}/etapes-workflow/${id}/${action}/`,
      payload,
    );
  }

  creerPaiement(data: {
    demande: number;
    montant: string;
    mode: Paiement['mode'];
    numero_recu: string;
  }): Observable<Paiement> {
    return this.http.post<Paiement>(`${this.base}/paiements/`, data);
  }

  confirmerPaiement(id: number): Observable<Paiement> {
    return this.http.post<Paiement>(`${this.base}/paiements/${id}/confirmer/`, {});
  }

  genererDocument(
    demande: number,
    numero_officiel: string,
    fichier: File,
  ): Observable<DemandeDuplicata['document_genere']> {
    const data = new FormData();
    data.append('demande', String(demande));
    data.append('numero_officiel', numero_officiel);
    data.append('fichier', fichier);
    return this.http.post<NonNullable<DemandeDuplicata['document_genere']>>(
      `${this.base}/documents-generes/`,
      data,
    );
  }
}
