import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, OnDestroy, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';

import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { TraductionService } from '../../core/services/traduction.service';
import { appliquerErreursChamps, messageApi } from '../../core/utils/http-erreur';
import { FieldErrorComponent } from '../../shared/field-error/field-error.component';
import { ModalComponent } from '../../shared/modal/modal.component';
import { TraductionPipe } from '../../shared/traduction.pipe';
import { DemandeDuplicata } from './workflow.models';
import { WorkflowService } from './workflow.service';

type FormulaireDemande = 'demande' | 'piece' | 'etape' | 'payer' | 'bankily' | 'paiement' | 'document'
  | 'complement' | 'rejet-etape' | 'rejet-demande';

type FichierDemande = 'fichier' | 'fichier_cni' | 'fichier_declaration_perte';

@Component({
  selector: 'app-demandes',
  imports: [DatePipe, ReactiveFormsModule, FieldErrorComponent, ModalComponent, TraductionPipe],
  template: `
    <main class="page">
      <header class="heading">
        <div><span class="kicker">{{ 'requests.kicker' | t }}</span>
          <h1 class="titre">{{ 'requests.title' | t }}</h1>
          <p class="sous-titre">{{ 'requests.description' | t }}</p></div>
        <div class="heading-actions">
          @if (peutCreerDemande()) {
            <button type="button" class="btn btn-primary" (click)="ouvrirFormulaire('demande')">{{ 'requests.new' | t }}</button>
          }
          <button type="button" class="btn btn-secondary" (click)="charger()">{{ 'requests.refresh' | t }}</button>
        </div>
      </header>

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
              @if (demandeur(demande) && (demande.statut === 'brouillon' || demande.statut === 'soumise' || demande.statut === 'complement_requis')) {
                <button class="btn btn-secondary" type="button" [disabled]="sauvegarde()"
                        (click)="ouvrirFormulaire('piece', demande)">{{ 'requests.upload-piece' | t }}</button>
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
                  <button class="btn btn-secondary" type="button" [disabled]="sauvegarde()"
                          (click)="ouvrirFormulaire('etape', demande)">{{ 'requests.add-step' | t }}</button>
                }
              </section>
            }
            @if (demande.paiement; as paiement) {
              <p class="payment">{{ 'requests.payment' | t }}: {{ paiement.montant }} MRU ·
                {{ paiement.numero_recu || paiement.reference_externe }} · {{ ('requests.payment.' + paiement.statut) | t }}</p>
              @if (paiement.motif_refus) {
                <p class="alert alert-error" role="status">{{ paiement.motif_refus }}</p>
              }
              @if (paiement.mode_simulation && paiement.statut === 'en_attente' && paiement.mode !== 'bankily') {
                <div class="mock-banner" role="status">
                  <span>{{ 'requests.mock-banner' | t }}</span>
                  <div class="actions">
                    <button class="btn btn-primary" type="button" [disabled]="sauvegarde()"
                            (click)="simulerPaiementMock(paiement.id, 'succes')">{{ 'requests.mock-sim-success' | t }}</button>
                    <button class="btn btn-ghost danger" type="button" [disabled]="sauvegarde()"
                            (click)="simulerPaiementMock(paiement.id, 'echec')">{{ 'requests.mock-sim-fail' | t }}</button>
                  </div>
                </div>
              }
              @if (paiement.mode === 'bankily' && paiement.statut === 'en_attente') {
                <div class="actions">
                  <button class="btn btn-primary" type="button" [disabled]="sauvegarde()"
                          (click)="simulerBankily(paiement.id, 'SUCCESS')">{{ 'requests.bankily.sim-success' | t }}</button>
                  <button class="btn btn-ghost danger" type="button" [disabled]="sauvegarde()"
                          (click)="simulerBankily(paiement.id, 'FAILED')">{{ 'requests.bankily.sim-fail' | t }}</button>
                  <button class="btn btn-secondary" type="button" [disabled]="sauvegarde()"
                          (click)="verifierStatutBankily(paiement.id)">{{ 'requests.bankily.refresh-status' | t }}</button>
                </div>
              }
              @if (demande.statut === 'paiement_en_attente' && peutVerifierPaiement() && paiement.statut === 'en_attente') {
                <button class="btn btn-secondary" type="button" [disabled]="sauvegarde()"
                        (click)="confirmerPaiement(paiement.id)">{{ 'requests.confirm-payment' | t }}</button>
              }
            }

            <div class="actions">
              @if ((demande.statut === 'brouillon' || demande.statut === 'complement_requis') && demandeur(demande)) {
                @if (peutSoumettre(demande)) {
                  <button class="btn btn-primary" type="button" [disabled]="sauvegarde()"
                          (click)="agir(demande, 'soumettre')">{{ 'requests.submit' | t }}</button>
                } @else {
                  <small class="muted">{{ 'requests.missing-required-pieces' | t }}</small>
                }
                @if (demande.statut === 'brouillon') {
                  <button class="btn btn-ghost" type="button" [disabled]="sauvegarde()"
                          (click)="agir(demande, 'annuler')">{{ 'requests.cancel' | t }}</button>
                }
              }
              @if (demande.statut === 'soumise' && peutVerifierDuplicata()) {
                <button class="btn btn-secondary" type="button" [disabled]="sauvegarde()"
                        (click)="agir(demande, 'verifier')">{{ 'requests.verify' | t }}</button>
              }
              @if (demande.statut === 'en_verification' && demande.type_demande === 'duplicata_diplome') {
                <p class="muted" role="status">
                  {{ ('requests.archive.' + (demande.verification_archive || 'introuvable')) | t }}
                </p>
              }
              @if (demande.statut === 'en_verification' && peutVerifierDuplicata()) {
                @if (demande.type_demande !== 'duplicata_diplome' || demande.verification_archive === 'trouvee') {
                <button class="btn btn-secondary" type="button" [disabled]="sauvegarde()"
                        (click)="agir(demande, 'demander-paiement')">{{ 'requests.request-payment' | t }}</button>
                }
              }
              @if ((demande.statut === 'soumise' || demande.statut === 'en_verification' || demande.statut === 'en_validation') && (peutValiderDemande() || peutVerifierDuplicata())) {
                <button class="btn btn-secondary" type="button" [disabled]="sauvegarde()"
                        (click)="demanderComplement(demande)">{{ 'requests.request-complement' | t }}</button>
              }
              @if (demande.statut === 'paiement_en_attente' && peutCreerDemande() && demandeur(demande) && (!demande.paiement || demande.paiement.statut === 'refuse' || demande.paiement.statut === 'annule' || demande.paiement.statut === 'expire')) {
                <button class="btn btn-primary" type="button" [disabled]="sauvegarde()"
                        (click)="ouvrirFormulaire('payer', demande)">{{ 'requests.pay' | t }}</button>
                <button class="btn btn-secondary" type="button" [disabled]="sauvegarde()"
                        (click)="ouvrirFormulaire('bankily', demande)">{{ 'requests.bankily.pay' | t }}</button>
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
              @if (demande.document_genere && !demande.document_genere.signe && peutSignerDocument()) {
                <button class="btn btn-primary" type="button" [disabled]="sauvegarde()"
                        (click)="signerDocument(demande.document_genere.id)">{{ 'requests.sign' | t }}</button>
              }
              @if (demande.statut === 'acceptee' && demande.document_genere?.signe && peutGenererDocument()) {
                <button class="btn btn-primary" type="button" [disabled]="sauvegarde()"
                        (click)="agir(demande, 'livrer')">{{ 'scolarite.gen.deliver' | t }}</button>
              }
            </div>

            @if (demande.document_genere; as document) {
              <div class="sub-row">
                <p class="muted">{{ 'requests.document' | t }} {{ document.numero_officiel }} ·
                  {{ document.signe ? ('requests.signed' | t) : ('requests.signature-pending' | t) }}
                  @if (document.code_qr) { · <code class="ref">{{ document.code_qr }}</code> }
                </p>
                @if ((demande.statut === 'livree' && document.signe && peutTelechargerLivre()) || peutSignerDocument() || peutGenererDocument()) {
                  @if (demande.statut === 'livree' && document.signe && peutTelechargerLivre()) {
                    <button class="btn btn-secondary" type="button" (click)="consulterDocument(document.id)">
                      {{ 'requests.pdf-preview' | t }}
                    </button>
                  }
                  <button class="btn btn-primary" type="button" (click)="telechargerDocument(document.id, document.numero_officiel)">
                    {{ 'requests.download-official' | t }}
                  </button>
                }
              </div>
            }
          </article>
        }
      </section>

      <app-modal [open]="formulaireActif() !== null" [title]="(titreFormulaire() | t)"
        (closed)="fermerFormulaire()">
        @switch (formulaireActif()) {
          @case ('demande') {
            <form [formGroup]="demandeForm" (ngSubmit)="creerDemande()" novalidate>
              <label class="field"><span>{{ 'requests.type' | t }}</span>
                <select formControlName="type_demande" (change)="changerTypeDemande($event)">
                  <option value="duplicata_diplome">{{ 'requests.type.diploma' | t }}</option>
                  <option value="releve_notes">{{ 'requests.type.transcript' | t }}</option>
                  <option value="attestation_scolarite">{{ 'requests.type.enrollment' | t }}</option>
                  <option value="attestation_reussite">{{ 'requests.type.completion' | t }}</option>
                  <option value="copie_certifiee">{{ 'requests.type.certified-copy' | t }}</option>
                </select>
                <app-field-error [control]="demandeForm.controls.type_demande" />
              </label>
              <label class="field"><span>{{ 'requests.reason' | t }}</span>
                <textarea rows="3" formControlName="motif" [placeholder]="'placeholder.reason' | t"></textarea>
                <app-field-error [control]="demandeForm.controls.motif" />
              </label>
              @if (demandeForm.controls.type_demande.value === 'duplicata_diplome') {
                <label class="field"><span>{{ 'requests.piece.cni' | t }}</span>
                  <input class="sans-icone" type="file" accept=".pdf,.tif,.tiff,.jpg,.jpeg,.png"
                         (change)="selectionnerFichierDemande($event, 'fichier_cni')" />
                  <app-field-error [control]="demandeForm.controls.fichier_cni" />
                </label>
                <label class="field"><span>{{ 'requests.piece.declaration_perte' | t }}</span>
                  <input class="sans-icone" type="file" accept=".pdf,.tif,.tiff,.jpg,.jpeg,.png"
                         (change)="selectionnerFichierDemande($event, 'fichier_declaration_perte')" />
                  <app-field-error [control]="demandeForm.controls.fichier_declaration_perte" />
                </label>
              } @else {
                <label class="field"><span>{{ 'requests.piece-type' | t }}</span>
                  <select formControlName="type_piece">
                    <option value="cni">{{ 'requests.piece.cni' | t }}</option>
                    <option value="recu_paiement">{{ 'requests.piece.recu_paiement' | t }}</option>
                    <option value="declaration_perte">{{ 'requests.piece.declaration_perte' | t }}</option>
                    <option value="autre">{{ 'requests.piece.autre' | t }}</option>
                  </select>
                  <app-field-error [control]="demandeForm.controls.type_piece" />
                </label>
                <label class="field"><span>{{ 'requests.piece-file' | t }}</span>
                  <input class="sans-icone" type="file" accept=".pdf,.tif,.tiff,.jpg,.jpeg,.png"
                         (change)="selectionnerFichierDemande($event, 'fichier')" />
                  <app-field-error [control]="demandeForm.controls.fichier" />
                </label>
              }
              <div class="form-actions">
                <button type="button" class="btn btn-secondary" [disabled]="sauvegarde()" (click)="fermerFormulaire()">{{ 'modal.cancel' | t }}</button>
                <button type="submit" class="btn btn-primary" [disabled]="demandeForm.invalid || sauvegarde()">{{ 'requests.submit' | t }}</button>
              </div>
            </form>
          }
          @case ('piece') {
            <form [formGroup]="pieceForm" (ngSubmit)="deposerPiece()" novalidate>
              <label class="field"><span>{{ 'requests.piece-type' | t }}</span>
                <select [value]="typePiece()" (change)="typePiece.set($any($event.target).value)">
                  <option value="cni">{{ 'requests.piece.cni' | t }}</option>
                  <option value="recu_paiement">{{ 'requests.piece.recu_paiement' | t }}</option>
                  <option value="declaration_perte">{{ 'requests.piece.declaration_perte' | t }}</option>
                  <option value="autre">{{ 'requests.piece.autre' | t }}</option>
                </select>
              </label>
              <label class="field"><span>{{ 'requests.piece-file' | t }}</span>
                <input class="sans-icone" type="file" (change)="selectionnerPiece($event)" />
                <app-field-error [control]="pieceForm.controls.fichier" />
              </label>
              <div class="form-actions">
                <button type="button" class="btn btn-secondary" [disabled]="sauvegarde()" (click)="fermerFormulaire()">{{ 'modal.cancel' | t }}</button>
                <button class="btn btn-primary" type="submit" [disabled]="pieceForm.invalid || sauvegarde()">{{ 'requests.upload-piece' | t }}</button>
              </div>
            </form>
          }
          @case ('etape') {
            <form [formGroup]="etapeForm" (ngSubmit)="ajouterEtape()" novalidate>
              <label class="field"><span>{{ 'requests.step-order' | t }}</span>
                <input class="sans-icone" type="number" min="1" formControlName="ordre" [placeholder]="'placeholder.order' | t" />
                <app-field-error [control]="etapeForm.controls.ordre" />
              </label>
              <label class="field"><span>{{ 'requests.step-role' | t }}</span>
                <select formControlName="role">
                  @for (role of rolesWorkflow; track role) {
                    <option [value]="role">{{ ('requests.role.' + role) | t }}</option>
                  }
                </select>
                <app-field-error [control]="etapeForm.controls.role" />
              </label>
              <div class="form-actions">
                <button type="button" class="btn btn-secondary" [disabled]="sauvegarde()" (click)="fermerFormulaire()">{{ 'modal.cancel' | t }}</button>
                <button class="btn btn-primary" type="submit" [disabled]="etapeForm.invalid || sauvegarde()">{{ 'requests.add-step' | t }}</button>
              </div>
            </form>
          }
          @case ('payer') {
            <form [formGroup]="payerForm" (ngSubmit)="initierPaiementSimule()" novalidate>
              @if (demandeCible(); as demande) {
                <div class="pay-summary">
                  <p><strong>{{ 'requests.payment-summary' | t }} :</strong> {{ demande.numero_demande }} · {{ libelleType(demande.type_demande) | t }}</p>
                  <label class="field">
                    <span>{{ 'requests.amount-due' | t }}</span>
                    <input class="sans-icone" [value]="demande.tarif_mru + ' MRU'" readonly />
                  </label>
                </div>
              }
              <label class="field"><span>{{ 'requests.payment-mode' | t }}</span>
                <select formControlName="mode">
                  <option value="mobile_money">{{ 'requests.mobile-money' | t }}</option>
                  <option value="virement">{{ 'requests.transfer' | t }}</option>
                  <option value="especes">{{ 'requests.cash' | t }}</option>
                </select>
                <app-field-error [control]="payerForm.controls.mode" />
              </label>
              <div class="form-actions">
                <button type="button" class="btn btn-secondary" [disabled]="sauvegarde()" (click)="fermerFormulaire()">{{ 'modal.cancel' | t }}</button>
                <button class="btn btn-primary" type="submit" [disabled]="payerForm.invalid || sauvegarde()">{{ 'modal.confirm' | t }}</button>
              </div>
            </form>
          }
          @case ('bankily') {
            <form [formGroup]="telephoneForm" (ngSubmit)="initierBankily()" novalidate>
              <label class="field"><span>{{ 'requests.bankily.phone' | t }}</span>
                <input class="sans-icone" type="tel" maxlength="16" placeholder="22334455" formControlName="telephone" />
                <app-field-error [control]="telephoneForm.controls.telephone" />
              </label>
              <div class="form-actions">
                <button type="button" class="btn btn-secondary" [disabled]="sauvegarde()" (click)="fermerFormulaire()">{{ 'modal.cancel' | t }}</button>
                <button class="btn btn-primary" type="submit" [disabled]="telephoneForm.invalid || sauvegarde()">{{ 'requests.bankily.pay' | t }}</button>
              </div>
            </form>
          }
          @case ('paiement') {
            <form [formGroup]="paiementForm" (ngSubmit)="soumettrePaiement()" novalidate>
              @if (demandeCible(); as demande) {
                <p class="muted">{{ 'requests.amount' | t }}: <strong>{{ demande.tarif_mru }} MRU</strong></p>
              }
              <label class="field"><span>{{ 'requests.payment-mode' | t }}</span>
                <select formControlName="mode">
                  <option value="especes">{{ 'requests.cash' | t }}</option>
                  <option value="virement">{{ 'requests.transfer' | t }}</option>
                  <option value="mobile_money">{{ 'requests.mobile-money' | t }}</option>
                </select>
                <app-field-error [control]="paiementForm.controls.mode" />
              </label>
              <label class="field"><span>{{ 'requests.receipt' | t }}</span>
                <input class="sans-icone" formControlName="numero_recu" maxlength="50" [placeholder]="'placeholder.receipt' | t" />
                <app-field-error [control]="paiementForm.controls.numero_recu" />
              </label>
              <small class="muted">{{ 'requests.manual-payment-note' | t }}</small>
              <div class="form-actions">
                <button type="button" class="btn btn-secondary" [disabled]="sauvegarde()" (click)="fermerFormulaire()">{{ 'modal.cancel' | t }}</button>
                <button class="btn btn-primary" type="submit" [disabled]="paiementForm.invalid || sauvegarde()">{{ 'requests.submit-payment' | t }}</button>
              </div>
            </form>
          }
          @case ('document') {
            <form [formGroup]="documentForm" (ngSubmit)="genererDocument()" novalidate>
              <label class="field"><span>{{ 'requests.official-number' | t }}</span>
                <input class="sans-icone" formControlName="numero" maxlength="40" [placeholder]="'placeholder.doc-number' | t" />
                <app-field-error [control]="documentForm.controls.numero" />
              </label>
              <label class="field"><span>{{ 'requests.official-file' | t }}</span>
                <input class="sans-icone" type="file" accept=".pdf,.doc,.docx" (change)="selectionnerFichier($event)" />
                <app-field-error [control]="documentForm.controls.fichier" />
              </label>
              <div class="form-actions">
                <button type="button" class="btn btn-secondary" [disabled]="sauvegarde()" (click)="fermerFormulaire()">{{ 'modal.cancel' | t }}</button>
                <button class="btn btn-primary" type="submit" [disabled]="documentForm.invalid || sauvegarde()">{{ 'requests.generate' | t }}</button>
              </div>
            </form>
          }
          @case ('complement') {
            <form [formGroup]="motifForm" (ngSubmit)="soumettreMotif()" novalidate>
              <label class="field"><span>{{ 'requests.complement-reason' | t }}</span>
                <textarea rows="3" formControlName="motif" [placeholder]="'placeholder.reason' | t"></textarea>
                <app-field-error [control]="motifForm.controls.motif" />
              </label>
              <div class="form-actions">
                <button type="button" class="btn btn-secondary" [disabled]="sauvegarde()" (click)="fermerFormulaire()">{{ 'modal.cancel' | t }}</button>
                <button class="btn btn-primary" type="submit" [disabled]="motifForm.invalid || sauvegarde()">{{ 'requests.request-complement' | t }}</button>
              </div>
            </form>
          }
          @case ('rejet-etape') {
            <form [formGroup]="motifForm" (ngSubmit)="soumettreMotif()" novalidate>
              <label class="field"><span>{{ 'requests.reject-reason' | t }}</span>
                <textarea rows="3" formControlName="motif" [placeholder]="'placeholder.reason' | t"></textarea>
                <app-field-error [control]="motifForm.controls.motif" />
              </label>
              <div class="form-actions">
                <button type="button" class="btn btn-secondary" [disabled]="sauvegarde()" (click)="fermerFormulaire()">{{ 'modal.cancel' | t }}</button>
                <button class="btn btn-primary" type="submit" [disabled]="motifForm.invalid || sauvegarde()">{{ 'requests.reject-step' | t }}</button>
              </div>
            </form>
          }
          @case ('rejet-demande') {
            <form [formGroup]="motifForm" (ngSubmit)="soumettreMotif()" novalidate>
              <label class="field"><span>{{ 'requests.reject-reason' | t }}</span>
                <textarea rows="3" formControlName="motif" [placeholder]="'placeholder.reason' | t"></textarea>
                <app-field-error [control]="motifForm.controls.motif" />
              </label>
              <div class="form-actions">
                <button type="button" class="btn btn-secondary" [disabled]="sauvegarde()" (click)="fermerFormulaire()">{{ 'modal.cancel' | t }}</button>
                <button class="btn btn-primary" type="submit" [disabled]="motifForm.invalid || sauvegarde()">{{ 'requests.reject' | t }}</button>
              </div>
            </form>
          }
        }
      </app-modal>
      <app-modal [open]="pdfApercu() !== null" [title]="'requests.pdf-preview' | t"
        (closed)="fermerApercuPdf()">
        @if (pdfApercu()) {
          <iframe class="pdf-frame" [src]="pdfApercu()!" [title]="'requests.pdf-preview' | t"></iframe>
        }
      </app-modal>
    </main>
  `,
  styles: `
    :host { display:block; }
    .page { max-width:1440px; padding:2rem clamp(1rem,3vw,2.5rem); }
    .heading,.request-head { display:flex; align-items:center; justify-content:space-between; gap:1rem; }
    .heading-actions { display:flex; flex-wrap:wrap; gap:.5rem; }
    .kicker { color:var(--brand); font-size:.78rem; font-weight:700; letter-spacing:.08em; text-transform:uppercase; }
    .form-actions { display:flex; justify-content:flex-end; flex-wrap:wrap; gap:.6rem; margin-top:.5rem; }
    .cards { display:grid; gap:1rem; margin-top:1rem; }
    .request-head { align-items:flex-start; }
    .reason { white-space:pre-wrap; }
    .payment { color:var(--muted); }
    .actions { display:flex; flex-wrap:wrap; gap:.5rem; }
    .danger { color:var(--danger); }
    .subsection { margin-block:1rem; padding-top:.75rem; border-top:1px solid var(--border); }
    .subsection h3 { margin:0 0 .5rem; font-size:1rem; }
    .sub-row { display:flex; flex-wrap:wrap; align-items:center; gap:.6rem; padding:.45rem 0; }
    .pdf-frame { display:block; width:min(80vw, 900px); height:75vh; border:0; }
    @media(max-width:700px) { .request-head { flex-direction:column; } .form-actions > button { flex:1 1 100%; } }
    .mock-banner { display: grid; gap: .6rem; padding: .8rem 1rem; margin: .5rem 0; border-radius: var(--r-sm); border: 1px dashed var(--brand); background: var(--brand-soft); }
    .pay-summary { display: grid; gap: .5rem; margin-bottom: .5rem; }
  `,
})
export class DemandesComponent implements OnDestroy {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly auth = inject(AuthService);
  private readonly service = inject(WorkflowService);
  private readonly notifications = inject(NotificationService);
  private readonly traductions = inject(TraductionService);

