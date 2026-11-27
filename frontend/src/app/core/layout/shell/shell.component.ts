import { Component, HostListener, computed, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { LIBELLES_TYPE, Langue } from '../../models/auth.models';
import { AuthService } from '../../services/auth.service';
import { NotificationService } from '../../services/notification.service';
import { TraductionService } from '../../services/traduction.service';
import { ThemeService } from '../../services/theme.service';
import { messageApi } from '../../utils/http-erreur';
import { IconComponent } from '../../../shared/icon/icon.component';
import { TraductionPipe } from '../../../shared/traduction.pipe';

const CLE_SIDEBAR = 'ged.sidebar';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent, TraductionPipe],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.scss',
})
export class ShellComponent {
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  protected readonly notifs = inject(NotificationService);
  private readonly traductions = inject(TraductionService);
  private readonly router = inject(Router);

  protected readonly reduit = signal(this.lireReduit());
  protected readonly mobileOuvert = signal(false);
  protected readonly menu = signal<'notif' | 'user' | null>(null);
  protected readonly annee = new Date().getFullYear();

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
  protected readonly peutGererSauvegardes = computed(() =>
    [
      'sauvegardes.gerer',
      'supervision.consulter',
      'systeme.parametres.gerer',
    ].some((permission) => this.auth.hasPermission(permission)),
  );

  private readonly peutAfficherLiensDocumentaires = computed(() => {
    const user = this.auth.user();
    if (!user) return false;
    if (user.is_staff && user.roles.length === 0) return true;
    const codes = user.roles.map((r) => r.code);
    const rolesAutorises = [
      'administrateur',
      'super_administrateur',
      'direction',
      'scolarite',
      'agent_rh',
      'financier',
    ];
    return codes.some((code) => rolesAutorises.includes(code));
  });

  protected readonly peutConsulterDocuments = computed(
    () => this.peutAfficherLiensDocumentaires() && this.auth.hasPermission('document.consulter'),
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
    this.notifs.chargerServeur();
  }

  @HostListener('document:click')
  @HostListener('document:keydown.escape')
  protected fermerMenus(): void {
    this.menu.set(null);
  }

  protected basculerMenu(nom: 'notif' | 'user', evt: Event): void {
    evt.stopPropagation();
    this.menu.update((m) => (m === nom ? null : nom));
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

  protected allerAuProfil(): void {
    this.router.navigate(['/profil']);
  }

  private lireReduit(): boolean {
    try {
      return localStorage.getItem(CLE_SIDEBAR) === '1';
    } catch {
      return false;
    }
  }
}
