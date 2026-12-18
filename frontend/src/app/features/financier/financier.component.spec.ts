import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { TraductionService } from '../../core/services/traduction.service';
import { Paiement } from '../workflow/workflow.models';
import { FinancierComponent } from './financier.component';

describe('FinancierComponent', () => {
  let fixture: ComponentFixture<FinancierComponent>;
  let http: HttpTestingController;
  let notifications: { succes: ReturnType<typeof vi.fn>; erreur: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    notifications = { succes: vi.fn(), erreur: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [FinancierComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: {} },
        { provide: NotificationService, useValue: notifications },
        { provide: TraductionService, useValue: { traduire: (key: string) => key } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(FinancierComponent);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne('/api/paiements/').flush({ count: 1, next: null, previous: null, results: [paiementMobileMoney] });
    fixture.detectChanges();
  });

  afterEach(() => {
    http.verify();
    fixture.destroy();
  });

  it('affiche le reçu, ouvre la modale de vérification et valide le paiement', () => {
    expect(fixture.nativeElement.textContent).toContain('REC-MOCK-2026-A1B2C3');
    expect(fixture.nativeElement.textContent).toContain('2,000');

    boutonAvecTexte('financier.action.verify').click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[role="dialog"]')).not.toBeNull();
    boutonAvecTexte('financier.action.validate').click();
    fixture.detectChanges();

    const requete = http.expectOne('/api/paiements/15/valider/');
    expect(requete.request.method).toBe('POST');
    requete.flush({ ...paiementMobileMoney, statut: 'valide' });
    fixture.detectChanges();

    expect(notifications.succes).toHaveBeenCalledWith('financier.validated-ok');
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('financier.statut.valide');
  });

  it('exige un motif et refuse le paiement via la modale', () => {
    boutonAvecTexte('financier.action.verify').click();
    fixture.detectChanges();

    const boutonRefus = boutonAvecTexte('financier.action.refuser');
    expect(boutonRefus.disabled).toBe(true);

    const motif = fixture.nativeElement.querySelector('textarea[formControlName="motif"]') as HTMLTextAreaElement;
    motif.value = 'Reçu illisible';
    motif.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(boutonRefus.disabled).toBe(false);

    boutonRefus.click();
    fixture.detectChanges();

    const requete = http.expectOne('/api/paiements/15/refuser/');
    expect(requete.request.method).toBe('POST');
    expect(requete.request.body).toEqual({ motif: 'Reçu illisible' });
    requete.flush({ ...paiementMobileMoney, statut: 'refuse', motif_refus: 'Reçu illisible' });
    fixture.detectChanges();

    expect(notifications.succes).toHaveBeenCalledWith('financier.refused-ok');
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
  });

  it('does not offer manual verification for an online provider transaction', () => {
    fixture.destroy();
    fixture = TestBed.createComponent(FinancierComponent);
    fixture.detectChanges();
    http.expectOne('/api/paiements/').flush({
      count: 1,
      next: null,
      previous: null,
      results: [{ ...paiementMobileMoney, mode: 'bankily', numero_recu: '', reference_externe: 'BKL-REF' }],
    });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('financier.bankily.awaiting-provider');
    expect(fixture.nativeElement.textContent).not.toContain('financier.action.verify');
  });

  function boutonAvecTexte(texte: string): HTMLButtonElement {
    const bouton = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((element) => element.textContent?.includes(texte));
    if (!bouton) throw new Error(`Button not found: ${texte}`);
    return bouton;
  }
});

const paiementMobileMoney: Paiement = {
  id: 15,
  demande: 37,
  demande_numero: 'DUP-2026-001',
  montant: '2000.00',
  mode: 'mobile_money',
  statut: 'en_attente',
  numero_recu: 'REC-MOCK-2026-A1B2C3',
};