  protected readonly demandes = signal<DemandeDuplicata[]>([]);
  protected readonly chargement = signal(false);
  protected readonly sauvegarde = signal(false);
  protected readonly formulaireActif = signal<FormulaireDemande | null>(null);
  protected readonly pdfApercu = signal<SafeResourceUrl | null>(null);
  private pdfApercuUrl: string | null = null;
  protected readonly demandeCible = signal<DemandeDuplicata | null>(null);
  protected readonly etapeCible = signal<number | null>(null);
  protected readonly titreFormulaire = computed(() => {
    const titres: Record<FormulaireDemande, string> = {
      demande: 'requests.new',
      piece: 'requests.upload-piece',
      etape: 'requests.add-step',
      payer: 'requests.pay-modal-title',
      bankily: 'requests.bankily.title',
      paiement: 'requests.submit-payment',
      document: 'requests.prepare-document',
      complement: 'requests.request-complement',
      'rejet-etape': 'requests.reject-step',
      'rejet-demande': 'requests.reject',
    };
    const formulaire = this.formulaireActif();
    return formulaire ? titres[formulaire] : '';
  });
  protected readonly typePiece = signal('cni');
  protected readonly rolesWorkflow = [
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
  protected readonly peutSignerDocument = computed(() => this.auth.hasPermission('documents.signer'));
  protected readonly peutTelechargerLivre = computed(() => this.auth.hasPermission('documents_livres.telecharger'));

  protected readonly demandeForm = this.fb.group({
    type_demande: ['duplicata_diplome', Validators.required],
    motif: ['', [Validators.required, Validators.maxLength(1000)]],
    type_piece: ['autre'],
    fichier: this.fb.control<File | null>(null),
    fichier_cni: this.fb.control<File | null>(null),
    fichier_declaration_perte: this.fb.control<File | null>(null),
  });
  protected readonly pieceForm = this.fb.group({
    fichier: this.fb.control<File | null>(null, Validators.required),
  });
  protected readonly etapeForm = this.fb.group({
    ordre: [1, [Validators.required, Validators.min(1)]],
    role: ['scolarite', Validators.required],
  });
  protected readonly payerForm = this.fb.group({
    mode: this.fb.control<'mobile_money' | 'virement' | 'especes'>('mobile_money', Validators.required),
  });
  protected readonly telephoneForm = this.fb.group({
    telephone: ['', [Validators.required, Validators.maxLength(16)]],
  });
  protected readonly paiementForm = this.fb.group({
    mode: 'virement' as NonNullable<DemandeDuplicata['paiement']>['mode'],
    numero_recu: ['', [Validators.required, Validators.maxLength(50)]],
  });
  protected readonly documentForm = this.fb.group({
    numero: ['', [Validators.required, Validators.maxLength(40)]],
    fichier: this.fb.control<File | null>(null, Validators.required),
  });
  protected readonly motifForm = this.fb.group({
    motif: ['', [Validators.required, Validators.maxLength(1000)]],
  });

  constructor() {
    this.configurerValidateursPieces('duplicata_diplome');
    this.charger();
  }

  ngOnDestroy(): void {
    this.libererApercuPdf();
  }

  protected demandeur(demande: DemandeDuplicata): boolean {
    return demande.demandeur_username === this.auth.user()?.username;
  }

  protected peutSoumettre(demande: DemandeDuplicata): boolean {
    if (demande.type_demande !== 'duplicata_diplome') return true;
    const typesPieces = new Set(demande.pieces.map((piece) => piece.type_piece));
    return typesPieces.has('cni') && typesPieces.has('declaration_perte');
  }

  protected ouvrirFormulaire(formulaire: FormulaireDemande, demande?: DemandeDuplicata): void {
    this.demandeCible.set(demande ?? null);
    this.etapeCible.set(null);
    this.formulaireActif.set(formulaire);
    if (formulaire === 'piece') {
      this.typePiece.set('cni');
      this.pieceForm.reset({ fichier: null });
      this.pieceForm.controls.fichier.markAsTouched();
    } else if (formulaire === 'demande') {
      this.demandeForm.reset({
        type_demande: 'duplicata_diplome',
        motif: '',
        type_piece: 'autre',
        fichier: null,
        fichier_cni: null,
        fichier_declaration_perte: null,
      });
      this.configurerValidateursPieces('duplicata_diplome');
    } else if (formulaire === 'etape') {
      this.etapeForm.reset({ ordre: 1, role: 'scolarite' });
    } else if (formulaire === 'payer') {
      this.payerForm.reset({ mode: 'mobile_money' });
    } else if (formulaire === 'bankily') {
      this.telephoneForm.reset({ telephone: '' });
    } else if (formulaire === 'paiement') {
      this.paiementForm.reset({ mode: 'virement', numero_recu: '' });
    } else if (formulaire === 'document') {
      this.documentForm.reset({ numero: '', fichier: null });
      this.documentForm.controls.fichier.markAsTouched();
    } else if (formulaire === 'complement' || formulaire === 'rejet-etape' || formulaire === 'rejet-demande') {
      this.motifForm.reset({ motif: '' });
    }
  }

  protected fermerFormulaire(): void {
    this.formulaireActif.set(null);
    this.demandeCible.set(null);
    this.etapeCible.set(null);
  }

  protected selectionnerPiece(event: Event): void {
    this.pieceForm.controls.fichier.setValue((event.target as HTMLInputElement).files?.[0] ?? null);
  }

  protected changerTypeDemande(event: Event): void {
    const type = (event.target as HTMLSelectElement).value;
    this.configurerValidateursPieces(type);
  }

  protected selectionnerFichierDemande(event: Event, champ: FichierDemande): void {
    this.demandeForm.controls[champ].setValue(
      (event.target as HTMLInputElement).files?.[0] ?? null,
    );
  }

  protected deposerPiece(): void {
    const demande = this.demandeCible();
    if (this.pieceForm.invalid || !demande) {
      this.pieceForm.markAllAsTouched();
      return;
    }
    const fichier = this.pieceForm.controls.fichier.value;
    if (!fichier) return;
    this.sauvegarde.set(true);
    this.service.deposerPiece(demande.id, this.typePiece(), fichier).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.fermerFormulaire();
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

  protected ajouterEtape(): void {
    const demande = this.demandeCible();
    if (this.etapeForm.invalid || !demande) {
      this.etapeForm.markAllAsTouched();
      return;
    }
    const { ordre, role } = this.etapeForm.getRawValue();
    if (!Number.isInteger(ordre)) return;
    this.sauvegarde.set(true);
    this.service.creerEtape(demande.id, ordre, role).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.fermerFormulaire();
        const user = this.auth.user();
        const memeEspace = Boolean(
          user && (user.type_utilisateur === role || user.roles.some((r) => r.code === role)),
        );
        if (memeEspace) {
          this.notifications.succes(this.traductions.traduire('requests.step-created-same-space'));
        } else {
          const espace = this.traductions.traduire(`requests.space.${role}`);
          const msg = this.traductions
            .traduire('requests.step-created-other-space')
            .replace('{space}', espace);
          this.notifications.info(msg);
        }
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
    if (action === 'rejeter') {
      this.ouvrirFormulaire('rejet-etape');
      this.etapeCible.set(id);
      return;
    }
    this.envoyerTraitementEtape(id, action);
  }

  private envoyerTraitementEtape(id: number, action: 'approuver' | 'rejeter', commentaire = ''): void {
    this.sauvegarde.set(true);
    this.service.traiterEtape(id, action, {
      [action === 'rejeter' ? 'motif' : 'commentaire']: commentaire.trim(),
    }).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.fermerFormulaire();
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
    if (this.demandeForm.invalid) {
      this.demandeForm.markAllAsTouched();
      return;
    }
    const data = this.demandeForm.getRawValue();
    const pieces = data.type_demande === 'duplicata_diplome'
      ? {
          fichier_cni: data.fichier_cni ?? undefined,
          fichier_declaration_perte: data.fichier_declaration_perte ?? undefined,
        }
      : {
          type_piece: data.type_piece,
          fichier: data.fichier ?? undefined,
        };
    this.sauvegarde.set(true);
    this.service.creerDemande({
      type_demande: data.type_demande,
      motif: data.motif.trim(),
      ...pieces,
    }).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.notifications.succes(this.traductions.traduire('requests.created-submitted'));
        this.fermerFormulaire();
        this.charger();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'requests.error.save'),
    });
  }

  protected agir(
    demande: DemandeDuplicata,
    action: 'soumettre' | 'annuler' | 'verifier' | 'demander-paiement' | 'demarrer-validation' | 'accepter' | 'livrer',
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

  protected demanderComplement(demande: DemandeDuplicata): void {
    this.ouvrirFormulaire('complement', demande);
  }

  protected soumettreMotif(): void {
    if (this.motifForm.invalid) {
      this.motifForm.markAllAsTouched();
      return;
    }
    const motif = this.motifForm.controls.motif.value.trim();
    const formulaire = this.formulaireActif();
    if (formulaire === 'rejet-etape') {
      const id = this.etapeCible();
      if (id !== null) this.envoyerTraitementEtape(id, 'rejeter', motif);
      return;
    }
    const demande = this.demandeCible();
    if (!demande) return;
    this.sauvegarde.set(true);
    const complement = formulaire === 'complement';
    const action = complement ? 'demander-complement' : 'rejeter';
    this.service.transitionDemande(demande.id, action, { motif }).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.fermerFormulaire();
        this.notifications.succes(this.traductions.traduire(
          complement ? 'requests.complement-sent' : 'requests.reject',
        ));
        this.charger();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'requests.error.action'),
    });
  }

  protected signerDocument(id: number): void {
    this.sauvegarde.set(true);
    this.service.signerDocument(id).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.notifications.succes(this.traductions.traduire('requests.signed-ok'));
        this.charger();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'requests.error.document'),
    });
  }

  protected telechargerDocument(id: number, numeroOfficiel: string): void {
    this.service.telechargerDocumentGenere(id).subscribe({
      next: (blob) => {
        if (!blob || blob.size === 0) {
          this.notifications.erreur(this.traductions.traduire('requests.error.document'));
          return;
        }
        const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
        const lien = document.createElement('a');
        lien.href = url;
        lien.download = `${numeroOfficiel || 'document'}.pdf`;
        document.body.appendChild(lien);
        lien.click();
        lien.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      error: (err: HttpErrorResponse) => this.echecBlob(err, 'requests.error.document'),
    });
  }

  protected consulterDocument(id: number): void {
    this.service.consulterDocumentGenere(id).subscribe({
      next: (blob) => {
        if (!blob || blob.size === 0) {
          this.notifications.erreur(this.traductions.traduire('requests.error.document'));
          return;
        }
        this.libererApercuPdf();
        this.pdfApercuUrl = URL.createObjectURL(
          new Blob([blob], { type: 'application/pdf' }),
        );
        this.pdfApercu.set(
          this.sanitizer.bypassSecurityTrustResourceUrl(this.pdfApercuUrl),
        );
      },
      error: (err: HttpErrorResponse) => this.echecBlob(err, 'requests.error.document'),
    });
  }

  private async echecBlob(err: HttpErrorResponse, cle: string): Promise<void> {
    if (err.error instanceof Blob) {
      try {
        const texte = await err.error.text();
        const json = JSON.parse(texte) as { detail?: string };
        if (json.detail) {
          this.notifications.erreur(json.detail);
          return;
        }
      } catch { /* repli ci-dessous */ }
    }
    this.echec(err, cle);
  }

  protected fermerApercuPdf(): void {
    this.pdfApercu.set(null);
    this.libererApercuPdf();
  }

  protected rejeter(demande: DemandeDuplicata): void {
    this.ouvrirFormulaire('rejet-demande', demande);
  }

  protected initierPaiementSimule(): void {
    const demande = this.demandeCible();
    if (this.payerForm.invalid || !demande || this.sauvegarde()) {
      this.payerForm.markAllAsTouched();
      return;
    }
    const mode = this.payerForm.controls.mode.value;
    this.sauvegarde.set(true);
    this.service.initierPaiementSimule(demande.id, mode).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.notifications.succes(this.traductions.traduire('requests.payment-initiated'));
        this.fermerFormulaire();
        this.charger();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'requests.error.payment'),
    });
  }

  protected simulerPaiementMock(id: number, resultat: 'succes' | 'echec'): void {
    if (this.sauvegarde()) return;
    this.sauvegarde.set(true);
    this.service.simulerPaiement(id, resultat).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.notifications.succes(this.traductions.traduire('requests.mock-sim-done'));
        this.charger();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'requests.error.payment'),
    });
  }

  protected soumettrePaiement(): void {
    const demande = this.demandeCible();
    if (this.paiementForm.invalid || !demande) {
      this.paiementForm.markAllAsTouched();
      return;
    }
    const data = this.paiementForm.getRawValue();
    this.sauvegarde.set(true);
    this.service.creerPaiement({
      demande: demande.id,
      mode: data.mode,
      numero_recu: data.numero_recu.trim(),
    }).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.notifications.succes(this.traductions.traduire('requests.payment-submitted'));
        this.paiementForm.reset({ mode: 'virement', numero_recu: '' });
        this.fermerFormulaire();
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

  protected initierBankily(): void {
    const demande = this.demandeCible();
    if (this.telephoneForm.invalid || !demande) {
      this.telephoneForm.markAllAsTouched();
      return;
    }
    const tel = this.telephoneForm.controls.telephone.value.trim();
    this.sauvegarde.set(true);
    this.service.initierPaiementBankily(demande.id, tel).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.fermerFormulaire();
        this.notifications.succes(this.traductions.traduire('requests.bankily.initiated'));
        this.charger();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'requests.error.payment'),
    });
  }

  protected simulerBankily(id: number, issue: 'SUCCESS' | 'FAILED'): void {
    this.sauvegarde.set(true);
    this.service.simulerPaiementSandbox(id, issue).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.charger();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'requests.error.payment'),
    });
  }

  protected verifierStatutBankily(id: number): void {
    this.sauvegarde.set(true);
    this.service.statutPaiement(id).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.charger();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'requests.error.payment'),
    });
  }

  protected preparerDocument(demande: DemandeDuplicata): void {
    this.ouvrirFormulaire('document', demande);
  }

  protected selectionnerFichier(event: Event): void {
    this.documentForm.controls.fichier.setValue((event.target as HTMLInputElement).files?.[0] ?? null);
  }

  protected genererDocument(): void {
    const demande = this.demandeCible();
    if (this.documentForm.invalid || !demande) {
      this.documentForm.markAllAsTouched();
      return;
    }
    const fichier = this.documentForm.controls.fichier.value;
    const numero = this.documentForm.controls.numero.value.trim();
    if (!fichier) return;
    this.sauvegarde.set(true);
    this.service.genererDocument(demande.id, numero, fichier).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.fermerFormulaire();
        this.notifications.succes(this.traductions.traduire('requests.document-generated'));
        this.charger();
      },
      error: (err: HttpErrorResponse) => this.echec(err, 'requests.error.document'),
    });
  }

  private echec(err: HttpErrorResponse, cle: string): void {
    this.sauvegarde.set(false);
    this.chargement.set(false);
    switch (this.formulaireActif()) {
      case 'demande':
        appliquerErreursChamps(err, this.demandeForm.controls);
        break;
      case 'piece':
        appliquerErreursChamps(err, this.pieceForm.controls);
        break;
      case 'etape':
        appliquerErreursChamps(err, this.etapeForm.controls);
        break;
      case 'payer':
        appliquerErreursChamps(err, this.payerForm.controls);
        break;
      case 'bankily':
        appliquerErreursChamps(err, this.telephoneForm.controls);
        break;
      case 'paiement':
        appliquerErreursChamps(err, this.paiementForm.controls);
        break;
      case 'document':
        appliquerErreursChamps(err, {
          numero_officiel: this.documentForm.controls.numero,
          fichier: this.documentForm.controls.fichier,
        });
        break;
      case 'complement':
      case 'rejet-etape':
      case 'rejet-demande':
        appliquerErreursChamps(err, this.motifForm.controls);
        break;
    }
    this.notifications.erreur(messageApi(err, this.traductions.traduire(cle)));
  }

  private configurerValidateursPieces(typeDemande: string): void {
    const duplicata = typeDemande === 'duplicata_diplome';
    const validateurFichier = duplicata ? null : Validators.required;
    const validateurDuplicata = duplicata ? Validators.required : null;
    this.demandeForm.controls.type_piece.setValidators(
      duplicata ? null : Validators.required,
    );
    this.demandeForm.controls.fichier.setValidators(validateurFichier);
    this.demandeForm.controls.fichier_cni.setValidators(validateurDuplicata);
    this.demandeForm.controls.fichier_declaration_perte.setValidators(validateurDuplicata);
    for (const control of [
      this.demandeForm.controls.type_piece,
      this.demandeForm.controls.fichier,
      this.demandeForm.controls.fichier_cni,
      this.demandeForm.controls.fichier_declaration_perte,
    ]) {
      control.updateValueAndValidity({ emitEvent: false });
    }
  }

  private libererApercuPdf(): void {
    if (this.pdfApercuUrl) URL.revokeObjectURL(this.pdfApercuUrl);
    this.pdfApercuUrl = null;
  }
}
