import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { of, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';

import { NotificationService } from '../../../../core/services/notification.service';
import { AuthService } from '../../../../core/services/auth.service';
import { TraductionService } from '../../../../core/services/traduction.service';
import { documentsRoutes } from '../../documents.routes';
import { DocumentsService } from '../../services/documents.service';
import { DossiersService } from '../../services/dossiers.service';
import { TypesDocumentsService } from '../../services/types-documents.service';
import { VersionsService } from '../../services/versions.service';
import { DocumentsComponent } from './documents.component';

describe('DocumentsComponent — création de fiche', () => {
  let fixture: ComponentFixture<DocumentsComponent>;
  let typesDisponibles: Array<{ id: number; code: string; libelle: string }>;
  let permissions: Set<string>;
  let nombreChargementsDocuments: number;
  let documentsService: {
    lister: ReturnType<typeof vi.fn>;
    creer: ReturnType<typeof vi.fn>;
  };
  let typesService: {
    lister: ReturnType<typeof vi.fn>;
    obtenir: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    typesDisponibles = [{ id: 1, code: 'TEST', libelle: 'Type de test' }];
    permissions = new Set(['document.consulter', 'document.creer']);
    nombreChargementsDocuments = 0;
    documentsService = {
      lister: vi.fn().mockImplementation(() => {
        nombreChargementsDocuments += 1;
        return of({
          results: nombreChargementsDocuments === 1
            ? []
            : [{
                id: 42,
                reference: 'DOC-TEST',
                titre: 'Fiche de test',
                type_document_libelle: 'Type de test',
                dossier_cote: null,
                annee_document: null,
                statut: 'brouillon',
              }],
          next: null,
        });
      }),
      creer: vi.fn().mockReturnValue(
        of({
          id: 42,
          reference: 'DOC-TEST',
          titre: 'Fiche de test',
          titre_ar: '',
          type_document: 1,
          dossier: null,
          lot: null,
          emplacement: null,
          langue: 'fr',
          annee_document: null,
          statut: 'brouillon',
          classification: 'interne',
          metadonnees: {},
          empreinte_sha256: '',
          cree_par: 1,
          date_creation: '2026-01-01T00:00:00Z',
          version_courante: null,
          nb_pages: 0,
        }),
      ),
    };
    typesService = {
      lister: vi.fn().mockImplementation(() =>
        of({ results: typesDisponibles, next: null }),
      ),
      obtenir: vi.fn().mockReturnValue(of({ champs: [] })),
    };

    await TestBed.configureTestingModule({
      imports: [DocumentsComponent],
      providers: [
        provideRouter([{ path: 'documents', children: documentsRoutes }]),
        {
          provide: AuthService,
          useValue: { hasPermission: (code: string) => permissions.has(code) },
        },
        {
          provide: NotificationService,
          useValue: {
            succes: vi.fn(),
            erreur: vi.fn(),
            avertissement: vi.fn(),
          },
        },
        {
          provide: TraductionService,
          useValue: {
            traduire: (cle: string) => cle,
            traduireTexte: (texte: string) => texte,
          },
        },
        { provide: DocumentsService, useValue: documentsService },
        { provide: TypesDocumentsService, useValue: typesService },
        { provide: DossiersService, useValue: { lister: vi.fn() } },
        { provide: VersionsService, useValue: { creer: vi.fn() } },
      ],
    }).compileComponents();
  });

  function ouvrirModal(): void {
    fixture = TestBed.createComponent(DocumentsComponent);
    fixture.detectChanges();
    const declencheur = fixture.nativeElement.querySelector('header button') as HTMLButtonElement;
    declencheur.click();
    fixture.detectChanges();
  }

  it('affiche le formulaire même sans type chargé pour un profil autorisé à créer', () => {
    typesDisponibles = [];
    ouvrirModal();

    expect(typesService.lister).toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('form')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[formControlName="reference"]')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('documents.no-type');
    expect(
      fixture.nativeElement.querySelector('button[type="submit"]').disabled,
    ).toBe(true);

    fixture.destroy();
  });

  it('permet à un profil avec le seul droit de création d’ouvrir le formulaire', async () => {
    permissions = new Set(['document.creer']);
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/documents', DocumentsComponent);

    const declencheur = harness.routeNativeElement!.querySelector(
      'header button',
    ) as HTMLButtonElement;
    expect(declencheur).not.toBeNull();
    declencheur.click();
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();

    expect(harness.routeNativeElement!.querySelector('[role="dialog"]')).not.toBeNull();
    expect(documentsService.lister).not.toHaveBeenCalled();
    expect(typesService.lister).toHaveBeenCalled();

    harness.fixture.destroy();
  });

  it('garde la recherche rapide indépendante de l’ouverture du formulaire', () => {
    ouvrirModal();
    const recherche = fixture.nativeElement.querySelector(
      'input[type="search"]',
    ) as HTMLInputElement;
    recherche.value = 'DOC-TEST';
    recherche.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const appliquer = fixture.nativeElement.querySelector(
      '.filter-apply',
    ) as HTMLButtonElement;
    appliquer.click();
    fixture.detectChanges();

    expect(documentsService.lister).toHaveBeenLastCalledWith(
      1,
      'DOC-TEST',
      expect.any(Object),
    );
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).not.toBeNull();
    fixture.destroy();
  });

  it('crée la fiche, ferme la modale et recharge la liste avec le seul droit de création', async () => {
    ouvrirModal();
    const boutonSoumission = fixture.nativeElement.querySelector(
      'button[type="submit"]',
    ) as HTMLButtonElement;
    expect(boutonSoumission.disabled).toBe(true);

    const reference = fixture.nativeElement.querySelector(
      '[formControlName="reference"]',
    ) as HTMLInputElement;
    reference.value = 'DOC-TEST';
    reference.dispatchEvent(new Event('input'));

    const titre = fixture.nativeElement.querySelector(
      '[formControlName="titre"]',
    ) as HTMLInputElement;
    titre.value = 'Fiche de test';
    titre.dispatchEvent(new Event('input'));

    const type = fixture.nativeElement.querySelector(
      '[formControlName="type_document"]',
    ) as HTMLSelectElement;
    type.value = type.options[1].value;
    type.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(boutonSoumission.disabled).toBe(false);

    const formulaire = fixture.nativeElement.querySelector('form') as HTMLFormElement;
    formulaire.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(documentsService.creer).toHaveBeenCalledWith(
      expect.objectContaining({
        reference: 'DOC-TEST',
        titre: 'Fiche de test',
        type_document: 1,
      }),
    );
    expect(documentsService.lister).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('tbody')?.textContent).toContain('DOC-TEST');

    fixture.destroy();
  });

  it('affiche sous le champ référence le refus de doublon renvoyé par l’API', async () => {
    documentsService.creer.mockReturnValueOnce(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 400,
            error: { reference: ['Cette référence existe déjà.'] },
          }),
      ),
    );
    ouvrirModal();

    const remplirChamp = (nom: string, valeur: string): void => {
      const champ = fixture.nativeElement.querySelector(
        `[formControlName="${nom}"]`,
      ) as HTMLInputElement;
      champ.value = valeur;
      champ.dispatchEvent(new Event('input'));
    };
    remplirChamp('reference', 'DOC-TEST');
    remplirChamp('titre', 'Fiche en doublon');

    const type = fixture.nativeElement.querySelector(
      '[formControlName="type_document"]',
    ) as HTMLSelectElement;
    type.value = type.options[1].value;
    type.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    const formulaire = fixture.nativeElement.querySelector('form') as HTMLFormElement;
    formulaire.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[formControlName="reference"]')
      .parentElement.textContent).toContain('Cette référence existe déjà.');
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).not.toBeNull();

    fixture.destroy();
  });

  it('bloque la soumission et affiche une erreur pour champ obligatoire vide ou année invalide', () => {
    ouvrirModal();

    const reference = fixture.nativeElement.querySelector(
      '[formControlName="reference"]',
    ) as HTMLInputElement;
    reference.value = '';
    reference.dispatchEvent(new Event('input'));
    reference.dispatchEvent(new Event('blur'));

    const titre = fixture.nativeElement.querySelector(
      '[formControlName="titre"]',
    ) as HTMLInputElement;
    titre.value = 'Fiche test';
    titre.dispatchEvent(new Event('input'));

    const type = fixture.nativeElement.querySelector(
      '[formControlName="type_document"]',
    ) as HTMLSelectElement;
    type.value = type.options[1].value;
    type.dispatchEvent(new Event('change'));

    const annee = fixture.nativeElement.querySelector(
      '[formControlName="annee_document"]',
    ) as HTMLInputElement;
    annee.value = '-1';
    annee.dispatchEvent(new Event('input'));
    annee.dispatchEvent(new Event('blur'));
    fixture.detectChanges();

    const boutonSoumission = fixture.nativeElement.querySelector(
      'button[type="submit"]',
    ) as HTMLButtonElement;
    expect(boutonSoumission.disabled).toBe(true);
    expect(reference.parentElement?.textContent).toContain('validation.required');
    expect(annee.parentElement?.textContent).toContain('validation.range');

    fixture.destroy();
  });
});
