import { Component, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';

import { LIBELLES_TYPE } from '../../core/models/auth.models';
import { AuthService } from '../../core/services/auth.service';
import { LangueService } from '../../core/services/langue.service';
import { IconComponent } from '../../shared/icon/icon.component';
import { StatutDocumentPipe } from '../../shared/statut-document.pipe';
import { TraductionPipe } from '../../shared/traduction.pipe';
import { environment } from '../../../environments/environment';
import { finalize } from 'rxjs';

interface TableauBordAction {
  code: string;
  libelle: string;
  route: string;
}

interface TableauBord {
  periode: string;
  indicateurs: {
    documents?: { total: number; par_statut: Array<{ statut: string; nombre: number }> };
    lots?: { total: number; a_traiter: number };
    demandes?: { total: number; en_attente: number };
    bordereaux?: { total: number; a_valider: number };
    taches_ocr?: { total: number; en_echec: number };
  };
  actions: TableauBordAction[];
}

@Component({
  selector: 'app-accueil',
  imports: [RouterLink, IconComponent, StatutDocumentPipe, TraductionPipe],
  templateUrl: './accueil.component.html',
  styleUrl: './accueil.component.scss',
})
export class AccueilComponent {
  protected readonly auth = inject(AuthService);
  private readonly langue = inject(LangueService);
  private readonly http = inject(HttpClient);

  protected readonly periode = signal('30');
  protected readonly tableauBord = signal<TableauBord | null>(null);
  protected readonly chargement = signal(false);
  protected readonly erreurTableau = signal('');
  protected readonly aDesIndicateurs = computed(() =>
    Object.keys(this.tableauBord()?.indicateurs ?? {}).length > 0,
  );

  constructor() {
    this.chargerTableau();
  }

  protected chargerTableau(): void {
    if (!this.auth.hasPermission('tableau_bord.consulter')) {
      this.tableauBord.set(null);
      return;
    }
    this.chargement.set(true);
    this.erreurTableau.set('');
    this.http
      .get<TableauBord>(`${environment.apiUrl}/tableau-bord/`, {
        params: { periode: this.periode() },
      })
      .pipe(finalize(() => this.chargement.set(false)))
      .subscribe({
        next: (data) => this.tableauBord.set(data),
        error: (err: HttpErrorResponse) =>
          this.erreurTableau.set(err.status === 403
            ? 'Vous n’avez pas accès au tableau de bord.'
            : 'Impossible de charger les indicateurs.'),
      });
  }

  protected readonly salutation = computed(() =>
    new Date().getHours() < 18 ? 'home.good-morning' : 'home.good-evening',
  );
  protected readonly dateDuJour = computed(() =>
    new Date().toLocaleDateString(this.langue.langue() === 'ar' ? 'ar-MR' : 'fr-FR', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    }),
  );

  protected readonly prenom = computed(() => {
    const u = this.auth.user();
    return u?.first_name || u?.username || '';
  });
  protected readonly typeLibelle = computed(
    () => LIBELLES_TYPE[this.auth.user()?.type_utilisateur ?? ''] ?? '',
  );
  protected readonly permissionsVisibles = computed(() => this.auth.user()?.permissions.slice(0, 8) ?? []);
  protected readonly permissionsRestantes = computed(
    () => Math.max(0, (this.auth.user()?.permissions.length ?? 0) - 8),
  );
}
