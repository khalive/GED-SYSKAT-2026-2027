import { Injectable, inject } from '@angular/core';

import { DICTIONNAIRE, DICTIONNAIRE_EN } from '../i18n/dictionnaire';
import { LangueService } from './langue.service';

@Injectable({ providedIn: 'root' })
export class TraductionService {
  private readonly langue = inject(LangueService);

  traduire(cle: string, parametres: Record<string, string | number> = {}): string {
    const langue = this.langue.langue();
    const dictionnaire = DICTIONNAIRE[cle];
    const texte =
      (langue === 'en' ? DICTIONNAIRE_EN[cle] : undefined)
      ?? dictionnaire?.[langue]
      ?? dictionnaire?.fr
      ?? this.traduireTexte(cle);
    return texte.replace(/\{\{(\w+)\}\}/g, (correspondance, nom: string) =>
      parametres[nom] === undefined ? correspondance : String(parametres[nom]),
    );
  }

  traduireTexte(texte: string): string {
    if (this.langue.langue() === 'fr') return texte;
    for (const [cle, traduction] of Object.entries(DICTIONNAIRE)) {
      if (traduction.fr !== texte) continue;
      const localisee =
        this.langue.langue() === 'en'
          ? DICTIONNAIRE_EN[cle]
          : traduction[this.langue.langue()];
      if (localisee !== undefined) return localisee;
    }
    return texte;
  }
}
