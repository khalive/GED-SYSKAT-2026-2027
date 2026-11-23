import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { AuthService } from '../../../core/services/auth.service';
import { IconComponent } from '../../../shared/icon/icon.component';
import { TraductionPipe } from '../../../shared/traduction.pipe';
import { AuthLayoutComponent } from '../auth-layout/auth-layout.component';

type EtatConfirmation = 'verification' | 'succes' | 'erreur';

@Component({
  selector: 'app-confirm-email-change',
  imports: [RouterLink, AuthLayoutComponent, IconComponent, TraductionPipe],
  templateUrl: './confirm-email-change.component.html',
})
export class ConfirmEmailChangeComponent {
  protected readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);

  protected readonly etat = signal<EtatConfirmation>('verification');

  constructor() {
    const token = this.route.snapshot.queryParamMap.get('token');
    if (!token) {
      this.etat.set('erreur');
      return;
    }

    this.auth.confirmerChangementEmail(token).subscribe({
      next: () => {
        this.etat.set('succes');
        if (this.auth.isAuthenticated()) {
          this.auth.restoreSession().subscribe();
        }
      },
      error: () => this.etat.set('erreur'),
    });
  }
}
