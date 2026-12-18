import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter } from 'rxjs';

import { TraductionPipe } from '../traduction.pipe';

interface Crumb {
  label: string;
  url: string;
  traduit: boolean;
}

const SEGMENT_LABELS: Record<string, string> = {
  accueil: 'shell.home',
  profil: 'shell.my-account',
  aide: 'footer.help',
  utilisateurs: 'shell.users',
  roles: 'shell.roles',
  audit: 'shell.audit',
  documents: 'shell.documents',
  types: 'shell.document-types',
  dossiers: 'shell.folders',
  numerisation: 'shell.digitization',
  demandes: 'shell.requests',
  conservation: 'shell.conservation',
  systeme: 'shell.backups',
  direction: 'shell.direction',
  scolarite: 'shell.scolarite',
  financier: 'shell.financier',
  rh: 'shell.rh',
  enseignant: 'shell.enseignant',
  'profil-etudiant': 'shell.student-journey',
};

@Component({
  selector: 'app-breadcrumb',
  imports: [RouterLink, TraductionPipe],
  template: `
    @if (crumbs().length > 0) {
      <nav class="breadcrumb" [attr.aria-label]="'breadcrumb.aria' | t">
        @for (crumb of crumbs(); track crumb.url; let last = $last; let first = $first) {
          @if (!first) {
            <span class="sep" aria-hidden="true">/</span>
          }
          @if (last) {
            <span class="current" aria-current="page">
              {{ crumb.traduit ? (crumb.label | t) : crumb.label }}
            </span>
          } @else {
            <a [routerLink]="crumb.url">
              {{ crumb.traduit ? (crumb.label | t) : crumb.label }}
            </a>
          }
        }
      </nav>
    }
  `,
  styles: `
    :host { display: block; }
    .breadcrumb {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: .3rem .5rem;
      margin-bottom: 1.1rem;
      padding: .55rem .9rem;
      border: 1px solid var(--border);
      border-radius: var(--r-sm, 8px);
      background: var(--surface);
      font-size: .84rem;
      color: var(--muted);
    }
    .breadcrumb a {
      color: var(--brand);
      text-decoration: none;
      font-weight: 500;
      transition: opacity .15s;
    }
    .breadcrumb a:hover {
      text-decoration: underline;
    }
    .sep {
      color: var(--muted);
      opacity: .65;
      user-select: none;
    }
    .current {
      color: var(--text);
      font-weight: 600;
    }
    @media (max-width: 600px) {
      .breadcrumb {
        padding: .45rem .7rem;
        font-size: .78rem;
      }
    }
  `,
})
export class BreadcrumbComponent {
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly crumbs = signal<Crumb[]>([]);

  constructor() {
    this.mettreAJour(this.router.url);
    this.router.events
      .pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((e) => this.mettreAJour(e.urlAfterRedirects));
  }

  private mettreAJour(rawUrl: string): void {
    const clean = rawUrl.split('?')[0].split('#')[0];
    const segments = clean.split('/').filter(Boolean);
    if (segments.length === 0) {
      this.crumbs.set([{ label: 'shell.home', url: '/accueil', traduit: true }]);
      return;
    }

    const list: Crumb[] = [];
    if (segments[0] !== 'accueil') {
      list.push({ label: 'shell.home', url: '/accueil', traduit: true });
    }

    let acc = '';
    for (const seg of segments) {
      acc += `/${seg}`;
      const cle = SEGMENT_LABELS[seg];
      if (cle) {
        list.push({ label: cle, url: acc, traduit: true });
      } else if (/^\d+$/.test(seg)) {
        list.push({ label: `#${seg}`, url: acc, traduit: false });
      } else {
        list.push({ label: seg, url: acc, traduit: false });
      }
    }
    this.crumbs.set(list);
  }
}
