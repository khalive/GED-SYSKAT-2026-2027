import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { LotsNumerisationService } from './lots-numerisation.service';

describe('LotsNumerisationService', () => {
  let service: LotsNumerisationService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        LotsNumerisationService,
      ],
    });
    service = TestBed.inject(LotsNumerisationService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('sends the selected document type with files imported into a batch', () => {
    const file = new File(['%PDF-1.4'], 'scan.pdf', { type: 'application/pdf' });
    service.importerDocuments(12, 7, [file]).subscribe();

    const request = http.expectOne('/api/lots-numerisation/12/importer/');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toBeInstanceOf(FormData);
    expect(request.request.body.get('type_document')).toBe('7');
    expect(request.request.body.getAll('fichiers')).toEqual([file]);
    request.flush({
      detail: '1 document importé.',
      nb_documents_importes: 1,
      progression: 100,
      statut: 'en_cours',
    });
  });
});
