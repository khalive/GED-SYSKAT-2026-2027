import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';

import {
  PermissionMetier,
  RoleGestion,
  RoleWrite,
} from '../../core/models/accounts-admin.models';
import { NotificationService } from '../../core/services/notification.service';
import { RolesService } from '../../core/services/roles.service';
import { appliquerErreursChamps, messageApi } from '../../core/utils/http-erreur';
import { FieldErrorComponent } from '../../shared/field-error/field-error.component';
import { IconComponent } from '../../shared/icon/icon.component';
import { ConfirmModalComponent } from '../../shared/modal/confirm-modal.component';
import { ModalComponent } from '../../shared/modal/modal.component';
import { TraductionPipe } from '../../shared/traduction.pipe';
import { TraductionService } from '../../core/services/traduction.service';

@Component({
  selector: 'app-roles',
  imports: [ReactiveFormsModule, IconComponent, ModalComponent, ConfirmModalComponent, FieldErrorComponent, TraductionPipe],
  templateUrl: './roles.component.html',
  styleUrl: './roles.component.scss',
})
export class RolesComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly service = inject(RolesService);
  private readonly notifications = inject(NotificationService);
  private readonly traductions = inject(TraductionService);

  protected readonly roles = signal<RoleGestion[]>([]);
  protected readonly permissions = signal<PermissionMetier[]>([]);
  protected readonly roleEnCours = signal<number | null>(null);
  protected readonly permissionEnCours = signal<number | null>(null);
  protected readonly roleModalOuvert = signal(false);
  protected readonly permissionModalOuvert = signal(false);
  protected readonly suppressionCible = signal<
    { kind: 'role'; role: RoleGestion } | { kind: 'perm'; permission: PermissionMetier } | null
  >(null);
  protected readonly permissionsSelectionnees = signal<number[]>([]);
  protected readonly sauvegarde = signal(false);
  private permissionInitiale: { code: string; ressource: string; action: string } | null = null;

  protected readonly roleForm = this.fb.group({
    code: ['', [Validators.required, Validators.maxLength(50)]],
    libelle: ['', [Validators.required, Validators.maxLength(100)]],
  });
  protected readonly permissionForm = this.fb.group({
    code: ['', [Validators.required, Validators.maxLength(100)]],
    ressource: ['', [Validators.required, Validators.maxLength(100)]],
    action: ['', [Validators.required, Validators.maxLength(50)]],
  });

  constructor() {
    this.charger();
  }

  protected charger(): void {
    this.service.roles().subscribe({
      next: (page) => this.roles.set(page.results),
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de charger les rôles.')),
    });
    this.service.permissions().subscribe({
      next: (page) => this.permissions.set(page.results),
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de charger les permissions.')),
    });
  }

  protected choisirRole(role: RoleGestion): void {
    this.roleEnCours.set(role.id);
    this.roleForm.setValue({ code: role.code, libelle: role.libelle });
    this.permissionsSelectionnees.set(role.permissions.map((permission) => permission.id));
    this.roleModalOuvert.set(true);
  }

  protected rolePermissionsVerrouillees(): boolean {
    return this.roles().some(
      (role) => role.id === this.roleEnCours() && role.code === 'administrateur',
    );
  }

  protected ouvrirNouveauRole(): void {
    this.nouveauRole();
    this.roleModalOuvert.set(true);
  }

  protected ouvrirNouvellePermission(): void {
    this.annulerEditionPermission();
    this.permissionModalOuvert.set(true);
  }

  protected fermerRoleModal(): void {
    this.roleModalOuvert.set(false);
    this.nouveauRole();
  }

  protected nouveauRole(): void {
    this.roleEnCours.set(null);
    this.roleForm.reset({ code: '', libelle: '' });
    this.permissionsSelectionnees.set([]);
  }

  protected basculerPermission(id: number, event: Event): void {
    if (!(event.target instanceof HTMLInputElement)) return;
    const checked = event.target.checked;
    this.permissionsSelectionnees.update((ids) =>
      checked ? [...new Set([...ids, id])] : ids.filter((permissionId) => permissionId !== id),
    );
  }

  protected enregistrerRole(): void {
    if (this.roleForm.invalid || this.sauvegarde()) {
      this.roleForm.markAllAsTouched();
      return;
    }
    const data: RoleWrite = {
      ...this.roleForm.getRawValue(),
      permission_ids: this.permissionsSelectionnees(),
    };
    const id = this.roleEnCours();
    this.sauvegarde.set(true);
    const requete = id === null ? this.service.creerRole(data) : this.service.modifierRole(id, data);
    requete.subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.notifications.succes(id === null ? 'Rôle créé.' : 'Rôle mis à jour.');
        this.fermerRoleModal();
        this.charger();
      },
      error: (err: HttpErrorResponse) => {
        this.sauvegarde.set(false);
        appliquerErreursChamps(err, this.roleForm.controls);
        this.notifications.erreur(messageApi(err, 'Impossible d’enregistrer le rôle.'));
      },
    });
  }

  protected supprimerRole(role: RoleGestion): void {
    this.suppressionCible.set({ kind: 'role', role });
  }

  protected messageSuppression(): string {
    const cible = this.suppressionCible();
    if (!cible) return '';
    return cible.kind === 'role'
      ? this.traductions.traduire('roles.confirm.delete-role', { role: cible.role.libelle })
      : this.traductions.traduire('roles.confirm.delete-permission', {
          permission: cible.permission.code,
        });
  }

  protected confirmerSuppression(): void {
    const cible = this.suppressionCible();
    if (!cible || this.sauvegarde()) return;
    this.sauvegarde.set(true);
    const requete = cible.kind === 'role'
      ? this.service.supprimerRole(cible.role.id)
      : this.service.supprimerPermission(cible.permission.id);
    requete.subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.suppressionCible.set(null);
        if (cible.kind === 'role') {
          this.notifications.succes('Rôle supprimé.');
          if (this.roleEnCours() === cible.role.id) this.fermerRoleModal();
        } else {
          this.notifications.succes('Permission supprimée.');
          if (this.permissionEnCours() === cible.permission.id) this.annulerEditionPermission();
          this.permissionsSelectionnees.update((ids) =>
            ids.filter((id) => id !== cible.permission.id),
          );
        }
        this.charger();
      },
      error: (err: HttpErrorResponse) => {
        this.sauvegarde.set(false);
        this.notifications.erreur(
          messageApi(err, cible.kind === 'role'
            ? 'Impossible de supprimer ce rôle.'
            : 'Impossible de supprimer cette permission.'),
        );
      },
    });
  }

  protected creerPermission(): void {
    if (this.permissionForm.invalid || this.sauvegarde()) {
      this.permissionForm.markAllAsTouched();
      return;
    }
    const id = this.permissionEnCours();
    const valeur = this.permissionForm.getRawValue();
    if (
      id !== null &&
      this.permissionInitiale !== null &&
      valeur.code === this.permissionInitiale.code &&
      valeur.ressource === this.permissionInitiale.ressource &&
      valeur.action === this.permissionInitiale.action
    ) {
      this.annulerEditionPermission();
      return;
    }
    const requete = id === null
      ? this.service.creerPermission(valeur)
      : this.service.modifierPermission(id, valeur);
    this.sauvegarde.set(true);
    requete.subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.permissionEnCours.set(null);
        this.permissionInitiale = null;
        this.permissionForm.reset({ code: '', ressource: '', action: '' });
        this.permissionModalOuvert.set(false);
        this.notifications.succes(id === null ? 'Permission ajoutée au catalogue.' : 'Permission mise à jour.');
        this.charger();
      },
      error: (err: HttpErrorResponse) => {
        this.sauvegarde.set(false);
        appliquerErreursChamps(err, this.permissionForm.controls);
        this.notifications.erreur(messageApi(err, 'Impossible d’enregistrer cette permission.'));
      },
    });
  }

  protected choisirPermission(permission: PermissionMetier): void {
    this.permissionEnCours.set(permission.id);
    this.permissionInitiale = {
      code: permission.code,
      ressource: permission.ressource,
      action: permission.action,
    };
    this.permissionForm.setValue(this.permissionInitiale);
    this.permissionModalOuvert.set(true);
  }

  protected annulerEditionPermission(): void {
    this.permissionEnCours.set(null);
    this.permissionInitiale = null;
    this.permissionForm.reset({ code: '', ressource: '', action: '' });
    this.permissionModalOuvert.set(false);
  }

  protected supprimerPermission(permission: PermissionMetier): void {
    this.suppressionCible.set({ kind: 'perm', permission });
  }
}
