import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { AuthService } from '../../../../core/services/auth.service';
import { NotificationService } from '../../../../core/services/notification.service';
import { TraductionService } from '../../../../core/services/traduction.service';
import { TypesDocumentsService } from '../../services/types-documents.service';
import { TypesDocumentsComponent } from './types-documents.component';

describe('TypesDocumentsComponent — erreurs de formulaire', () => {
  let fixture: ComponentFixture<TypesDocumentsComponent>;
  let service: {
    lister: ReturnType<typeof vi.fn>;
    obtenir: ReturnType<typeof vi.fn>;
    ajouterChamp: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    service = {
      lister: vi.fn().mockReturnValue(
        of({
          results: [
            {
              id: 1,
              code: 'ETUDIANT',
              libelle: 'Dossier étudiant',
              libelle_ar: '',
              confidentiel: false,
            },
          ],
          next: null,
        }),
      ),
      obtenir: vi.fn().mockReturnValue(
        of({
          id: 1,
          code: 'ETUDIANT',
          libelle: 'Dossier étudiant',
          libelle_ar: '',
          confidentiel: false,
          roles_autorises: [],
          champs: [],
        }),
      ),
      ajouterChamp: vi.fn().mockReturnValue(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 400,
              error: { nom: ['Le nom du champ est invalide.'] },
            }),
        ),
      ),
    };

    await TestBed.configureTestingModule({
      imports: [TypesDocumentsComponent],
      providers: [
        {
          provide: AuthService,
          useValue: { hasPermission: () => true },
        },
        {
          provide: NotificationService,
          useValue: { succes: vi.fn(), erreur: vi.fn() },
        },
        {
          provide: TraductionService,
          useValue: {
            traduire: (cle: string) => cle,
            traduireTexte: (texte: string) => texte,
          },
        },
        { provide: TypesDocumentsService, useValue: service },
      ],
    }).compileComponents();
  });

  it('affiche sous le champ l’erreur 400 renvoyée par l’API', () => {
    fixture = TestBed.createComponent(TypesDocumentsComponent);
    fixture.detectChanges();

    const boutonModifier = fixture.nativeElement.querySelector(
      '.table-wrap tbody button',
    ) as HTMLButtonElement;
    boutonModifier.click();
    fixture.detectChanges();

    const nom = fixture.nativeElement.querySelector(
      '.new-field [formControlName="nom"]',
    ) as HTMLInputElement;
    nom.value = 'champ_invalide';
    nom.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const formulaire = fixture.nativeElement.querySelector(
      '.new-field',
    ) as HTMLFormElement;
    formulaire.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();

    expect(service.ajouterChamp).toHaveBeenCalledWith(1, {
      nom: 'champ_invalide',
      type_champ: 'texte',
      obligatoire: false,
    });
    expect(fixture.nativeElement.querySelector('.new-field .erreur-champ')?.textContent)
      .toContain('Le nom du champ est invalide.');

    fixture.destroy();
  });
});
