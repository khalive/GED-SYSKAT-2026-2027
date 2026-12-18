import { Component, HostListener, OnDestroy, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { IsActiveMatchOptions, NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';

import { LIBELLES_TYPE, Langue } from '../../models/auth.models';
import { AuthService } from '../../services/auth.service';
import { NotificationService } from '../../services/notification.service';
import { TraductionService } from '../../services/traduction.service';
import { ThemeService } from '../../services/theme.service';
import { messageApi } from '../../utils/http-erreur';
import { IconComponent } from '../../../shared/icon/icon.component';
import { BreadcrumbComponent } from '../../../shared/breadcrumb/breadcrumb.component';
import { ConfirmModalComponent } from '../../../shared/modal/confirm-modal.component';
import { TraductionPipe } from '../../../shared/traduction.pipe';

const CLE_SIDEBAR = 'ged.sidebar';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent, BreadcrumbComponent, ConfirmModalComponent, TraductionPipe],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.scss',
})
export class ShellComponent implements OnDestroy {
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  protected readonly notifs = inject(NotificationService);
  private readonly traductions = inject(TraductionService);
  private readonly router = inject(Router);

  protected readonly reduit = signal(this.lireReduit());
  protected readonly mobileOuvert = signal(false);
  protected readonly menu = signal<'notif' | 'user' | null>(null);
  protected readonly ongletNotif = signal<'recues' | 'envoyees'>('recues');
  protected readonly deconnexionModaleOuverte = signal(false);
  protected readonly annee = new Date().getFullYear();
  protected readonly routeExacte: IsActiveMatchOptions = {
    paths: 'exact',
    queryParams: 'ignored',
    matrixParams: 'ignored',
    fragment: 'ignored',
  };
  protected readonly urlCourante = signal(this.router.url);
  protected readonly estRouteDocuments = computed(() => {
    const chemin = this.urlCourante().split('?')[0].split('#')[0];
    return chemin === '/documents' || (
      /^\/documents\/[^/]+$/.test(chemin)
      && !['/documents/types', '/documents/dossiers'].includes(chemin)
    );
  });

  protected estSectionSystemeActive(
    section: 'supervision' | 'sauvegardes' | 'parametres',
  ): boolean {
    const [cheminAvecRequete, fragment] = this.urlCourante().split('#');
    return cheminAvecRequete.split('?')[0] === '/systeme' && fragment === section;
  }

  private aRole(code: string): boolean {
    const user = this.auth.user();
    return Boolean(user && (user.type_utilisateur === code || user.roles.some((r) => r.code === code)));
  }

  protected readonly peutVoirEspaceDirection = computed(() =>
    this.aRole('direction'),
  );

  protected readonly peutVoirEspaceScolarite = computed(() =>
    this.aRole('scolarite'),
  );

  protected readonly peutVoirEspaceFinancier = computed(() =>
    this.aRole('financier'),
  );

  protected readonly peutVoirEspaceRh = computed(() =>
    this.aRole('agent_rh'),
  );

  protected readonly peutVoirEspaceEnseignant = computed(() =>
    this.aRole('enseignant'),
  );

  protected readonly peutConsulterDemandes = computed(() =>
    [
      'demandes.creer',
      'demandes.suivre',
      'dossiers_etudiants.consulter',
      'duplicata.verifier',
      'demandes.valider',
      'paiements.verifier',
      'documents.generer',
    ].some((permission) => this.auth.hasPermission(permission)),
  );
  protected readonly peutConsulterConservation = computed(() =>
    [
      'conservation.gerer',
      'emplacements.gerer',
      'eliminations.etablir',
      'eliminations.valider',
      'eliminations.executer',
    ].some((permission) => this.auth.hasPermission(permission)),
  );
  private readonly peutAfficherLiensDocumentaires = computed(() => {
    const user = this.auth.user();
    if (!user) return false;
    if (user.is_staff && user.roles.length === 0) return true;
    const codes = user.roles.map((r) => r.code);
    const rolesAutorises = [
      'administrateur',
      'agent_rh',
      'financier',
      'operateur',
      'controleur',
      'archiviste',
    ];
    return codes.some((code) => rolesAutorises.includes(code));
  });

