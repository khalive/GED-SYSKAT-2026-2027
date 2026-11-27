import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';

import { AuthService } from '../../../../core/services/auth.service';
import { NotificationService } from '../../../../core/services/notification.service';
import { TraductionService } from '../../../../core/services/traduction.service';
import { appliquerErreursChamps, messageApi } from '../../../../core/utils/http-erreur';
import { TraductionPipe } from '../../../../shared/traduction.pipe';
import {
  ControleQualite,
  LotNumerisation,
  TacheOCR,
} from '../../models/ged.models';
import { ControlesQualiteService } from '../../services/controles-qualite.service';
import { LotsNumerisationService } from '../../services/lots-numerisation.service';
import { TachesOCRService } from '../../services/taches-ocr.service';

@Component({
  selector: 'app-numerisation',
  imports: [DatePipe, ReactiveFormsModule, TraductionPipe],
  template: `
    <main class="page">
      <header class="heading">
        <div><span class="kicker">{{ 'digitization.kicker' | t }}</span><h1 class="titre">{{ 'digitization.title' | t }}</h1>
          <p class="sous-titre">{{ 'digitization.description' | t }}</p></div>
      </header>

      <section class="layout" [class.single]="!afficherCarteControle()">
        <div class="card">
          <header class="section-heading"><h2 class="card-titre">{{ 'digitization.batches' | t }}</h2>
            @if (peutCreerLot()) { <button type="button" class="btn btn-primary" (click)="formulaireLot.set(!formulaireLot())">{{ 'digitization.new-batch' | t }}</button> }
          </header>
          @if (chargementLots()) { <p class="muted" aria-live="polite">{{ 'digitization.loading-batches' | t }}</p> }
          @else if (lots().length === 0) { <p class="muted">{{ 'digitization.no-batches' | t }}</p> }
          @for (lot of lots(); track lot.id) {
            <article class="lot-card" [class.selected]="selection()?.id === lot.id">
              <div class="lot">
                <button type="button" class="lot-main" (click)="selectionner(lot)">
                  <strong>{{ lot.numero_lot }}</strong><span>{{ lot.operateur_nom }} · {{ lot.date_debut }}</span>
                  <span class="chip">{{ libelleStatutLot(lot.statut) }}</span>
                  <span class="progress-label">{{ lot.nb_documents_importes }} / {{ lot.nb_documents_prevus }} {{ 'digitization.documents' | t }} · {{ lot.progression }} %</span>
                  <span class="progress"><i [style.width.%]="lot.progression"></i></span>
                </button>
                @if (prochainStatut(lot); as statut) {
                  <button type="button" class="btn btn-secondary" (click)="changerStatut(lot, statut)">{{ 'digitization.progress' | t }}</button>
                }
                @if (lot.statut === 'valide' && auth.hasPermission('documents.classer')) {
                  @if (lot.tous_archives) {
                    <span class="chip">{{ 'digitization.archived' | t }}</span>
                  } @else {
                    <button type="button" class="btn btn-primary" [disabled]="envoiImport()" (click)="archiverLot(lot)">
                      {{ 'digitization.archive-batch' | t }}
                    </button>
                  }
                }
              </div>
              @if (peutCreerLot() && (lot.statut === 'cree' || lot.statut === 'en_cours')) {
                <div class="lot-import-zone">
                  <label class="file-label">
                    <input #fileInput type="file" multiple accept=".pdf,.tif,.tiff,.jpg,.jpeg,.png" (change)="choisirFichiers(lot.id, $event)" />
                    <span class="btn btn-secondary">{{ 'digitization.choose-files' | t }}</span>
                    @if ((fichiersParLot()[lot.id]?.length ?? 0) > 0) {
                      <span class="muted">{{ fichiersParLot()[lot.id].length }} {{ 'digitization.files-selected' | t }}</span>
                    }
                  </label>
                  <button type="button" class="btn btn-primary"
                    [disabled]="(fichiersParLot()[lot.id]?.length ?? 0) === 0 || envoiImport()"
                    (click)="importerDansLot(lot, fileInput)">
                    {{ envoiImport() ? ('digitization.importing' | t) : ('digitization.import-documents' | t) }}
                  </button>
                  @if (lot.nb_documents_importes > 0) {
                    <button type="button" class="btn btn-soumettre"
                      [disabled]="envoiImport()"
                      (click)="soumettreAuControle(lot)">
                      {{ 'digitization.submit-control' | t }}
                    </button>
                  }
                </div>
              }
            </article>
          }
          @if (formulaireLot() && peutCreerLot()) {
            <form class="new-lot" [formGroup]="lotForm" (ngSubmit)="creerLot()">
              <label class="field"><span>{{ 'digitization.batch-number' | t }}</span><input class="sans-icone" formControlName="numero_lot" maxlength="30" /></label>
              <label class="field"><span>{{ 'digitization.start-date' | t }}</span><input class="sans-icone" type="date" formControlName="date_debut" /></label>
              <label class="field"><span>{{ 'digitization.expected-documents' | t }}</span><input class="sans-icone" type="number" min="0" formControlName="nb_documents_prevus" /></label>
              <button class="btn btn-primary" type="submit" [disabled]="lotForm.invalid || sauvegarde()">{{ 'digitization.create-batch' | t }}</button>
            </form>
          }
        </div>

        @if (afficherCarteControle()) {
          <div class="card">
            <h2 class="card-titre">{{ 'digitization.quality' | t }}</h2>
            @if (!selection()) { <p class="muted">{{ 'digitization.select-batch' | t }}</p> }
            @else {
              <p class="muted">{{ 'digitization.batch' | t }} {{ selection()?.numero_lot }} · {{ libelleStatutLot(selection()!.statut) }}</p>
              @if (selection()?.score_ocr_moyen !== null && selection()?.score_ocr_moyen !== undefined || tachesLotSelectionne().length > 0) {
                <div class="ocr-summary">
                  <div class="ocr-summary-head">
                    <strong>Scores de confiance OCR</strong>
                    @if (selection()?.score_ocr_moyen !== null && selection()?.score_ocr_moyen !== undefined) {
                      <span class="chip">Moyenne : {{ selection()!.score_ocr_moyen }} %</span>
                    }
                  </div>
                  @for (tache of tachesLotSelectionne(); track tache.id) {
                    <div class="ocr-mini-row">
                      <span>{{ tache.document_reference }} @if (tache.document_titre) { <small>({{ tache.document_titre }})</small> }</span>
                      <small>{{ libelleStatutOcr(tache.statut) }}</small>
                      @if (tache.confiance !== null) {
                        <span class="chip">{{ tache.confiance }} %</span>
                      }
                    </div>
                  }
                </div>
              }
              @if (selection()?.statut === 'en_controle' && peutControler()) {
                <form [formGroup]="controleForm" (ngSubmit)="controler()">
                  <label class="field"><span>{{ 'digitization.compliance-rate' | t }}</span><input class="sans-icone" type="number" min="0" max="100" step="0.1" formControlName="taux_conformite" /></label>
                  <label class="field"><span>{{ 'digitization.decision' | t }}</span><select formControlName="decision">
                    @if (auth.hasPermission('lots.valider')) { <option value="conforme">{{ 'digitization.compliant' | t }}</option> }
                    <option value="a_reprendre">{{ 'digitization.rework' | t }}</option>
                    @if (auth.hasPermission('lots.rejeter')) { <option value="rejete">{{ 'digitization.rejected' | t }}</option> }
                  </select></label>
                  <label class="field"><span>{{ 'digitization.comment' | t }}</span><textarea rows="3" formControlName="commentaire"></textarea></label>
                  <button class="btn btn-primary" type="submit" [disabled]="controleForm.invalid || sauvegarde()">{{ 'digitization.save-decision' | t }}</button>
                </form>
              }
              @if (controles().length === 0) { <p class="muted">{{ 'digitization.no-checks' | t }}</p> }
              @for (controle of controles(); track controle.id) {
                <div class="control-row"><strong>{{ libelleDecision(controle.decision) }}</strong><span>{{ controle.taux_conformite }} %</span><small>{{ controle.controleur_nom }} · {{ controle.date_controle | date:'dd/MM/yyyy HH:mm' }}</small>
                  @if (controle.commentaire) { <p>{{ controle.commentaire }}</p> }
                </div>
              }
            }
          </div>
        }
      </section>

      @if (auth.hasPermission('ocr.consulter')) {
        <section class="card ocr">
          <header class="section-heading"><div><h2 class="card-titre">{{ 'digitization.ocr-tasks' | t }}</h2></div></header>
          @if (chargementOcr()) { <p class="muted" aria-live="polite">{{ 'digitization.loading-tasks' | t }}</p> }
          @else if (taches().length === 0) { <p class="muted">{{ 'digitization.no-tasks' | t }}</p> }
          @for (tache of taches(); track tache.id) {
            <div class="ocr-row">
              <span><strong>{{ tache.document_reference }}</strong><small>{{ libelleLangueOcr(tache.langue) }} · {{ libelleStatutOcr(tache.statut) }}</small></span>
              @if (tache.confiance !== null) { <span class="chip">{{ tache.confiance }} %</span> }
              @if (peutLancerOcr() && (tache.statut === 'terminee' || tache.statut === 'echec')) {
                <button class="btn btn-secondary" type="button" (click)="relancer(tache)">{{ 'digitization.retry' | t }}</button>
              }
              @if (tache.erreur) { <small class="error">{{ tache.erreur }}</small> }
            </div>
          }
        </section>
      }
    </main>
  `,
  styles: `
    :host { display:block; }
    .page { max-width:1440px; padding:2rem clamp(1rem,3vw,2.5rem); }
    .heading,.section-heading { display:flex; align-items:center; justify-content:space-between; gap:1rem; }
    .kicker { color:var(--brand); font-size:.78rem; font-weight:700; letter-spacing:.08em; text-transform:uppercase; }
    .layout { display:grid; grid-template-columns:1.2fr 1fr; gap:1rem; }
    .layout.single { grid-template-columns:1fr; }
    .section-heading { margin-bottom:.8rem; }
    .lot-card { border-top:1px solid var(--border); padding:.7rem 0; }
    .lot-card.selected { background:var(--brand-soft); }
    .lot { display:flex; align-items:center; gap:.6rem; }
    .lot-main { display:grid; flex:1; gap:.2rem; padding:.5rem; border:0; background:transparent; color:var(--text); text-align:start; cursor:pointer; }
    .lot-main > span { color:var(--muted); font-size:.78rem; }
    .progress { height:6px; overflow:hidden; border-radius:6px; background:var(--surface-2); }
    .progress i { display:block; height:100%; background:var(--brand); }
    .new-lot,.ocr-form { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:0 1rem; margin-top:1rem; }
    .new-lot .field:first-child { grid-column:1/-1; }
    .new-lot button,.ocr-form button { align-self:center; justify-self:start; }
    .field textarea { width:100%; padding:.7rem; border:1px solid var(--border); border-radius:var(--r-sm); background:var(--surface); color:var(--text); font:inherit; }
    .control-row,.ocr-row { display:flex; flex-wrap:wrap; align-items:center; gap:.6rem; padding:.75rem 0; border-top:1px solid var(--border); }
    .control-row small,.ocr-row small { color:var(--muted); }
    .control-row p { flex-basis:100%; margin:.1rem 0; }
    .ocr { margin-top:1rem; }
    .ocr-row > span:first-child { display:grid; flex:1; gap:.2rem; }
    .error { color:var(--danger)!important; }
    .lot-import-zone { display:flex; flex-wrap:wrap; align-items:center; gap:.6rem; padding:.8rem 0; border-top:1px solid var(--border); margin-top:.4rem; }
    .file-label { display:flex; align-items:center; gap:.5rem; cursor:pointer; }
    .file-label input[type=file] { position:absolute; width:1px; height:1px; opacity:0; pointer-events:none; }
    .btn-soumettre { background:var(--success,#2d9d5c); color:#fff; border:0; border-radius:var(--r-sm); padding:.45rem 1rem; font:inherit; cursor:pointer; white-space:nowrap; }
    .btn-soumettre:disabled { opacity:.55; cursor:not-allowed; }
    .ocr-summary { background:var(--surface-2); border:1px solid var(--border); border-radius:var(--r-sm); padding:.75rem; margin:.6rem 0 1rem; }
    .ocr-summary-head { display:flex; align-items:center; justify-content:space-between; gap:.5rem; margin-bottom:.5rem; }
    .ocr-mini-row { display:flex; align-items:center; gap:.5rem; padding:.3rem 0; border-top:1px solid var(--border); font-size:.85rem; }
    .ocr-mini-row > span:first-child { flex:1; }
    .ocr-mini-row small { color:var(--muted); }
    @media(max-width:900px) { .layout { grid-template-columns:1fr; } }
    @media(max-width:560px) { .new-lot,.ocr-form { grid-template-columns:1fr; } .new-lot .field:first-child { grid-column:auto; } .lot { align-items:flex-start; flex-direction:column; } }
  `,
})
export class NumerisationComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly lotsService = inject(LotsNumerisationService);
  private readonly controlesService = inject(ControlesQualiteService);
  private readonly tachesService = inject(TachesOCRService);
  private readonly notifications = inject(NotificationService);
  private readonly traductions = inject(TraductionService);
  protected readonly auth = inject(AuthService);

  protected readonly lots = signal<LotNumerisation[]>([]);
  protected readonly controles = signal<ControleQualite[]>([]);
  protected readonly taches = signal<TacheOCR[]>([]);
  protected readonly selection = signal<LotNumerisation | null>(null);
  protected readonly chargementLots = signal(false);
  protected readonly chargementOcr = signal(false);
  protected readonly sauvegarde = signal(false);
  protected readonly formulaireLot = signal(false);
  protected readonly fichiersParLot = signal<Record<number, File[]>>({});
  protected readonly envoiImport = signal(false);
  protected readonly peutCreerLot = computed(() => this.auth.hasPermission('lots.creer'));
  protected readonly peutLancerOcr = computed(() => this.auth.hasPermission('ocr.lancer'));
  protected readonly afficherCarteControle = computed(
    () => this.peutCreerLot() || this.peutControler(),
  );
  protected readonly tachesLotSelectionne = computed(() => {
    const lotId = this.selection()?.id;
    return lotId ? this.taches().filter((t) => t.lot === lotId) : [];
  });
  protected readonly lotForm = this.fb.group({
    numero_lot: ['', [Validators.required, Validators.maxLength(30)]],
    date_debut: [new Date().toISOString().slice(0, 10), Validators.required],
    nb_documents_prevus: [0, [Validators.required, Validators.min(0)]],
  });
  protected readonly controleForm = this.fb.group({
    taux_conformite: [100, [Validators.required, Validators.min(0), Validators.max(100)]],
    decision: (this.auth.hasPermission('lots.valider') ? 'conforme' : 'a_reprendre') as ControleQualite['decision'],
    commentaire: '',
  });
  protected readonly ocrForm = this.fb.group({
    document: [0, [Validators.required, Validators.min(1)]],
    langue: 'ara+fra' as TacheOCR['langue'],
  });

  constructor() {
    this.chargerLots();
    if (this.auth.hasPermission('ocr.consulter')) this.chargerOcr();
  }

  protected peutControler(): boolean {
    return this.auth.hasPermission('lots.controle')
      || this.auth.hasPermission('lots.valider')
      || this.auth.hasPermission('lots.rejeter');
  }

  protected prochainStatut(lot: LotNumerisation): LotNumerisation['statut'] | null {
    if (lot.statut === 'cree' && this.auth.hasPermission('lots.creer')) return 'en_cours';
    // en_cours → en_controle is now handled by the import + "Soumettre au contrôle" button
    return null;
  }

  protected libelleStatutLot(statut: LotNumerisation['statut']): string {
    const cles: Record<LotNumerisation['statut'], string> = {
      cree: 'digitization.status-created',
      en_cours: 'digitization.status-in-progress',
      en_controle: 'digitization.status-review',
      valide: 'digitization.status-valid',
      rejete: 'digitization.status-rejected',
    };
    return this.traductions.traduire(cles[statut]);
  }

  protected libelleStatutOcr(statut: TacheOCR['statut']): string {
    const cles: Record<TacheOCR['statut'], string> = {
      en_attente: 'digitization.status-pending',
      en_cours: 'digitization.status-in-progress',
      terminee: 'digitization.status-finished',
      echec: 'digitization.status-failed',
    };
    return this.traductions.traduire(cles[statut]);
  }

  protected libelleDecision(decision: ControleQualite['decision']): string {
    const cles: Record<ControleQualite['decision'], string> = {
      conforme: 'digitization.compliant',
      a_reprendre: 'digitization.rework',
      rejete: 'digitization.rejected',
    };
    return this.traductions.traduire(cles[decision]);
  }

  protected libelleLangueOcr(langue: TacheOCR['langue']): string {
    if (langue === 'fra') return this.traductions.traduire('language.fr');
    if (langue === 'ara') return this.traductions.traduire('language.ar');
    return this.traductions.traduire('digitization.french-arabic');
  }

  protected selectionner(lot: LotNumerisation): void {
    this.selection.set(lot);
    if (lot.score_ocr_moyen !== null && lot.score_ocr_moyen !== undefined) {
      this.controleForm.patchValue({ taux_conformite: lot.score_ocr_moyen });
    }
    this.chargerControles(lot.id);
    if (this.auth.hasPermission('ocr.consulter')) this.chargerOcr();
  }

  protected choisirFichiers(lotId: number, event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    this.fichiersParLot.update((map) => ({ ...map, [lotId]: files }));
  }

  protected importerDansLot(lot: LotNumerisation, inputEl?: HTMLInputElement): void {
    const fichiers = this.fichiersParLot()[lot.id] ?? [];
    if (fichiers.length === 0) return;
    this.envoiImport.set(true);
    this.lotsService.importerDocuments(lot.id, fichiers).subscribe({
      next: () => {
        this.envoiImport.set(false);
        this.fichiersParLot.update((map) => {
          const copy = { ...map };
          delete copy[lot.id];
          return copy;
        });
        if (inputEl) inputEl.value = '';
        this.notifications.succes(this.traductions.traduire('digitization.import-success'));
        this.chargerLots();
        if (this.auth.hasPermission('ocr.consulter')) this.chargerOcr();
      },
      error: (err: HttpErrorResponse) => {
        this.envoiImport.set(false);
        this.notifications.erreur(messageApi(err, this.traductions.traduire('digitization.import-error')));
      },
    });
  }

  protected soumettreAuControle(lot: LotNumerisation): void {
    this.changerStatut(lot, 'en_controle');
  }

  protected archiverLot(lot: LotNumerisation): void {
    this.envoiImport.set(true);
    this.lotsService.archiverLot(lot.id).subscribe({
      next: (res) => {
        this.envoiImport.set(false);
        this.notifications.succes(this.traductions.traduire('digitization.archive-success'));
        if (this.selection()?.id === lot.id) this.selection.set(res.lot);
        this.chargerLots();
      },
      error: (err: HttpErrorResponse) => {
        this.envoiImport.set(false);
        this.notifications.erreur(messageApi(err, "Impossible d'archiver ce lot."));
      },
    });
  }

  protected creerLot(): void {
    if (this.lotForm.invalid) {
      this.lotForm.markAllAsTouched();
      return;
    }
    this.sauvegarde.set(true);
    this.lotsService.creer(this.lotForm.getRawValue()).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.notifications.succes(this.traductions.traduire('digitization.batch-created'));
        this.formulaireLot.set(false);
        this.chargerLots();
      },
      error: (err: HttpErrorResponse) => {
        this.sauvegarde.set(false);
        appliquerErreursChamps(err, this.lotForm.controls);
        this.notifications.erreur(messageApi(err, 'Impossible de créer le lot.'));
      },
    });
  }

  protected changerStatut(lot: LotNumerisation, statut: LotNumerisation['statut']): void {
    this.lotsService.changerStatut(lot.id, statut).subscribe({
      next: (misAJour) => {
        this.notifications.succes(this.traductions.traduire('digitization.batch-status', {
          status: this.libelleStatutLot(statut),
        }));
        this.selection.set(misAJour);
        this.chargerLots();
      },
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de faire avancer ce lot.')),
    });
  }

  protected controler(): void {
    const lot = this.selection();
    if (!lot || this.controleForm.invalid) {
      this.controleForm.markAllAsTouched();
      return;
    }
    this.sauvegarde.set(true);
    this.controlesService.creer(lot.id, this.controleForm.getRawValue()).subscribe({
      next: (controle) => {
        this.sauvegarde.set(false);
        this.notifications.succes(this.traductions.traduire('digitization.decision-saved'));
        this.controles.update((items) => [controle, ...items]);
        this.chargerLots();
      },
      error: (err: HttpErrorResponse) => {
        this.sauvegarde.set(false);
        appliquerErreursChamps(err, this.controleForm.controls);
        this.notifications.erreur(messageApi(err, 'Impossible d’enregistrer le contrôle.'));
      },
    });
  }

  protected lancerOcr(): void {
    if (this.ocrForm.invalid) {
      this.ocrForm.markAllAsTouched();
      return;
    }
    this.sauvegarde.set(true);
    this.tachesService.creer(this.ocrForm.getRawValue()).subscribe({
      next: () => {
        this.sauvegarde.set(false);
        this.notifications.succes(this.traductions.traduire('digitization.ocr-queued'));
        this.chargerOcr();
      },
      error: (err: HttpErrorResponse) => {
        this.sauvegarde.set(false);
        appliquerErreursChamps(err, this.ocrForm.controls);
        this.notifications.erreur(messageApi(err, 'Impossible de créer la tâche OCR.'));
      },
    });
  }

  protected relancer(tache: TacheOCR): void {
    this.tachesService.relancer(tache.id).subscribe({
      next: () => {
        this.notifications.succes(this.traductions.traduire('digitization.ocr-retried'));
        this.chargerOcr();
      },
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de relancer la tâche OCR.')),
    });
  }

  private chargerLots(): void {
    this.chargementLots.set(true);
    this.lotsService.lister().subscribe({
      next: (resultat) => {
        this.lots.set(resultat.results);
        const selId = this.selection()?.id;
        if (selId) {
          const maj = resultat.results.find((l) => l.id === selId);
          if (maj) this.selection.set(maj);
        }
        this.chargementLots.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.chargementLots.set(false);
        this.notifications.erreur(messageApi(err, 'Impossible de charger les lots.'));
      },
    });
  }

  private chargerControles(lotId: number): void {
    this.controlesService.lister(lotId).subscribe({
      next: (resultat) => this.controles.set(resultat.results),
      error: (err: HttpErrorResponse) =>
        this.notifications.erreur(messageApi(err, 'Impossible de charger les contrôles.')),
    });
  }

  private chargerOcr(): void {
    this.chargementOcr.set(true);
    this.tachesService.lister().subscribe({
      next: (resultat) => {
        this.taches.set(resultat.results);
        this.chargementOcr.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.chargementOcr.set(false);
        this.notifications.erreur(messageApi(err, 'Impossible de charger les tâches OCR.'));
      },
    });
  }
}
