import { Component, inject } from '@angular/core';

import { ThemeService } from '../../../core/services/theme.service';
import { Langue } from '../../../core/models/auth.models';
import { LangueService } from '../../../core/services/langue.service';
import { IconComponent } from '../../../shared/icon/icon.component';
import { TraductionPipe } from '../../../shared/traduction.pipe';

@Component({
  selector: 'app-auth-layout',
  imports: [IconComponent, TraductionPipe],
  templateUrl: './auth-layout.component.html',
  styleUrl: './auth-layout.component.scss',
})
export class AuthLayoutComponent {
  protected readonly theme = inject(ThemeService);
  protected readonly langue = inject(LangueService);

  protected changerLangue(langue: Langue): void {
    this.langue.appliquer(langue);
  }
}
