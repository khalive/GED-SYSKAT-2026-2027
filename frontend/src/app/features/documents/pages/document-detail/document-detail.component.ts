import { DatePipe } from '@angular/common';
import { HttpErrorResponse, HttpEventType, HttpResponse } from '@angular/common/http';
import { Component, OnDestroy, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';

import { AuthService } from '../../../../core/services/auth.service';
import { NotificationService } from '../../../../core/services/notification.service';
import { TraductionService } from '../../../../core/services/traduction.service';
import { messageApi } from '../../../../core/utils/http-erreur';
import { TraductionPipe } from '../../../../shared/traduction.pipe';
import {
  DocumentDetail,
  PageDocument,
  StatutDocument,
  VersionDocument,
} from '../../models/ged.models';
import { DocumentsService } from '../../services/documents.service';
import { PagesService } from '../../services/pages.service';
import { VersionsService } from '../../services/versions.service';

@Component({
  selector: 'app-document-detail',
  imports: [DatePipe, ReactiveFormsModule, RouterLink, TraductionPipe],
  template: `
    <main class="page">
      <a class="back" routerLink="/documents">← {{ 'document-detail.back' | t }}</a>
      @if (chargement()) {
        <p class="state" aria-live="polite">{{ 'document-detail.loading' | t }}</p>
      } @else if (erreur()) {
        <p class="alert alert-error" role="alert">{{ erreur() | t }}</p>
      } @else if (document()) {
        <header class="heading">
          <div><span class="kicker">{{ document()?.reference }}</span><h1 class="titre">{{ document()?.titre }}</h1>
            <p class="muted">{{ libelleStatut(document()!.statut) }} · {{ document()?.annee_document || ('document-detail.year-unspecified' | t) }}</p></div>
          <div class="actions">
            @if (prochainStatut(); as statut) {
              <button type="button" class="btn btn-primary" (click)="changerStatut(statut)">{{ traductions.traduire('document-detail.advance', { status: libelleStatut(statut) }) }}</button>
            }
            <button type="button" class="btn btn-secondary" (click)="verifierIntegrite()">{{ 'document-detail.verify' | t }}</button>
          </div>
        </header>

        <section class="card info">
          <div><span>{{ 'document-detail.type' | t }}</span><strong>{{ document()?.type_document }}</strong></div>
          <div><span>{{ 'document-detail.status' | t }}</span><strong class="chip">{{ libelleStatut(document()!.statut) }}</strong></div>
          <div><span>{{ 'document-detail.classification' | t }}</span><strong>{{ libelleClassification(document()!.classification) }}</strong></div>
          <div><span>{{ 'document-detail.pages' | t }}</span><strong>{{ document()?.nb_pages }}</strong></div>
        </section>

        <section class="card versions">
          <header class="section-heading"><div><h2 class="card-titre">{{ 'document-detail.versions' | t }}</h2><p class="muted">{{ 'document-detail.authenticated-download' | t }}</p></div>
            @if (peutAjouterVersion()) {
              <div class="upload">
                <label class="file-label">{{ fichier() ? fichier()!.name : ('document-detail.choose-file' | t) }}
                  <input #fileInput type="file" accept=".pdf,.tif,.tiff,.jpg,.jpeg,.png" (change)="choisirFichier($event)" />
                </label>
                <input class="comment" type="text" [attr.aria-label]="'document-detail.comment' | t" [placeholder]="'document-detail.optional-comment' | t"
                       [value]="commentaire()" (input)="commentaire.set(lireValeur($event))" />
                <button type="button" class="btn btn-primary" [disabled]="!fichier() || progression() !== null" (click)="televerser(fileInput)">{{ 'document-detail.upload' | t }}</button>
              </div>
            }
          </header>
          @if (progression() !== null) {
            <div class="progress" role="progressbar" [attr.aria-valuenow]="progression()" aria-valuemin="0" aria-valuemax="100">
              <span [style.width.%]="progression()"></span><small>{{ progression() }} %</small>
            </div>
          }
          @if (versions().length === 0) { <p class="muted">{{ 'document-detail.no-version' | t }}</p> }
          @for (version of versions(); track version.id) {
            <div class="version-row">
              <span><strong>{{ 'document-detail.version' | t }} {{ version.numero_version }}</strong><small>{{ version.format || ('document-detail.file' | t) }} · {{ version.date_creation | date:'dd/MM/yyyy HH:mm' }}</small></span>
              @if (version.courante) { <span class="chip">{{ 'document-detail.current' | t }}</span> }
              @if (estPdf(version)) {
                <button type="button" class="btn btn-ghost" (click)="apercevoir(version)">
                  {{ (versionApercueId() === version.id ? 'document-detail.close-preview' : 'document-detail.preview') | t }}
                </button>
              }
              <button type="button" class="btn btn-secondary" (click)="telecharger(version)">{{ 'document-detail.download' | t }}</button>
              @if (!version.courante && peutModifier()) { <button type="button" class="btn btn-ghost" (click)="definirCourante(version)">{{ 'document-detail.set-current' | t }}</button> }
              @if (versionApercueId() === version.id && apercuPdf()) {
                <iframe class="pdf-frame" [src]="apercuPdf()" [title]="'document-detail.pdf-title' | t"></iframe>
              }
            </div>
          }
        </section>

        @if (versionCourante()) {
          <section class="card pages">
            <header class="section-heading"><div><h2 class="card-titre">{{ 'document-detail.pages-ocr' | t }}</h2><p class="muted">{{ 'document-detail.ocr-permission' | t }}</p></div></header>
            @if (pages().length === 0) { <p class="muted">{{ 'document-detail.no-ocr-pages' | t }}</p> }
            @else {
              <div class="page-grid">
                <nav class="page-list" [attr.aria-label]="'document-detail.document-pages' | t">
                  @for (page of pages(); track page.id) {
                    <button type="button" [class.active]="pageCourante()?.id === page.id" (click)="choisirPage(page)">{{ 'document-detail.page' | t }} {{ page.numero }}</button>
                  }
                </nav>
                @if (pageCourante(); as page) {
                  <div class="preview">
                    @if (imageUrl()) { <img [src]="imageUrl()" [alt]="traductions.traduire('document-detail.page-image', { page: page.numero })" [style.transform]="'rotate(' + page.rotation + 'deg)'" /> }
                    @else { <p class="muted">{{ 'document-detail.no-image' | t }}</p> }
                    <label class="field"><span>{{ 'document-detail.ocr-text' | t }} · {{ 'document-detail.page' | t }} {{ page.numero }}</span>
                      <textarea [formControl]="ocrForm" rows="9" [readonly]="!peutCorrigerOcr()"></textarea>
                    </label>
                    @if (peutCorrigerOcr()) {
                      <div class="actions"><label class="field rotation"><span>{{ 'document-detail.rotation' | t }}</span>
                        <select [value]="page.rotation" (change)="changerRotation(page, $event)">
                          <option [value]="0">0°</option><option [value]="90">90°</option><option [value]="180">180°</option><option [value]="270">270°</option>
                        </select>
                        </label><button class="btn btn-primary" type="button" [disabled]="sauvegardeOcr()" (click)="sauvegarderOcr(page)">{{ 'document-detail.save-ocr' | t }}</button></div>
                    }
                  </div>
                }
              </div>
            }
          </section>
        }
      }
    </main>
  `,
  styles: `
    :host { display:block; }
    .page { max-width:1440px; padding:2rem clamp(1rem,3vw,2.5rem); }
    .back { display:inline-block; margin-bottom:1rem; }
    .heading,.section-heading { display:flex; align-items:center; justify-content:space-between; gap:1rem; }
    .kicker { color:var(--brand); font-size:.78rem; font-weight:700; letter-spacing:.08em; text-transform:uppercase; }
    .actions { display:flex; align-items:end; flex-wrap:wrap; gap:.6rem; }
    .info { display:grid; grid-template-columns:repeat(4,1fr); gap:1rem; margin-bottom:1rem; }
    .info div,.version-row > span:first-child { display:grid; gap:.2rem; }
    .info span,.version-row small { color:var(--muted); font-size:.78rem; }
    .versions,.pages { margin-top:1rem; }
    .upload { display:flex; align-items:center; flex-wrap:wrap; gap:.5rem; }
    .file-label { position:relative; overflow:hidden; padding:.65rem .8rem; border:1px solid var(--border); border-radius:var(--r-sm); cursor:pointer; }
    .file-label input { position:absolute; inset:0; opacity:0; cursor:pointer; }
    .comment { min-width:12rem; padding:.65rem; border:1px solid var(--border); border-radius:var(--r-sm); background:var(--surface); color:var(--text); font:inherit; }
    .version-row { display:flex; flex-wrap:wrap; align-items:center; gap:.7rem; padding:.75rem 0; border-top:1px solid var(--border); }
    .version-row > span:first-child { flex:1; }
    .pdf-frame { flex-basis:100%; width:100%; height:38rem; border:1px solid var(--border); border-radius:var(--r-sm); }
    .progress { position:relative; height:1.6rem; margin:.8rem 0; overflow:hidden; border-radius:99px; background:var(--surface-2); }
    .progress span { display:block; height:100%; background:var(--brand-soft); }
    .progress small { position:absolute; inset:0; display:grid; place-items:center; }
    .page-grid { display:grid; grid-template-columns:100px minmax(0,1fr); gap:1rem; margin-top:1rem; }
    .page-list { display:grid; align-content:start; gap:.4rem; }
    .page-list button { padding:.55rem; border:1px solid var(--border); border-radius:8px; background:var(--surface); color:var(--text); cursor:pointer; }
    .page-list button.active { border-color:var(--brand); color:var(--brand); }
    .preview img { display:block; max-width:100%; max-height:34rem; margin:0 auto 1rem; object-fit:contain; }
    textarea { width:100%; padding:.75rem; border:1px solid var(--border); border-radius:var(--r-sm); background:var(--surface); color:var(--text); font:inherit; }
    .rotation { margin:0; }
    .rotation select { padding:.5rem; border:1px solid var(--border); border-radius:8px; background:var(--surface); color:var(--text); }
    .state { display:grid; min-height:12rem; place-items:center; color:var(--muted); }
    @media(max-width:850px) { .heading,.section-heading { align-items:flex-start; flex-direction:column; } .info { grid-template-columns:repeat(2,1fr); } .page-grid { grid-template-columns:1fr; } .page-list { display:flex; overflow:auto; } .page-list button { min-width:5rem; } }
    @media(max-width:520px) { .info { grid-template-columns:1fr 1fr; } .upload { align-items:stretch; flex-direction:column; width:100%; } .comment { min-width:0; } }
  `,
})
export class DocumentDetailComponent implements OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly documentsService = inject(DocumentsService);
  private readonly versionsService = inject(VersionsService);
  private readonly pagesService = inject(PagesService);
  private readonly notifications = inject(NotificationService);
  private readonly auth = inject(AuthService);
  protected readonly traductions = inject(TraductionService);
  private readonly documentId = Number(this.route.snapshot.paramMap.get('id'));
  private pdfPreviewRawUrl: string | null = null;

  protected readonly document = signal<DocumentDetail | null>(null);
  protected readonly versions = signal<VersionDocument[]>([]);
  protected readonly pages = signal<PageDocument[]>([]);
  protected readonly pageCourante = signal<PageDocument | null>(null);
  protected readonly imageUrl = signal<string | null>(null);
  protected readonly apercuPdf = signal<SafeResourceUrl | null>(null);
  protected readonly versionApercueId = signal<number | null>(null);
  protected readonly chargement = signal(true);
  protected readonly sauvegardeOcr = signal(false);
  protected readonly progression = signal<number | null>(null);
  protected readonly fichier = signal<File | null>(null);
  protected readonly commentaire = signal('');
  protected readonly erreur = signal('');
  protected readonly ocrForm = new FormControl('', { nonNullable: true });

  constructor() {
    this.charger();
  }

  protected peutModifier(): boolean {
    return this.auth.hasPermission('document.modifier');
  }

  protected peutCorrigerOcr(): boolean {
    return this.auth.hasPermission('ocr.corriger');
  }

  protected peutAjouterVersion(): boolean {
    return this.peutModifier() || this.auth.hasPermission('document.valider');
  }

  protected versionCourante(): VersionDocument | null {
    return this.document()?.version_courante ?? null;
  }

  protected prochainStatut(): StatutDocument | null {
    const document = this.document();
    if (!document) return null;
    const prochaine: Partial<Record<StatutDocument, StatutDocument>> = {
      brouillon: 'en_indexation',
      en_indexation: 'en_controle',
      en_controle: 'valide',
      valide: 'archive',
    };
    const cible = prochaine[document.statut] ?? null;
    if (!cible) return null;
    if (cible === 'valide' || cible === 'archive') {
      if (!this.auth.hasPermission('document.valider')) return null;
      if (cible === 'valide' && document.cree_par === this.auth.user()?.id) return null;
    } else if (!this.auth.hasPermission('document.modifier')) {
      return null;
    }
    return cible;
  }

  protected libelleStatut(statut: StatutDocument): string {
    const libelles: Record<StatutDocument, string> = {
      brouillon: 'Brouillon',
      en_indexation: 'En indexation',
      en_controle: 'En contrôle',
      valide: 'Validé',
      archive: 'Archivé',
      a_eliminer: 'À éliminer',
      elimine: 'Éliminé',
    };
    return this.traductions.traduireTexte(libelles[statut]);
  }

  protected libelleClassification(classification: DocumentDetail['classification']): string {
    const cles = { public: 'documents.public', interne: 'documents.internal', confidentiel: 'documents.confidential' };
    return this.traductions.traduire(cles[classification]);
  }

  protected lireValeur(event: Event): string {
    return event.target instanceof HTMLInputElement ? event.target.value : '';
  }

  protected choisirFichier(event: Event): void {
    const input = event.target;
    this.fichier.set(input instanceof HTMLInputElement ? input.files?.[0] ?? null : null);
  }

  protected changerStatut(statut: StatutDocument): void {
    this.documentsService.changerStatut(this.documentId, statut).subscribe({
      next: (document) => {
        this.document.set(document);
        this.notifications.succes(this.traductions.traduire('document-detail.status-changed', {
          status: this.libelleStatut(statut),
        }));
      },
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de changer le statut.')),
    });
  }

  protected verifierIntegrite(): void {
    this.documentsService.verifierIntegrite(this.documentId).subscribe({
      next: (resultat) =>
        this.notifications[resultat.integre ? 'succes' : 'avertissement'](
          this.traductions.traduire(resultat.integre ? 'document-detail.integrity-ok' : 'document-detail.integrity-warning'),
        ),
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de vérifier l’intégrité.')),
    });
  }

  protected televerser(inputFichier?: HTMLInputElement): void {
    const fichier = this.fichier();
    if (!fichier) return;
    this.progression.set(0);
    this.versionsService.creer(this.documentId, fichier, this.commentaire()).subscribe({
      next: (event) => {
        if (event.type === HttpEventType.UploadProgress && event.total) {
          this.progression.set(Math.round((event.loaded / event.total) * 100));
        } else if (event instanceof HttpResponse) {
          this.notifications.succes(this.traductions.traduire('document-detail.uploaded'));
          this.fichier.set(null);
          if (inputFichier) inputFichier.value = '';
          this.commentaire.set('');
          this.progression.set(null);
          this.chargerVersions();
          this.charger();
        }
      },
      error: (err: HttpErrorResponse) => {
        this.progression.set(null);
        this.notifications.erreur(messageApi(err, 'Impossible de téléverser le fichier.'));
      },
    });
  }

  protected telecharger(version: VersionDocument): void {
    this.versionsService.telecharger(version.id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const lien = document.createElement('a');
        lien.href = url;
        lien.download = `${this.document()?.reference}-v${version.numero_version}.${version.format || 'bin'}`;
        lien.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de télécharger cette version.')),
    });
  }

  protected estPdf(version: VersionDocument): boolean {
    return version.format.toLowerCase() === 'pdf' || version.pdf_a;
  }

  protected apercevoir(version: VersionDocument): void {
    if (this.versionApercueId() === version.id) {
      this.fermerApercu();
      return;
    }
    this.fermerApercu();
    this.versionsService.telecharger(version.id).subscribe({
      next: (fichier) => {
        const url = URL.createObjectURL(new Blob([fichier], { type: 'application/pdf' }));
        this.pdfPreviewRawUrl = url;
        this.apercuPdf.set(this.sanitizer.bypassSecurityTrustResourceUrl(url));
        this.versionApercueId.set(version.id);
      },
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de charger l’aperçu PDF.')),
    });
  }

  protected definirCourante(version: VersionDocument): void {
    this.versionsService.definirCourante(version.id).subscribe({
      next: () => {
        this.notifications.succes(this.traductions.traduire('document-detail.current-updated'));
        this.charger();
        this.chargerVersions();
      },
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de définir cette version comme courante.')),
    });
  }

  protected choisirPage(page: PageDocument): void {
    this.pageCourante.set(page);
    this.ocrForm.setValue(page.texte_ocr);
    if (this.imageUrl()) URL.revokeObjectURL(this.imageUrl()!);
    this.imageUrl.set(null);
    this.pagesService.image(page.id).subscribe({
      next: (blob) => {
        if (this.pageCourante()?.id === page.id) {
          this.imageUrl.set(URL.createObjectURL(blob));
        }
      },
      error: (err: HttpErrorResponse) => {
        if (err.status !== 404) {
          this.notifications.erreur(messageApi(err, 'Impossible de charger l’image de la page.'));
        }
      },
    });
  }

  protected changerRotation(page: PageDocument, event: Event): void {
    if (!(event.target instanceof HTMLSelectElement)) return;
    const rotation = Number(event.target.value);
    this.pagesService.modifier(page.id, { rotation }).subscribe({
      next: (miseAJour) => {
        this.pages.update((items) => items.map((item) => item.id === miseAJour.id ? miseAJour : item));
        this.pageCourante.set(miseAJour);
      },
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de faire pivoter cette page.')),
    });
  }

  protected sauvegarderOcr(page: PageDocument): void {
    this.sauvegardeOcr.set(true);
    this.pagesService.modifier(page.id, { texte_ocr: this.ocrForm.getRawValue() }).subscribe({
      next: (miseAJour) => {
        this.sauvegardeOcr.set(false);
        this.pages.update((items) => items.map((item) => item.id === miseAJour.id ? miseAJour : item));
        this.notifications.succes(this.traductions.traduire('document-detail.ocr-saved'));
      },
      error: (err: HttpErrorResponse) => {
        this.sauvegardeOcr.set(false);
        this.notifications.erreur(messageApi(err, 'Impossible d’enregistrer le texte OCR.'));
      },
    });
  }

  ngOnDestroy(): void {
    if (this.imageUrl()) URL.revokeObjectURL(this.imageUrl()!);
    this.fermerApercu();
  }

  private fermerApercu(): void {
    if (this.pdfPreviewRawUrl) URL.revokeObjectURL(this.pdfPreviewRawUrl);
    this.pdfPreviewRawUrl = null;
    this.apercuPdf.set(null);
    this.versionApercueId.set(null);
  }

  private charger(): void {
    this.chargement.set(true);
    this.documentsService.obtenir(this.documentId).subscribe({
      next: (document) => {
        this.document.set(document);
        this.chargement.set(false);
        this.chargerVersions();
        if (document.version_courante) this.chargerPages(document.version_courante.id);
      },
      error: (err: HttpErrorResponse) => {
        this.chargement.set(false);
        this.erreur.set(messageApi(err, 'Impossible de charger cette fiche documentaire.'));
      },
    });
  }

  private chargerVersions(): void {
    this.versionsService.lister(this.documentId).subscribe({
      next: (resultat) => this.versions.set(resultat.results),
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de charger les versions.')),
    });
  }

  private chargerPages(versionId: number): void {
    this.pagesService.lister(versionId).subscribe({
      next: (resultat) => {
        this.pages.set(resultat.results);
        const premiere = resultat.results[0] ?? null;
        if (premiere) this.choisirPage(premiere);
        else {
          this.pageCourante.set(null);
          if (this.imageUrl()) URL.revokeObjectURL(this.imageUrl()!);
          this.imageUrl.set(null);
        }
      },
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de charger les pages OCR.')),
    });
  }
}
