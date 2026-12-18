import { Pipe, PipeTransform, inject } from '@angular/core';

import { TraductionService } from '../core/services/traduction.service';

const STATUTS_CONNUS = new Set([
  'brouillon',
  'en_controle',
  'a_valider',
  'valide',
  'archive',
  'rejete',
  'a_eliminer',
  'elimine',
]);

@Pipe({ name: 'statutDoc', pure: false })
export class StatutDocumentPipe implements PipeTransform {
  private readonly traductions = inject(TraductionService);

  transform(statut: string | null | undefined): string {
    if (!statut) return '—';
    const norm = statut.trim().toLowerCase();
    if (STATUTS_CONNUS.has(norm)) {
      return this.traductions.traduire(`doc.status.${norm}`);
    }
    const propre = statut.replace(/_/g, ' ').trim();
    return propre.charAt(0).toUpperCase() + propre.slice(1);
  }
}
