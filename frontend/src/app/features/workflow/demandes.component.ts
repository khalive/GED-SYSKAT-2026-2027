import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';

import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { TraductionService } from '../../core/services/traduction.service';
import { messageApi } from '../../core/utils/http-erreur';
import { TraductionPipe } from '../../shared/traduction.pipe';
import { DemandeDuplicata } from './workflow.models';
import { WorkflowService } from './workflow.service';

@Component({
  selector: 'app-demandes',
  imports: [DatePipe, ReactiveFormsModule, TraductionPipe],
  template: `
    <main class="page">
      <header class="heading">
        <div><span class="kicker">{{ 'requests.kicker' | t }}</span>
          <h1 class="titre">{{ 'requests.title' | t }}</h1>
          <p class="sous-titre">{{ 'requests.description' | t }}</p></div>
        <button type="button" class="btn btn-secondary" (click)="charger()">{{ 'requests.refresh' | t }}</button>
      </header>

      @if (peutCreerDemande()) {
        <section class="card">
          <h2 class="card-titre">{{ 'requests.new' | t }}</h2>
          <form class="new-request" [formGroup]="demandeForm" (ngSubmit)="creerDemande()">
            <label class="field"><span>{{ 'requests.type' | t }}</span>
              <select formControlName="type_demande">
                <option value="duplicata_diplome">{{ 'requests.type.diploma' | t }}</option>
                <option value="releve_notes">{{ 'requests.type.transcript' | t }}</option>
                <option value="attestation_scolarite">{{ 'requests.type.enrollment' | t }}</option>
                <option value="attestation_reussite">{{ 'requests.type.completion' | t }}</option>
                <option value="copie_certifiee">{{ 'requests.type.certified-copy' | t }}</option>
              </select>
            </label>
            <label class="field"><span>{{ 'requests.reason' | t }}</span>
              <textarea rows="2" formControlName="motif"></textarea></label>
            <button type="submit" class="btn btn-primary"
                    [disabled]="demandeForm.invalid || sauvegarde()">{{ 'requests.create' | t }}</button>
          </form>
        </section>
      }

      @if (chargement()) { <p class="muted" aria-live="polite">{{ 'documents.loading' | t }}</p> }
      @else if (demandes().length === 0) { <section class="card"><p class="muted">{{ 'requests.empty' | t }}</p></section> }
      <section class="cards">
        @for (demande of demandes(); track demande.id) {
          <article class="card request">
            <header class="request-head">
              <div><span class="kicker">{{ demande.numero_demande }}</span>
                <h2 class="card-titre">{{ libelleType(demande.type_demande) | t }}</h2>
                <small class="muted">{{ demande.demandeur_username }} · {{ demande.demandeur_matricule }}
                  @if (demande.date_depot) { · {{ demande.date_depot | date:'dd/MM/yyyy HH:mm' }} }
                </small></div>
              <span class="chip">{{ libelleStatut(demande.statut) | t }}</span>
            </header>
            @if (demande.motif) { <p class="reason">{{ demande.motif }}</p> }
            <section class="subsection">
              <h3>{{ 'requests.attachments' | t }}</h3>
              @if (demande.pieces.length > 0) {
                @for (piece of demande.pieces; track piece.id) {
                  <div class="sub-row">
                    <span>{{ ('requests.piece.' + piece.type_piece) | t }}</span>
                    <span class="chip">{{ (piece.verifiee ? 'requests.verified' : 'requests.to-verify') | t }}</span>
                    @if (!piece.verifiee && peutVerifierDuplicata()) {
                      <button class="btn btn-secondary" type="button" [disabled]="sauvegarde()"
                              (click)="verifierPiece(piece.id)">{{ 'requests.verify-piece' | t }}</button>
                    }
                  </div>
                }
              } @else {
                <p class="muted">{{ 'requests.no-attachments' | t }}</p>
              }
              @if (demandeur(demande) && (demande.statut === 'brouillon' || demande.statut === 'soumise')) {
                <form class="attachment-form" (ngSubmit)="deposerPiece(demande)">
                  <label class="field"><span>{{ 'requests.piece-type' | t }}</span>
                    <select [value]="typePiece()" (change)="typePiece.set($any($event.target).value)">
                      <option value="cni">{{ 'requests.piece.cni' | t }}</option>
                      <option value="recu_paiement">{{ 'requests.piece.recu_paiement' | t }}</option>
                      <option value="declaration_perte">{{ 'requests.piece.declaration_perte' | t }}</option>
                      <option value="autre">{{ 'requests.piece.autre' | t }}</option>
                    </select>
                  </label>
                  <label class="field"><span>{{ 'requests.piece-file' | t }}</span>
                    <input class="sans-icone" type="file" (change)="selectionnerPiece($event)" /></label>
                  <button class="btn btn-secondary" type="submit"
                          [disabled]="!fichierPiece() || sauvegarde()">{{ 'requests.upload-piece' | t }}</button>
                </form>
              }
            </section>

            @if (demande.etapes.length > 0 || (peutValiderDemande() &&
                (demande.statut === 'soumise' || demande.statut === 'en_verification'))) {
              <section class="subsection">
                <h3>{{ 'requests.workflow' | t }}</h3>
                @for (etape of demande.etapes; track etape.id) {
                  <div class="sub-row">
                    <span>{{ etape.ordre }} · {{ ('requests.role.' + etape.role_requis) | t }}</span>
                    <span class="chip">{{ ('requests.step.' + etape.statut) | t }}</span>
                    @if (etape.assignee_username) { <small>{{ etape.assignee_username }}</small> }
                    @if (etape.commentaire) { <small>{{ etape.commentaire }}</small> }
                    @if (peutTraiterEtape(etape)) {
                      <button class="btn btn-secondary" type="button" [disabled]="sauvegarde()"
                              (click)="traiterEtape(etape.id, 'approuver')">{{ 'requests.approve-step' | t }}</button>
                      <button class="btn btn-ghost danger" type="button" [disabled]="sauvegarde()"
                              (click)="traiterEtape(etape.id, 'rejeter')">{{ 'requests.reject-step' | t }}</button>
                    }
                  </div>
                }
                @if (peutValiderDemande() &&
                    (demande.statut === 'soumise' || demande.statut === 'en_verification')) {
                  <form class="step-form" (ngSubmit)="ajouterEtape(demande)">
                    <label class="field"><span>{{ 'requests.step-order' | t }}</span>
                      <input class="sans-icone" type="number" min="1" [value]="ordreEtape()"
                             (input)="ordreEtape.set(+$any($event.target).value)" /></label>
                    <label class="field"><span>{{ 'requests.step-role' | t }}</span>
                      <select [value]="roleEtape()" (change)="roleEtape.set($any($event.target).value)">
                        @for (role of rolesWorkflow; track role) {
                          <option [value]="role">{{ ('requests.role.' + role) | t }}</option>
                        }
                      </select>
                    </label>
                    <button class="btn btn-secondary" type="submit" [disabled]="sauvegarde()">
                      {{ 'requests.add-step' | t }}
                    </button>
                  </form>
                }
              </section>
            }
            @if (demande.paiement; as paiement) {
              <p class="payment">{{ 'requests.payment' | t }}: {{ paiement.montant }} ·
                {{ paiement.numero_recu }} · {{ ('requests.payment.' + paiement.statut) | t }}</p>
              @if (demande.statut === 'paiement_en_attente' && peutVerifierPaiement() && paiement.statut === 'en_attente') {
                <button class="btn btn-secondary" type="button" [disabled]="sauvegarde()"
                        (click)="confirmerPaiement(paiement.id)">{{ 'requests.confirm-payment' | t }}</button>
              }
            }

            <div class="actions">
              @if (demande.statut === 'brouillon' && demandeur(demande)) {
                <button class="btn btn-primary" type="button" [disabled]="sauvegarde()"
                        (click)="agir(demande, 'soumettre')">{{ 'requests.submit' | t }}</button>
                <button class="btn btn-ghost" type="button" [disabled]="sauvegarde()"
                        (click)="agir(demande, 'annuler')">{{ 'requests.cancel' | t }}</button>
              }
              @if (demande.statut === 'soumise' && peutVerifierDuplicata()) {
                <button class="btn btn-secondary" type="button" [disabled]="sauvegarde()"
                        (click)="agir(demande, 'verifier')">{{ 'requests.verify' | t }}</button>
              }
              @if (demande.statut === 'en_verification' && peutVerifierDuplicata()) {
                <button class="btn btn-secondary" type="button" [disabled]="sauvegarde()"
                        (click)="agir(demande, 'demander-paiement')">{{ 'requests.request-payment' | t }}</button>
              }
              @if (demande.statut === 'paiement_en_attente' && peutCreerDemande() && demandeur(demande) && !demande.paiement) {
                <form class="payment-form" [formGroup]="paiementForm" (ngSubmit)="soumettrePaiement(demande)">
                  <label class="field"><span>{{ 'requests.amount' | t }}</span>
                    <input class="sans-icone" type="number" min="0.01" step="0.01" formControlName="montant" /></label>
                  <label class="field"><span>{{ 'requests.payment-mode' | t }}</span>
                    <select formControlName="mode">
                      <option value="especes">{{ 'requests.cash' | t }}</option>
                      <option value="virement">{{ 'requests.transfer' | t }}</option>
                      <option value="mobile_money">{{ 'requests.mobile-money' | t }}</option>
                    </select></label>
                  <label class="field"><span>{{ 'requests.receipt' | t }}</span>
                    <input class="sans-icone" formControlName="numero_recu" maxlength="50" /></label>
                  <button class="btn btn-primary" type="submit"
                          [disabled]="paiementForm.invalid || sauvegarde()">{{ 'requests.submit-payment' | t }}</button>
                  <small class="muted">{{ 'requests.manual-payment-note' | t }}</small>
                </form>
              }
              @if (demande.statut === 'paiement_en_attente' && peutVerifierPaiement() && demande.paiement?.statut === 'valide') {
                <button class="btn btn-secondary" type="button" [disabled]="sauvegarde()"
                        (click)="agir(demande, 'demarrer-validation')">{{ 'requests.start-validation' | t }}</button>
              }
              @if (demande.statut === 'en_validation' && peutValiderDemande()) {
                <button class="btn btn-primary" type="button" [disabled]="sauvegarde()"
                        (click)="agir(demande, 'accepter')">{{ 'requests.accept' | t }}</button>
                <button class="btn btn-ghost danger" type="button" [disabled]="sauvegarde()"
                        (click)="rejeter(demande)">{{ 'requests.reject' | t }}</button>
              }
              @if (demande.statut === 'acceptee' && peutGenererDocument() && !demande.document_genere) {
                <button class="btn btn-secondary" type="button"
                        (click)="preparerDocument(demande)">{{ 'requests.prepare-document' | t }}</button>
              }
            </div>

            @if (documentSelectionne() === demande.id) {
              <form class="document-form" (ngSubmit)="genererDocument(demande)">
                <label class="field"><span>{{ 'requests.official-number' | t }}</span>
                  <input class="sans-icone" [value]="numeroOfficiel()"
                         (input)="numeroOfficiel.set($any($event.target).value)" maxlength="40" /></label>
                <label class="field"><span>{{ 'requests.official-file' | t }}</span>
                  <input class="sans-icone" type="file" accept=".pdf,.doc,.docx"
                         (change)="selectionnerFichier($event)" /></label>
                <button class="btn btn-primary" type="submit"
                        [disabled]="!numeroOfficiel().trim() || !fichierDocument() || sauvegarde()">
                  {{ 'requests.generate' | t }}
                </button>
              </form>
            }
            @if (demande.document_genere; as document) {
              <p class="muted">{{ 'requests.document' | t }} {{ document.numero_officiel }} ·
                {{ document.signe ? ('requests.signed' | t) : ('requests.signature-pending' | t) }}</p>
            }
          </article>
        }
      </section>
    </main>
  `,
  styles: `
    :host { display:block; }
    .page { max-width:1440px; padding:2rem clamp(1rem,3vw,2.5rem); }
    .heading,.request-head { display:flex; align-items:center; justify-content:space-between; gap:1rem; }
    .kicker { color:var(--brand); font-size:.78rem; font-weight:700; letter-spacing:.08em; text-transform:uppercase; }
    .new-request,.payment-form,.document-form,.attachment-form,.step-form { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:0 1rem; margin-top:1rem; }
    .new-request textarea { width:100%; padding:.7rem; border:1px solid var(--border); border-radius:var(--r-sm); background:var(--surface); color:var(--text); font:inherit; }
    .new-request button,.payment-form button,.document-form button { align-self:center; justify-self:start; }
    .cards { display:grid; gap:1rem; margin-top:1rem; }
    .request-head { align-items:flex-start; }
    .reason { white-space:pre-wrap; }
    .payment { color:var(--muted); }
    .actions { display:flex; flex-wrap:wrap; gap:.5rem; }
    .danger { color:var(--danger); }
    .payment-form,.document-form,.attachment-form,.step-form { padding-top:.7rem; border-top:1px solid var(--border); }
    .payment-form small { align-self:center; }
    .subsection { margin-block:1rem; padding-top:.75rem; border-top:1px solid var(--border); }
    .subsection h3 { margin:0 0 .5rem; font-size:1rem; }
    .sub-row { display:flex; flex-wrap:wrap; align-items:center; gap:.6rem; padding:.45rem 0; }
    @media(max-width:700px) { .new-request,.payment-form,.document-form,.attachment-form,.step-form { grid-template-columns:1fr; } .request-head { flex-direction:column; } }
  `,
})
export class DemandesComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly service = inject(WorkflowService);
  private readonly notifications = inject(NotificationService);
  private readonly traductions = inject(TraductionService);

  protected readonly demandes = signal<DemandeDuplicata[]>([]);
  protected readonly chargement = signal(false);
  protected readonly sauvegarde = signal(false);
  protected readonly documentSelectionne = signal<number | null>(null);
  protected readonly numeroOfficiel = signal('');
  protected readonly fichierDocument = signal<File | null>(null);
  protected readonly typePiece = signal('cni');
  protected readonly fichierPiece = signal<File | null>(null);
  protected readonly ordreEtape = signal(1);
  protected readonly roleEtape = signal('scolarite');
  protected readonly rolesWorkflow = [
    'administrateur',
    'archiviste',
    'operateur',
    'controleur',
    'auditeur',
    'scolarite',
    'financier',
    'direction',
  ];
  protected readonly peutCreerDemande = computed(() =>
    this.auth.user()?.type_utilisateur === 'ancien_etudiant' && this.auth.hasPermission('demandes.creer'),
  );
  protected readonly peutVerifierDuplicata = computed(() => this.auth.hasPermission('duplicata.verifier'));
  protected readonly peutVerifierPaiement = computed(() => this.auth.hasPermission('paiements.verifier'));
  protected readonly peutValiderDemande = computed(() => this.auth.hasPermission('demandes.valider'));
  protected readonly peutGenererDocument = computed(() => this.auth.hasPermission('documents.generer'));

  protected readonly demandeForm = this.fb.group({
    type_demande: 'duplicata_diplome',
    motif: ['', [Validators.required, Validators.maxLength(1000)]],
  });
  protected readonly paiementForm = this.fb.group({
    montant: ['', [Validators.required, Validators.pattern(/^\d+(\.\d{1,2})?$/)]],
    mode: 'virement' as NonNullable<DemandeDuplicata['paiement']>['mode'],
    numero_recu: ['', [Validators.required, Validators.maxLength(50)]],
  });

  constructor() {
    this.charger();
  }

  protected demandeur(demande: DemandeDuplicata): boolean {
    return demande.demandeur_username === this.auth.user()?.username;
  }

  protected selectionnerPiece(event: Event): void {
    this.fichierPiece.set((event.target as HTMLInputElement).files?.[0] ?? null);
  }

  protected deposerPiece(demande: DemandeDuplicata): void {
    const fichier = this.fichierPiece();
    if (!fichier) return;
    this.sauvegarde.set(true);
    this.service.deposerPiece(demande.id, this.typePiece(), fichier).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.fichierPiece.set(null);
        this.notifications.succes(this.traductions.traduire('requests.piece-uploaded'));
        this.charger();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'requests.error.upload-piece'),
    });
  }

  protected verifierPiece(id: number): void {
    this.sauvegarde.set(true);
    this.service.verifierPiece(id).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.charger();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'requests.error.verify-piece'),
    });
  }

  protected ajouterEtape(demande: DemandeDuplicata): void {
    const ordre = this.ordreEtape();
    if (!Number.isInteger(ordre) || ordre < 1) return;
    this.sauvegarde.set(true);
    this.service.creerEtape(demande.id, ordre, this.roleEtape()).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.notifications.succes(this.traductions.traduire('requests.step-created'));
        this.charger();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'requests.error.step'),
    });
  }

  protected peutTraiterEtape(etape: DemandeDuplicata['etapes'][number]): boolean {
    const user = this.auth.user();
    return etape.statut === 'en_attente'
      && this.auth.hasPermission('demandes.valider')
      && Boolean(
        user && (
          user.type_utilisateur === etape.role_requis
          || user.roles.some((role) => role.code === etape.role_requis)
        ),
      );
  }

  protected traiterEtape(id: number, action: 'approuver' | 'rejeter'): void {
    const commentaire = action === 'rejeter'
      ? window.prompt(this.traductions.traduire('requests.reject-reason'))
      : '';
    if (action === 'rejeter' && !commentaire?.trim()) return;
    this.sauvegarde.set(true);
    this.service.traiterEtape(id, action, {
      [action === 'rejeter' ? 'motif' : 'commentaire']: commentaire?.trim() ?? '',
    }).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.charger();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'requests.error.step'),
    });
  }

  protected libelleType(type: string): string {
    const libelles: Record<string, string> = {
      duplicata_diplome: 'requests.type.diploma',
      releve_notes: 'requests.type.transcript',
      attestation_scolarite: 'requests.type.enrollment',
      attestation_reussite: 'requests.type.completion',
      copie_certifiee: 'requests.type.certified-copy',
    };
    return libelles[type] ?? type;
  }

  protected libelleStatut(statut: string): string {
    return `requests.status.${statut}`;
  }

  protected charger(): void {
    this.chargement.set(true);
    this.service.demandes().subscribe({
      next: (page) => { this.demandes.set(page.results); this.chargement.set(false); },
      error: (err: HttpErrorResponse) => this.echec(err, 'requests.error.load'),
    });
  }

  protected creerDemande(): void {
    if (this.demandeForm.invalid) return;
    const data = this.demandeForm.getRawValue();
    this.sauvegarde.set(true);
    this.service.creerDemande(data.type_demande, data.motif.trim()).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.notifications.succes(this.traductions.traduire('requests.created'));
        this.demandeForm.reset({ type_demande: 'duplicata_diplome', motif: '' });
        this.charger();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'requests.error.save'),
    });
  }

  protected agir(
    demande: DemandeDuplicata,
    action: 'soumettre' | 'annuler' | 'verifier' | 'demander-paiement' | 'demarrer-validation' | 'accepter',
  ): void {
    this.sauvegarde.set(true);
    this.service.transitionDemande(demande.id, action).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.notifications.succes(this.traductions.traduire(`requests.action.${action}`));
        this.charger();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'requests.error.action'),
    });
  }

  protected rejeter(demande: DemandeDuplicata): void {
    const motif = window.prompt(this.traductions.traduire('requests.reject-reason'));
    if (!motif?.trim()) return;
    this.sauvegarde.set(true);
    this.service.transitionDemande(demande.id, 'rejeter', { motif: motif.trim() }).subscribe({
      next: () => { this.sauvegarde.set(false); this.charger(); },
      error: (err: HttpErrorResponse) => this.echec(err, 'requests.error.action'),
    });
  }

  protected soumettrePaiement(demande: DemandeDuplicata): void {
    if (this.paiementForm.invalid) return;
    const data = this.paiementForm.getRawValue();
    this.sauvegarde.set(true);
    this.service.creerPaiement({
      demande: demande.id,
      montant: data.montant,
      mode: data.mode,
      numero_recu: data.numero_recu.trim(),
    }).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.notifications.succes(this.traductions.traduire('requests.payment-submitted'));
        this.paiementForm.reset({ montant: '', mode: 'virement', numero_recu: '' });
        this.charger();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'requests.error.payment'),
    });
  }

  protected confirmerPaiement(id: number): void {
    this.sauvegarde.set(true);
    this.service.confirmerPaiement(id).subscribe({
      next: () => { this.sauvegarde.set(false); this.charger(); },
      error: (err: HttpErrorResponse) => this.echec(err, 'requests.error.payment'),
    });
  }

  protected preparerDocument(demande: DemandeDuplicata): void {
    this.documentSelectionne.set(demande.id);
    this.numeroOfficiel.set('');
    this.fichierDocument.set(null);
  }

  protected selectionnerFichier(event: Event): void {
    const fichier = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.fichierDocument.set(fichier);
  }

  protected genererDocument(demande: DemandeDuplicata): void {
    const fichier = this.fichierDocument();
    const numero = this.numeroOfficiel().trim();
    if (!fichier || !numero) return;
    this.sauvegarde.set(true);
    this.service.genererDocument(demande.id, numero, fichier).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.documentSelectionne.set(null);
        this.notifications.succes(this.traductions.traduire('requests.document-generated'));
        this.charger();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'requests.error.document'),
    });
  }

  private echec(err: HttpErrorResponse, cle: string): void {
    this.sauvegarde.set(false);
    this.chargement.set(false);
    this.notifications.erreur(messageApi(err, this.traductions.traduire(cle)));
  }
}
