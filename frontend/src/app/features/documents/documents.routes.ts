import { Routes } from '@angular/router';

import { permissionGuard } from '../../core/guards/permission.guard';

export const documentsRoutes: Routes = [
  {
    path: '',
    title: 'Documents · GED ENG',
    canActivate: [permissionGuard],
    data: { permissions: ['document.consulter', 'document.creer'] },
    loadComponent: () =>
      import('./pages/documents/documents.component').then((m) => m.DocumentsComponent),
  },
  {
    path: 'types',
    title: 'Types de documents · GED ENG',
    canActivate: [permissionGuard],
    data: { permission: 'type_document.consulter' },
    loadComponent: () =>
      import('./pages/types-documents/types-documents.component').then(
        (m) => m.TypesDocumentsComponent,
      ),
  },
  {
    path: 'dossiers',
    title: 'Dossiers · GED ENG',
    canActivate: [permissionGuard],
    data: { permission: 'dossier.consulter' },
    loadComponent: () =>
      import('./pages/dossiers/dossiers.component').then((m) => m.DossiersComponent),
  },
  {
    path: ':id',
    title: 'Fiche documentaire · GED ENG',
    canActivate: [permissionGuard],
    data: { permission: 'document.consulter' },
    loadComponent: () =>
      import('./pages/document-detail/document-detail.component').then(
        (m) => m.DocumentDetailComponent,
      ),
  },
];
