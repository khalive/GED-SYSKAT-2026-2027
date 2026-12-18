import { Routes } from '@angular/router';

import {
  administrationGuard,
  ancienEtudiantGuard,
  auditGuard,
  authGuard,
  directionGuard,
  guestGuard,
} from './core/guards/auth.guard';
import { permissionGuard } from './core/guards/permission.guard';

export const routes: Routes = [
  {
    path: 'login',
    title: 'Connexion · GED ENG',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'inscription',
    title: 'Créer un compte · GED ENG',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/register/register.component').then((m) => m.RegisterComponent),
  },
  {
    path: 'inscription-ancien-etudiant',
    title: 'Inscription alumni · GED ENG',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/anciens-etudiants/inscription/inscription-ancien-etudiant.component').then(
        (m) => m.InscriptionAncienEtudiantComponent,
      ),
  },
  {
    path: 'mot-de-passe-oublie',
    title: 'Mot de passe oublié · GED ENG',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/forgot-password/forgot-password.component').then((m) => m.ForgotPasswordComponent),
  },
  {
    // Pas de guest guard : le lien de l'e-mail doit fonctionner même si une session est ouverte.
    path: 'reinitialiser-mot-de-passe',
    title: 'Nouveau mot de passe · GED ENG',
    loadComponent: () =>
      import('./features/auth/reset-password/reset-password.component').then((m) => m.ResetPasswordComponent),
  },
  {
    path: 'confirmer-changement-email',
    title: 'Confirmer l’adresse e-mail · GED ENG',
    loadComponent: () =>
      import('./features/auth/confirm-email-change/confirm-email-change.component').then(
        (m) => m.ConfirmEmailChangeComponent,
      ),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./core/layout/shell/shell.component').then((m) => m.ShellComponent),
    children: [
      {
        path: 'accueil',
        title: 'Accueil · GED ENG',
        loadComponent: () => import('./features/accueil/accueil.component').then((m) => m.AccueilComponent),
      },
      {
        path: 'profil',
        title: 'Mon profil · GED ENG',
        loadComponent: () => import('./features/profil/profil.component').then((m) => m.ProfilComponent),
      },
      {
        path: 'aide',
        title: 'Aide · GED ENG',
        loadComponent: () => import('./features/help/help.component').then((m) => m.HelpComponent),
      },
      {
        path: 'utilisateurs',
        title: 'Utilisateurs · GED ENG',
        canActivate: [administrationGuard],
        loadComponent: () =>
          import('./features/utilisateurs/utilisateurs.component').then((m) => m.UtilisateursComponent),
      },
      {
        path: 'roles',
        title: 'Rôles et permissions · GED ENG',
        canActivate: [administrationGuard],
        loadComponent: () => import('./features/roles/roles.component').then((m) => m.RolesComponent),
      },
      {
        path: 'audit',
        title: 'Journal d’audit · GED ENG',
        canActivate: [auditGuard],
        loadComponent: () => import('./features/audit/audit.component').then((m) => m.AuditComponent),
      },
      {
        path: 'documents',
        loadChildren: () =>
          import('./features/documents/documents.routes').then((m) => m.documentsRoutes),
      },
      {
        path: 'numerisation',
        title: 'Numérisation · GED ENG',
        canActivate: [permissionGuard],
        data: { permission: 'lots.consulter' },
        loadComponent: () =>
          import('./features/documents/pages/numerisation/numerisation.component').then(
            (m) => m.NumerisationComponent,
          ),
      },
      {
        path: 'demandes',
        title: 'Demandes · GED ENG',
        canActivate: [permissionGuard],
        data: {
          permissions: [
            'demandes.creer',
            'demandes.suivre',
            'dossiers_etudiants.consulter',
            'duplicata.verifier',
            'demandes.valider',
            'paiements.verifier',
            'documents.generer',
          ],
        },
        loadComponent: () =>
          import('./features/workflow/demandes.component').then((m) => m.DemandesComponent),
      },
      {
        path: 'conservation',
        title: 'Conservation · GED ENG',
        canActivate: [permissionGuard],
        data: {
          permissions: [
            'conservation.gerer',
            'emplacements.gerer',
            'eliminations.etablir',
            'eliminations.valider',
            'eliminations.executer',
          ],
        },
        loadComponent: () =>
          import('./features/conservation/conservation.component').then(
            (m) => m.ConservationComponent,
          ),
      },
      {
        path: 'systeme',
        title: 'Système & Sauvegardes · GED ENG',
        canActivate: [permissionGuard],
        data: {
          permissions: [
            'sauvegardes.gerer',
            'supervision.consulter',
            'systeme.parametres.gerer',
          ],
        },
        loadComponent: () =>
          import('./features/core/systeme.component').then((m) => m.SystemeComponent),
      },
      {
        path: 'direction',
        title: 'Espace Direction · GED ENG',
        canActivate: [directionGuard],
        loadComponent: () =>
          import('./features/direction/direction.component').then((m) => m.DirectionComponent),
      },
      {
        path: 'scolarite',
        title: 'Espace Scolarité · GED ENG',
        canActivate: [permissionGuard],
        data: {
          permissions: [
            'dossiers_etudiants.consulter',
            'duplicata.verifier',
            'documents.generer',
          ],
        },
        loadComponent: () =>
          import('./features/scolarite/scolarite.component').then((m) => m.ScolariteComponent),
      },
      {
        path: 'financier',
        title: 'Espace Financier · GED ENG',
        canActivate: [permissionGuard],
        data: { permission: 'paiements.verifier' },
        loadComponent: () =>
          import('./features/financier/financier.component').then((m) => m.FinancierComponent),
      },
      {
        path: 'rh',
        title: 'Espace Agent RH · GED ENG',
        canActivate: [permissionGuard],
        data: {
          permissions: ['dossiers_personnel.consulter', 'dossiers_personnel.gerer'],
        },
        loadComponent: () =>
          import('./features/rh/rh.component').then((m) => m.RhComponent),
      },
      {
        path: 'enseignant',
        title: 'Espace Enseignant · GED ENG',
        canActivate: [permissionGuard],
        data: { permission: 'pv_notes.consulter' },
        loadComponent: () =>
          import('./features/enseignant/enseignant.component').then((m) => m.EnseignantComponent),
      },
      {
        path: 'profil-etudiant',
        title: 'Mon parcours étudiant · GED ENG',
        canActivate: [ancienEtudiantGuard],
        loadComponent: () =>
          import('./features/anciens-etudiants/profil/profil-ancien-etudiant.component').then(
            (m) => m.ProfilAncienEtudiantComponent,
          ),
      },
      { path: '', pathMatch: 'full', redirectTo: 'accueil' },
    ],
  },
  { path: '**', redirectTo: 'accueil' },
];
