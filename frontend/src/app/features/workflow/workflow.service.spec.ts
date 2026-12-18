import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { WorkflowService } from './workflow.service';

describe('WorkflowService', () => {
  let service: WorkflowService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), WorkflowService],
    });
    service = TestBed.inject(WorkflowService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('submits the request and its required documents in one multipart operation', () => {
    const cni = new File(['%PDF-1.4'], 'cni.pdf', { type: 'application/pdf' });
    const declaration = new File(['%PDF-1.4'], 'declaration.pdf', {
      type: 'application/pdf',
    });
    service.creerDemande({
      type_demande: 'duplicata_diplome',
      motif: 'Original perdu',
      fichier_cni: cni,
      fichier_declaration_perte: declaration,
    }).subscribe();

    const request = http.expectOne('/api/demandes-duplicata/deposer/');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toBeInstanceOf(FormData);
    expect(request.request.body.get('type_demande')).toBe('duplicata_diplome');
    expect(request.request.body.get('motif')).toBe('Original perdu');
    expect(request.request.body.get('fichier_cni')).toBe(cni);
    expect(request.request.body.get('fichier_declaration_perte')).toBe(declaration);
    request.flush({ id: 37, statut: 'soumise' });
  });

  it('uploads a supporting file to the request-specific endpoint', () => {
    const file = new File(['identity'], 'identity.pdf', { type: 'application/pdf' });
    service.deposerPiece(37, 'cni', file).subscribe();

    const request = http.expectOne('/api/pieces-justificatives/deposer/37/');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toBeInstanceOf(FormData);
    expect(request.request.body.get('type_piece')).toBe('cni');
    expect(request.request.body.get('fichier')).toBe(file);
    request.flush({
      id: 8,
      demande: 37,
      type_piece: 'cni',
      fichier: 'pieces/identity.pdf',
      verifiee: false,
    });
  });

  it('sends workflow decisions to the dedicated action endpoint', () => {
    service.traiterEtape(15, 'rejeter', { motif: 'Pièce illisible.' }).subscribe();

    const request = http.expectOne('/api/etapes-workflow/15/rejeter/');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ motif: 'Pièce illisible.' });
    request.flush({
      id: 15,
      demande: 37,
      ordre: 1,
      role_requis: 'scolarite',
      statut: 'rejetee',
      assignee_a: 4,
      assignee_username: 'agent',
      date_action: '2026-11-21T08:30:00Z',
      commentaire: 'Pièce illisible.',
    });
  });

  it('links a request to an archived original by reference', () => {
    service.lierDocumentOriginal(37, 'DOC-452').subscribe();

    const request = http.expectOne('/api/demandes-duplicata/37/lier-original/');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ reference: 'DOC-452' });
    request.flush({
      id: 37,
      numero_demande: 'DUP-2026-001',
      demandeur: 1,
      demandeur_username: 'mohamed',
      demandeur_matricule: 'MAT-1995',
      type_demande: 'duplicata_diplome',
      statut: 'en_verification',
      motif: 'Perte',
      date_depot: null,
      tarif_mru: '2000.00',
      document_original: 45,
      document_original_reference: 'DOC-452',
      pieces: [],
      etapes: [],
      paiement: null,
      document_genere: null,
    });
  });

  it('submits the receipt and payment method without accepting a client amount', () => {
    service.creerPaiement({
      demande: 37,
      mode: 'mobile_money',
      numero_recu: 'REC-5521',
    }).subscribe();

    const request = http.expectOne('/api/paiements/');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      demande: 37,
      mode: 'mobile_money',
      numero_recu: 'REC-5521',
    });
    request.flush({
      id: 15,
      demande: 37,
      demande_numero: 'DUP-2026-001',
      montant: '2000.00',
      mode: 'mobile_money',
      statut: 'en_attente',
      numero_recu: 'REC-5521',
    });
  });
});
