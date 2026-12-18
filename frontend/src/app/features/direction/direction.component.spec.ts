import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { TraductionService } from '../../core/services/traduction.service';
import { DemandeDuplicata } from '../workflow/workflow.models';
import { DirectionComponent } from './direction.component';

describe('DirectionComponent — validation et signature des duplicatas', () => {
  let fixture: ComponentFixture<DirectionComponent>;
  let http: HttpTestingController;
  let notifications: { succes: ReturnType<typeof vi.fn>; erreur: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    notifications = { succes: vi.fn(), erreur: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [DirectionComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            hasPermission: (code: string) =>
              code === 'demandes.valider' || code === 'documents.signer',
          },
        },
        { provide: NotificationService, useValue: notifications },
        { provide: TraductionService, useValue: { traduire: (key: string) => key } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DirectionComponent);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    fixture.destroy();
  });

  it('accepts a request through the action API and refreshes the queue', () => {
    fixture.detectChanges();
    chargerInitial(demandeEnValidation);

    boutonAvecTexte('direction.action.accept').click();
    fixture.detectChanges();

    const acceptation = http.expectOne('/api/demandes-duplicata/37/accepter/');
    expect(acceptation.request.method).toBe('POST');
    acceptation.flush({ ...demandeEnValidation, statut: 'acceptee' });
    http.expectOne('/api/demandes-duplicata/').flush({
      results: [{ ...demandeEnValidation, statut: 'acceptee' }],
    });
    fixture.detectChanges();

    expect(notifications.succes).toHaveBeenCalledWith('requests.action.accepter');
  });

  it('signs the generated official document and refreshes the pending-signature queue', () => {
    fixture.detectChanges();
    chargerInitial(demandeASigner);

    boutonAvecTexte('direction.action.sign').click();
    fixture.detectChanges();

    const signature = http.expectOne('/api/documents-generes/84/signer/');
    expect(signature.request.method).toBe('POST');
    signature.flush({
      ...demandeASigner.document_genere,
      signe: true,
      signe_par: 5,
    });
    http.expectOne('/api/demandes-duplicata/').flush({
      results: [
        {
          ...demandeASigner,
          document_genere: { ...demandeASigner.document_genere!, signe: true },
        },
      ],
    });
    fixture.detectChanges();

    expect(notifications.succes).toHaveBeenCalledWith('requests.signed-ok');
    expect(fixture.nativeElement.textContent).not.toContain('direction.action.sign');
  });

  it('does not expose signing to a user without the signing permission', () => {
    vi.spyOn(TestBed.inject(AuthService), 'hasPermission')
      .mockImplementation((code: string) => code === 'demandes.valider');
    fixture.detectChanges();
    chargerInitial(demandeASigner);

    expect(fixture.nativeElement.textContent).not.toContain('direction.action.sign');
    expect(fixture.nativeElement.textContent).toContain('direction.action.consulter');
  });

  function chargerInitial(demande: DemandeDuplicata): void {
    http.expectOne('/api/demandes-duplicata/').flush({ results: [demande] });
    http.expectOne('/api/documents/').flush({ results: [] });
    fixture.detectChanges();
  }

  function boutonAvecTexte(texte: string): HTMLButtonElement {
    const bouton = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((element) => element.textContent?.includes(texte));
    if (!bouton) throw new Error(`Button not found: ${texte}`);
    return bouton;
  }
});

const demandeEnValidation: DemandeDuplicata = {
  id: 37,
  numero_demande: 'DUP-2026-001',
  demandeur: 1,
  demandeur_username: 'mohamed',
  demandeur_matricule: 'MAT-1995',
  type_demande: 'duplicata_diplome',
  statut: 'en_validation',
  motif: 'Diplôme perdu',
  date_depot: '2026-12-01T10:00:00Z',
  tarif_mru: '2000.00',
  document_original: 45,
  document_original_reference: 'DOC-452',
  pieces: [],
  etapes: [],
  paiement: null,
  document_genere: null,
};

const demandeASigner: DemandeDuplicata = {
  ...demandeEnValidation,
  statut: 'acceptee',
  document_genere: {
    id: 84,
    numero_officiel: 'DUP-2026-0087',
    code_qr: 'code-qr',
    fichier: 'generes/duplicata.pdf',
    signe: false,
  },
};
