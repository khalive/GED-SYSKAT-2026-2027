import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { TraductionService } from '../../core/services/traduction.service';
import { DemandeDuplicata } from '../workflow/workflow.models';
import { ScolariteComponent } from './scolarite.component';

describe('ScolariteComponent — documents originaux de duplicata', () => {
  let fixture: ComponentFixture<ScolariteComponent>;
  let http: HttpTestingController;
  let notifications: { succes: ReturnType<typeof vi.fn>; erreur: ReturnType<typeof vi.fn> };
  const demande: DemandeDuplicata = {
    id: 37,
    numero_demande: 'DUP-2026-001',
    demandeur: 1,
    demandeur_username: 'mohamed',
    demandeur_matricule: 'MAT-1995',
    type_demande: 'duplicata_diplome',
    statut: 'en_verification',
    motif: 'Diplôme perdu',
    date_depot: '2026-12-01T10:00:00Z',
    tarif_mru: '2000.00',
    document_original: null,
    document_original_reference: null,
    pieces: [
      { id: 1, demande: 37, type_piece: 'cni', fichier: 'cni.pdf', verifiee: true },
      { id: 2, demande: 37, type_piece: 'declaration_perte', fichier: 'perte.pdf', verifiee: true },
    ],
    etapes: [],
    paiement: null,
    document_genere: null,
  };

  beforeEach(async () => {
    notifications = { succes: vi.fn(), erreur: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [ScolariteComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: { hasPermission: (code: string) => code === 'duplicata.verifier' },
        },
        { provide: NotificationService, useValue: notifications },
        { provide: TraductionService, useValue: { traduire: (key: string) => key } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ScolariteComponent);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    chargerInitial(demande);
    fixture.detectChanges();
  });

  afterEach(() => {
    http.verify();
    fixture.destroy();
  });

  it('requires an archived original before exposing payment and links it through the API', () => {
    expect(fixture.nativeElement.textContent).toContain('scolarite.archive.find-original');
    expect(fixture.nativeElement.textContent).not.toContain('requests.request-payment');

    const boutonRecherche = boutonAvecTexte('scolarite.archive.find-original');
    boutonRecherche.click();
    fixture.detectChanges();

    const reference = fixture.nativeElement.querySelector(
      '[formControlName="reference"]',
    ) as HTMLInputElement;
    reference.value = 'DOC-452';
    reference.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const formulaire = fixture.nativeElement.querySelector(
      '[formControlName="reference"]',
    )!.closest('form') as HTMLFormElement;
    formulaire.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();

    const liaison = http.expectOne('/api/demandes-duplicata/37/lier-original/');
    expect(liaison.request.method).toBe('POST');
    expect(liaison.request.body).toEqual({ reference: 'DOC-452' });
    liaison.flush({
      ...demande,
      document_original: 45,
      document_original_reference: 'DOC-452',
    });
    http.expectOne('/api/demandes-duplicata/').flush({
      results: [{ ...demande, document_original: 45, document_original_reference: 'DOC-452' }],
    });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('requests.request-payment');
    expect(notifications.succes).toHaveBeenCalledWith('scolarite.archive.original-linked');
  });

  it('submits a rejection with the missing-diploma reason from Scolarité', () => {
    boutonAvecTexte('requests.reject').click();
    fixture.detectChanges();

    const motif = fixture.nativeElement.querySelector(
      '[formControlName="motif"]',
    ) as HTMLTextAreaElement;
    expect(motif.value).toBe('Diplôme introuvable dans une archive validée.');
    const formulaire = motif.closest('form') as HTMLFormElement;
    formulaire.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();

    const rejet = http.expectOne('/api/demandes-duplicata/37/rejeter/');
    expect(rejet.request.body).toEqual({
      motif: 'Diplôme introuvable dans une archive validée.',
    });
    rejet.flush({ ...demande, statut: 'rejetee' });
    http.expectOne('/api/demandes-duplicata/').flush({ results: [] });
    fixture.detectChanges();

    expect(notifications.succes).toHaveBeenCalledWith('requests.reject');
  });

  function chargerInitial(demandeInitiale: DemandeDuplicata): void {
    http.expectOne('/api/demandes-duplicata/').flush({ results: [demandeInitiale] });
    http.expectOne('/api/documents/').flush({ results: [] });
    http.expectOne('/api/dossiers/').flush({ results: [] });
  }

  function boutonAvecTexte(texte: string): HTMLButtonElement {
    const bouton = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((element) => element.textContent?.includes(texte));
    if (!bouton) throw new Error(`Button not found: ${texte}`);
    return bouton;
  }
});