  protected readonly peutConsulterDocuments = computed(
    () =>
      this.auth.hasPermission('document.creer') ||
      (this.peutAfficherLiensDocumentaires() && this.auth.hasPermission('document.consulter')),
  );
  protected readonly peutConsulterTypes = computed(
    () => this.peutAfficherLiensDocumentaires() && this.auth.hasPermission('type_document.consulter'),
  );
  protected readonly peutConsulterDossiers = computed(
    () => this.peutAfficherLiensDocumentaires() && this.auth.hasPermission('dossier.consulter'),
  );
  protected readonly peutConsulterNumerisation = computed(
    () =>
      this.auth.hasPermission('lots.consulter') ||
      this.auth.hasPermission('lots.creer'),
  );

  protected readonly nomAffiche = computed(() => {
    const u = this.auth.user();
    return (u && `${u.first_name} ${u.last_name}`.trim()) || u?.username || '';
  });

  protected readonly peutGererComptes = computed(() => {
    const user = this.auth.user();
    return this.auth.hasPermission('utilisateurs.gerer')
      || Boolean(user?.is_staff && user.roles.length === 0);
  });

  protected readonly peutConsulterAudit = computed(() => {
    const user = this.auth.user();
    return this.auth.hasPermission('audit.consulter')
      || Boolean(user?.is_staff && user.roles.length === 0);
  });

  protected readonly initiales = computed(() =>
    this.nomAffiche()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((m) => m[0].toUpperCase())
      .join(''),
  );

  protected readonly typeLibelle = computed(() => {
    const t = this.auth.user()?.type_utilisateur ?? '';
    return LIBELLES_TYPE[t] ?? t;
  });

  constructor() {
    this.notifs.chargerPreferences();
    this.notifs.chargerServeur();
    this.notifs.chargerEnvoyees();
    this.notifs.demarrerSynchronisation();
    this.router.events
      .pipe(
        filter((evt): evt is NavigationEnd => evt instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((evt) => this.urlCourante.set(evt.urlAfterRedirects));
  }

  ngOnDestroy(): void {
    this.notifs.arreterSynchronisation();
  }

  @HostListener('document:click')
  @HostListener('document:keydown.escape')
  protected fermerMenus(): void {
    this.menu.set(null);
  }

  protected basculerMenu(nom: 'notif' | 'user', evt: Event): void {
    evt.stopPropagation();
    const suivant = this.menu() === nom ? null : nom;
    this.menu.set(suivant);
    if (suivant === 'notif') {
      this.notifs.chargerServeur();
      this.notifs.chargerEnvoyees();
    }
  }

  protected basculerReduit(): void {
    const valeur = !this.reduit();
    this.reduit.set(valeur);
    try {
      localStorage.setItem(CLE_SIDEBAR, valeur ? '1' : '0');
    } catch {
      /* ignoré */
    }
  }

  protected changerLangue(langue: Langue): void {
    if (this.auth.user()?.langue === langue) return;
    this.auth.changerLangue(langue).subscribe({
      error: (err) =>
        this.notifs.erreur(
          this.traductions.traduireTexte(messageApi(err, 'Impossible de changer la langue.')),
        ),
    });
  }

  protected demanderDeconnexion(): void {
    this.menu.set(null);
    this.deconnexionModaleOuverte.set(true);
  }

  protected confirmerDeconnexion(): void {
    this.deconnexionModaleOuverte.set(false);
    this.auth.logout();
  }

  protected allerAuProfil(edition = false): void {
    this.menu.set(null);
    this.router.navigate(['/profil'], edition ? { queryParams: { edition: 'profil' } } : undefined);
  }

  private lireReduit(): boolean {
    try {
      return localStorage.getItem(CLE_SIDEBAR) === '1';
    } catch {
      return false;
    }
  }
}
