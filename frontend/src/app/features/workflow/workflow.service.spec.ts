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
});
