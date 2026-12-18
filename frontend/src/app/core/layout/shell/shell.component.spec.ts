import { Component, signal } from '@angular/core';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TestBed } from '@angular/core/testing';

import { ShellComponent } from './shell.component';
import { AuthService } from '../../services/auth.service';
import { NotificationService } from '../../services/notification.service';
import { ThemeService } from '../../services/theme.service';
import { TraductionService } from '../../services/traduction.service';
import { permissionGuard } from '../../guards/permission.guard';

@Component({ standalone: true, template: '' })
class PageTestComponent {}

describe('ShellComponent — lien actif du sidebar', () => {
  let harness: RouterTestingHarness;
  let permissions = signal(new Set<string>());
  const utilisateur = signal({
    id: 1,
    username: 'admin',
    email: 'admin@example.test',
    first_name: 'Admin',
    last_name: 'Test',
    type_utilisateur: 'administrateur',
    telephone: '',
    langue: 'fr',
    roles: [{ id: 1, code: 'administrateur', libelle: 'Administrateur' }],
    permissions: [] as string[],
    profil_etudiant: null,
    is_staff: true,
  });

  beforeEach(async () => {
    permissions = signal(new Set([
      'document.consulter',
      'type_document.consulter',
      'dossier.consulter',
      'sauvegardes.gerer',
      'supervision.consulter',
      'systeme.parametres.gerer',
    ]));
    utilisateur.set({
      id: 1,
      username: 'admin',
      email: 'admin@example.test',
      first_name: 'Admin',
      last_name: 'Test',
      type_utilisateur: 'administrateur',
      telephone: '',
      langue: 'fr',
      roles: [{ id: 1, code: 'administrateur', libelle: 'Administrateur' }],
      permissions: [...permissions()],
      profil_etudiant: null,
      is_staff: true,
    });

    await TestBed.configureTestingModule({
      imports: [ShellComponent],
      providers: [
        provideRouter([
          {
            path: '',
            component: ShellComponent,
            children: [
              {
                path: 'documents',
                children: [
                  { path: '', component: PageTestComponent },
                  { path: 'types', component: PageTestComponent },
                  { path: 'dossiers', component: PageTestComponent },
                  { path: ':id', component: PageTestComponent },
                ],
              },
              { path: 'accueil', component: PageTestComponent },
              {
                path: 'systeme',
                component: PageTestComponent,
                canActivate: [permissionGuard],
                data: {
                  permissions: [
                    'sauvegardes.gerer',
                    'supervision.consulter',
                    'systeme.parametres.gerer',
                  ],
                },
              },
            ],
          },
        ]),
        {
          provide: AuthService,
          useValue: {
            user: utilisateur,
            hasPermission: (code: string) => permissions().has(code),
            changerLangue: () => undefined,
            logout: () => undefined,
          },
        },
        {
          provide: NotificationService,
          useValue: {
            chargerPreferences: () => undefined,
            chargerServeur: () => undefined,
            chargerEnvoyees: () => undefined,
            demarrerSynchronisation: () => undefined,
            arreterSynchronisation: () => undefined,
            basculerSon: () => undefined,
            sonActif: signal(false),
            envoyees: signal([]),
            historique: signal([]),
            nonLues: signal(0),
            marquerToutesLues: () => undefined,
            marquerLue: () => undefined,
          },
        },
        {
          provide: ThemeService,
          useValue: { theme: signal('light'), basculer: () => undefined },
        },
        {
          provide: TraductionService,
          useValue: {
            traduire: (cle: string) => cle,
            traduireTexte: (texte: string) => texte,
          },
        },
      ],
    }).compileComponents();

    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/accueil', ShellComponent);
  });

  it('affiche les outils documentaires autorisés à un opérateur', () => {
    permissions.set(new Set([
      'document.consulter',
      'document.creer',
      'type_document.consulter',
      'dossier.consulter',
    ]));
    utilisateur.update((user) => ({
      ...user,
      type_utilisateur: 'operateur',
      roles: [{ id: 2, code: 'operateur', libelle: 'Opérateur' }],
    }));
    harness.fixture.detectChanges();

    expect(
      harness.routeNativeElement!.querySelector('.sidebar .nav-item[href="/documents"]'),
    ).not.toBeNull();
    expect(
      harness.routeNativeElement!.querySelector('.sidebar .nav-item[href="/documents/types"]'),
    ).not.toBeNull();
    expect(
      harness.routeNativeElement!.querySelector('.sidebar .nav-item[href="/documents/dossiers"]'),
    ).not.toBeNull();
  });

  it('n’active que le lien correspondant à la route documentaire courante', async () => {
    const liensActifs = (): string[] =>
      Array.from(
        harness.routeNativeElement!.querySelectorAll<HTMLAnchorElement>('.sidebar .nav-item.actif'),
      ).map((lien) => lien.getAttribute('href')!);

    expect(liensActifs()).toEqual(['/accueil']);

    await harness.navigateByUrl('/documents', ShellComponent);
    expect(liensActifs()).toEqual(['/documents']);

    await harness.navigateByUrl('/documents/types', ShellComponent);
    expect(liensActifs()).toEqual(['/documents/types']);

    await harness.navigateByUrl('/documents/dossiers', ShellComponent);
    expect(liensActifs()).toEqual(['/documents/dossiers']);

    await harness.navigateByUrl('/documents/42', ShellComponent);
    expect(liensActifs()).toEqual(['/documents']);

    await harness.navigateByUrl('/documents/fiche-2026-a1b2', ShellComponent);
    expect(liensActifs()).toEqual(['/documents']);

    await harness.navigateByUrl('/documents', ShellComponent);
    expect(liensActifs()).toEqual(['/documents']);
  });

  it('propose et active séparément les trois sections système', async () => {
    const liensSysteme = (): HTMLAnchorElement[] =>
      Array.from(
        harness.routeNativeElement!.querySelectorAll<HTMLAnchorElement>('a.nav-systeme'),
      );
    const liensActifs = (): string[] =>
      Array.from(
        harness.routeNativeElement!.querySelectorAll<HTMLAnchorElement>(
          '.sidebar .nav-item.actif',
        ),
      ).map((lien) => lien.getAttribute('href')!);

    expect(liensSysteme().map((lien) => lien.getAttribute('href'))).toEqual([
      '/systeme#supervision',
      '/systeme#sauvegardes',
      '/systeme#parametres',
    ]);

    for (const fragment of ['supervision', 'sauvegardes', 'parametres']) {
      await harness.navigateByUrl(`/systeme#${fragment}`, ShellComponent);
      expect(liensActifs()).toEqual([`/systeme#${fragment}`]);
    }

    permissions.set(
      new Set(['document.consulter', 'type_document.consulter', 'dossier.consulter']),
    );
    harness.fixture.detectChanges();
    expect(liensSysteme()).toHaveLength(0);

    await harness.navigateByUrl('/accueil', ShellComponent);
    await harness.navigateByUrl('/systeme#parametres', ShellComponent);
    expect(TestBed.inject(Router).url).toBe('/accueil');
  });
});
