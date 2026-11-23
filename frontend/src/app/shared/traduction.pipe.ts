import { Pipe, PipeTransform, inject } from '@angular/core';

import { TraductionService } from '../core/services/traduction.service';

@Pipe({ name: 't', standalone: true, pure: false })
export class TraductionPipe implements PipeTransform {
  private readonly traductions = inject(TraductionService);

  transform(cle: string, parametres: Record<string, string | number> = {}): string {
    return this.traductions.traduire(cle, parametres);
  }
}
