import { Injectable, signal } from '@angular/core';
import { Langue } from '../models/auth.models';

const CLE_LANGUE = 'ged.langue';

@Injectable({ providedIn: 'root' })
export class LangueService {
  readonly langue = signal<Langue>(this.lireLangue());

  constructor() {
    this.appliquerAttributs(this.langue());
  }

  appliquer(langue: Langue): void {
    this.langue.set(langue);
    this.appliquerAttributs(langue);
    try {
      localStorage.setItem(CLE_LANGUE, langue);
    } catch {
      // La langue reste active pour cette session si le stockage est indisponible.
    }
  }

  private appliquerAttributs(langue: Langue): void {
    document.documentElement.lang = langue;
    document.documentElement.dir = langue === 'ar' ? 'rtl' : 'ltr';
  }

  private lireLangue(): Langue {
    try {
      const langue = localStorage.getItem(CLE_LANGUE);
      return langue === 'ar' || langue === 'en' ? langue : 'fr';
    } catch {
      return 'fr';
    }
  }
}
