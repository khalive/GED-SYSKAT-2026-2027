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

  creerDemande(data: {
    type_demande: string;
    motif: string;
    type_piece?: string;
    fichier?: File;
    fichier_cni?: File;
    fichier_declaration_perte?: File;
  }): Observable<DemandeDuplicata> {
    const body = new FormData();
    body.append('type_demande', data.type_demande);
    body.append('motif', data.motif);
    if (data.type_piece) body.append('type_piece', data.type_piece);
    if (data.fichier) body.append('fichier', data.fichier);
    if (data.fichier_cni) body.append('fichier_cni', data.fichier_cni);
    if (data.fichier_declaration_perte) {
      body.append('fichier_declaration_perte', data.fichier_declaration_perte);
    }
    return this.http.post<DemandeDuplicata>(
      `${this.base}/demandes-duplicata/deposer/`,
      body,
    );
  }

  transitionDemande(
    id: number,
    action: 'soumettre' | 'annuler' | 'verifier' | 'demander-paiement' | 'demarrer-validation' | 'accepter' | 'rejeter' | 'demander-complement' | 'livrer',
    payload: Record<string, string> = {},
  ): Observable<DemandeDuplicata> {
    return this.http.post<DemandeDuplicata>(
      `${this.base}/demandes-duplicata/${id}/${action}/`,
      payload,
    );
  }

  lierDocumentOriginal(id: number, reference: string): Observable<DemandeDuplicata> {
    return this.http.post<DemandeDuplicata>(
      `${this.base}/demandes-duplicata/${id}/lier-original/`,
      { reference },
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

  initierPaiementSimule(
    demandeId: number,
    mode: 'mobile_money' | 'virement' | 'especes',
  ): Observable<Paiement> {
    return this.http.post<Paiement>(`${this.base}/demandes/${demandeId}/paiement/`, { mode });
  }

  obtenirPaiementDemande(demandeId: number): Observable<Paiement> {
    return this.http.get<Paiement>(`${this.base}/demandes/${demandeId}/paiement/`);
  }

  simulerPaiement(paiementId: number, resultat: 'succes' | 'echec'): Observable<Paiement> {
    return this.http.post<Paiement>(`${this.base}/paiements/${paiementId}/simuler/`, { resultat });
  }

  listerPaiements(filtres: {
    page?: number;
    statut?: string;
    mode?: string;
    date?: string;
    search?: string;
  } = {}): Observable<PageResultat<Paiement>> {
    let params = new HttpParams();
    if (filtres.page && filtres.page > 1) params = params.set('page', String(filtres.page));
    if (filtres.statut) params = params.set('statut', filtres.statut);
    if (filtres.mode) params = params.set('mode', filtres.mode);
    if (filtres.date) params = params.set('date', filtres.date);
    if (filtres.search) params = params.set('search', filtres.search);
    return this.http.get<PageResultat<Paiement>>(`${this.base}/paiements/`, { params });
  }

  validerPaiement(paiementId: number): Observable<Paiement> {
    return this.http.post<Paiement>(`${this.base}/paiements/${paiementId}/valider/`, {});
  }

  creerPaiement(data: {
    demande: number;
    mode: Paiement['mode'];
    numero_recu: string;
  }): Observable<Paiement> {
    return this.http.post<Paiement>(`${this.base}/paiements/`, data);
  }

  confirmerPaiement(id: number): Observable<Paiement> {
    return this.http.post<Paiement>(`${this.base}/paiements/${id}/confirmer/`, {});
  }

  refuserPaiement(id: number, motif = ''): Observable<Paiement> {
    return this.http.post<Paiement>(`${this.base}/paiements/${id}/refuser/`, { motif });
  }

  initierPaiementBankily(demande: number, telephone_payeur: string): Observable<Paiement & { message?: string }> {
    return this.http.post<Paiement & { message?: string }>(`${this.base}/paiements/initier-en-ligne/`, {
      demande,
      telephone_payeur,
    });
  }

  simulerPaiementSandbox(
    id: number,
    issue: 'SUCCESS' | 'FAILED' | 'CANCELLED' = 'SUCCESS',
  ): Observable<Paiement> {
    return this.http.post<Paiement>(`${this.base}/paiements/${id}/simuler-sandbox/`, { issue });
  }

  statutPaiement(id: number): Observable<Paiement> {
    return this.http.get<Paiement>(`${this.base}/paiements/${id}/statut/`);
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

  signerDocument(id: number): Observable<NonNullable<DemandeDuplicata['document_genere']>> {
    return this.http.post<NonNullable<DemandeDuplicata['document_genere']>>(
      `${this.base}/documents-generes/${id}/signer/`,
      {},
    );
  }

  telechargerDocumentGenere(id: number): Observable<Blob> {
    return this.http.get(`${this.base}/documents-generes/${id}/telecharger/`, {
      responseType: 'blob',
    });
  }

  consulterDocumentGenere(id: number): Observable<Blob> {
    return this.http.get(`${this.base}/documents-generes/${id}/consulter/`, {
      responseType: 'blob',
    });
  }
}
