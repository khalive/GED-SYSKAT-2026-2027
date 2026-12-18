import csv
import logging
import os
import shutil
import subprocess
import threading
from io import BytesIO, StringIO
from pathlib import Path
from statistics import mean

from django.db import transaction
from django.db.models import Count, Q
from rest_framework.exceptions import APIException, NotFound, ValidationError

from apps.accounts.models import JournalAudit
from apps.conservation.models import RegleConservation
from apps.documents.models import Document
from apps.documents.services import (
    documents_visibles,
    dossiers_visibles,
    journaliser_action,
)
from .models import ControleQualite, LotNumerisation, TacheOCR


logger = logging.getLogger(__name__)


def _journaliser_tache_ocr(tache, evenement, details=None):
    JournalAudit.objects.create(
        action=JournalAudit.Action.MODIFICATION,
        entite_cible="TacheOCR",
        id_cible=tache.pk,
        details={"evenement": evenement, **(details or {})},
    )


def _lancer_tache_ocr(tache, pages_total):
    tache.lancer(pages_total)
    _journaliser_tache_ocr(
        tache,
        "ocr_demarre",
        {"pages_total": pages_total},
    )


def executer_ocr_arriere_plan(tache_id):
    """Exécute le traitement OCR en arrière-plan sans bloquer la requête HTTP."""
    def _worker():
        tache = None
        try:
            import pypdfium2 as pdfium
            from PIL import Image, ImageSequence

            from apps.documents.models import Page

            tache = TacheOCR.objects.select_related("document").filter(
                pk=tache_id
            ).first()
            if not tache:
                return
            executable = os.environ.get("TESSERACT_CMD", "tesseract")
            if not shutil.which(executable):
                raise RuntimeError(
                    "Le moteur OCR Tesseract est absent du serveur."
                )

            document = tache.document
            version = document.version_courante
            if version is None or not version.fichier:
                raise ValueError("Le document ne possède aucun fichier à traiter.")
            with version.fichier.open("rb") as fichier:
                contenu = fichier.read()
            extension = Path(version.fichier.name).suffix.lower()
            textes = []
            scores = []

            if extension == ".pdf":
                pdf = pdfium.PdfDocument(contenu)
                try:
                    total = len(pdf)
                    if total == 0:
                        raise ValueError("Le fichier PDF ne contient aucune page.")
                    _lancer_tache_ocr(tache, total)
                    for index in range(total):
                        page_pdf = pdf[index]
                        bitmap = page_pdf.render(scale=1.5)
                        image = bitmap.to_pil()
                        try:
                            texte, page_scores = _extraire_texte_tesseract(
                                image, executable, tache.langue
                            )
                        finally:
                            image.close()
                            bitmap.close()
                            page_pdf.close()
                        confiance = round(mean(page_scores), 1) if page_scores else None
                        textes.append(texte)
                        scores.extend(page_scores)
                        Page.objects.update_or_create(
                            version=version,
                            numero=index + 1,
                            defaults={
                                "texte_ocr": texte,
                                "confiance_ocr": confiance,
                                "rotation": 0,
                            },
                        )
                        tache.mettre_a_jour_progression(index + 1, "\n".join(textes))
                finally:
                    pdf.close()
            elif extension in {".tif", ".tiff"}:
                with Image.open(BytesIO(contenu)) as image_document:
                    total = getattr(image_document, "n_frames", 1)
                    _lancer_tache_ocr(tache, total)
                    for index, frame in enumerate(ImageSequence.Iterator(image_document)):
                        image = frame.convert("RGB")
                        try:
                            texte, page_scores = _extraire_texte_tesseract(
                                image, executable, tache.langue
                            )
                        finally:
                            image.close()
                        confiance = round(mean(page_scores), 1) if page_scores else None
                        textes.append(texte)
                        scores.extend(page_scores)
                        Page.objects.update_or_create(
                            version=version,
                            numero=index + 1,
                            defaults={
                                "texte_ocr": texte,
                                "confiance_ocr": confiance,
                                "rotation": 0,
                            },
                        )
                        tache.mettre_a_jour_progression(index + 1, "\n".join(textes))
            else:
                with Image.open(BytesIO(contenu)) as source:
                    image = source.convert("RGB")
                _lancer_tache_ocr(tache, 1)
                try:
                    texte, page_scores = _extraire_texte_tesseract(
                        image, executable, tache.langue
                    )
                finally:
                    image.close()
                confiance = round(mean(page_scores), 1) if page_scores else None
                textes.append(texte)
                scores.extend(page_scores)
                Page.objects.update_or_create(
                    version=version,
                    numero=1,
                    defaults={
                        "texte_ocr": texte,
                        "confiance_ocr": confiance,
                        "rotation": 0,
                    },
                )
                tache.mettre_a_jour_progression(1, texte)

            confiance_moyenne = round(mean(scores), 1) if scores else None
            texte_extrait = "\n".join(textes)
            tache.terminer(confiance_moyenne, texte_extrait)
            _journaliser_tache_ocr(tache, "ocr_termine")
        except Exception as exc:
            logger.exception("Échec du traitement OCR pour la tâche %s.", tache_id)
            tache = TacheOCR.objects.filter(pk=tache_id).first()
            if tache:
                tache.echouer(str(exc))
                _journaliser_tache_ocr(
                    tache,
                    "ocr_echec",
                    {"erreur": str(exc)},
                )

    thread = threading.Thread(target=_worker, daemon=True)
    thread.start()


def _extraire_texte_tesseract(image, executable, langue):
    contenu = BytesIO()
    image.save(contenu, format="PNG")
    resultat = subprocess.run(
        [executable, "stdin", "stdout", "-l", langue, "tsv"],
        input=contenu.getvalue(),
        capture_output=True,
        check=True,
        timeout=120,
    )
    lecteur = csv.DictReader(
        StringIO(resultat.stdout.decode("utf-8", errors="replace")),
        delimiter="\t",
    )
    mots = []
    scores = []
    for ligne in lecteur:
        mot = ligne.get("text", "").strip()
        if mot:
            mots.append(mot)
            score = float(ligne.get("conf", "-1"))
            if score >= 0:
                scores.append(score)
    return " ".join(mots), scores


class ConflitDigitization(APIException):
    status_code = 409
    default_detail = "Cette opération entre en conflit avec l’état actuel de la ressource."
    default_code = "conflit"


def lots_visibles(utilisateur):
    queryset = LotNumerisation.objects.select_related("operateur").annotate(
        nb_documents_importes_count=Count("documents")
    )
    peut_controler = any(
        utilisateur.a_permission(code)
        for code in ("lots.controle", "lots.valider", "lots.rejeter")
    )
    peut_creer = utilisateur.a_permission("lots.creer")
    # Le contrôleur qualité ne voit les lots qu'après leur soumission (en_controle, valide, rejete)
    if peut_controler:
        return queryset.filter(
            Q(
                statut__in=[
                    LotNumerisation.Statut.EN_CONTROLE,
                    LotNumerisation.Statut.VALIDE,
                    LotNumerisation.Statut.REJETE,
                ]
            )
            | Q(controles__controleur=utilisateur)
        ).distinct()
    # Un opérateur ne peut consulter et traiter que les lots dont il est responsable.
    if peut_creer:
        return queryset.filter(operateur=utilisateur)
    # L'archiviste (et autres rôles en consultation seule) ne voit que les lots clôturés/validés
    if utilisateur.a_permission("lots.consulter"):
        return queryset.filter(statut=LotNumerisation.Statut.VALIDE)
    return queryset.none()


@transaction.atomic
def creer_lot(serializer, utilisateur, request):
    lot = serializer.save(operateur=utilisateur)
    journaliser_action(
        request,
        JournalAudit.Action.CREATION,
        "LotNumerisation",
        lot,
        {"numero_lot": lot.numero_lot},
    )
    return lot


@transaction.atomic
def importer_fichiers_dans_lot(lot, fichiers, type_document, request):
    """Importe un ou plusieurs fichiers dans un lot de numérisation et lance l'OCR."""
    if lot.statut in {LotNumerisation.Statut.VALIDE, LotNumerisation.Statut.REJETE}:
        raise ConflitDigitization("Impossible d'importer des documents dans un lot clôturé.")

    from apps.documents.models import Document, VersionDocument
    from apps.documents.views import valider_fichier_televerse

    documents_crees = []
    base_count = lot.documents.count()

    for index, f in enumerate(fichiers, 1):
        valider_fichier_televerse(f)
        nom_base = Path(f.name).stem
        ref = f"{lot.numero_lot}-DOC{base_count + index}"
        suffix = 1
        while Document.objects.filter(reference=ref).exists():
            ref = f"{lot.numero_lot}-DOC{base_count + index}-{suffix}"
            suffix += 1

        doc = Document.objects.create(
            reference=ref,
            titre=nom_base or f"Document {ref}",
            type_document=type_document,
            lot=lot,
            cree_par=request.user,
            statut=Document.Statut.EN_INDEXATION,
        )
        VersionDocument.objects.create(
            document=doc,
            numero_version=1,
            fichier=f,
            courante=True,
        )
        tache = TacheOCR.objects.create(
            document=doc,
            langue=TacheOCR.Langue.BILINGUE,
            statut=TacheOCR.Statut.EN_ATTENTE,
        )
        journaliser_action(
            request,
            JournalAudit.Action.CREATION,
            "TacheOCR",
            tache,
            {"evenement": "ocr_en_attente", "document_id": doc.pk},
        )
        transaction.on_commit(lambda tid=tache.id: executer_ocr_arriere_plan(tid))
        documents_crees.append(doc)

    if lot.statut == LotNumerisation.Statut.CREE:
        lot.statut = LotNumerisation.Statut.EN_COURS
        lot.save(update_fields=["statut"])

    journaliser_action(
        request,
        JournalAudit.Action.CREATION,
        "LotNumerisation",
        lot,
        {"evenement": "import_documents", "nb_documents": len(documents_crees)},
    )
    return documents_crees


@transaction.atomic
def changer_statut_lot(lot, nouveau_statut, request):
    transitions = {
        LotNumerisation.Statut.CREE: [LotNumerisation.Statut.EN_COURS, LotNumerisation.Statut.EN_CONTROLE],
        LotNumerisation.Statut.EN_COURS: [LotNumerisation.Statut.EN_CONTROLE],
        LotNumerisation.Statut.A_REPRENDRE: [LotNumerisation.Statut.EN_CONTROLE],
    }
    if (
        nouveau_statut == LotNumerisation.Statut.EN_CONTROLE
        and not lot.documents.exists()
    ):
        raise ValidationError(
            {"statut": ["Un lot vide ne peut pas être transmis au contrôle."]}
        )
    if nouveau_statut == LotNumerisation.Statut.EN_CONTROLE:
        documents = list(
            lot.documents.select_related("type_document").prefetch_related(
                "type_document__champs"
            )
        )
        incomplets = []
        for document in documents:
            champs_obligatoires = document.type_document.champs.filter(
                obligatoire=True
            )
            if any(
                document.metadonnees.get(champ.nom) in (None, "")
                for champ in champs_obligatoires
            ):
                incomplets.append(document.reference)
                continue
            derniere_tache = document.taches_ocr.order_by("-pk").first()
            if (
                document.statut not in {
                    Document.Statut.BROUILLON,
                    Document.Statut.EN_INDEXATION,
                }
                or not document.version_courante
                or derniere_tache is None
                or derniere_tache.statut != TacheOCR.Statut.TERMINEE
            ):
                incomplets.append(document.reference)
        if incomplets:
            raise ValidationError(
                {
                    "documents": [
                        "Tous les documents doivent avoir leurs métadonnées obligatoires, un fichier et un OCR terminé avant la soumission : "
                        + ", ".join(incomplets)
                    ]
                }
            )
    autorisees = transitions.get(lot.statut, [])
    if nouveau_statut not in autorisees:
        raise ValidationError(
            {"statut": ["Cette transition de statut de lot n'est pas autorisée."]}
        )
    ancien = lot.statut
    lot.statut = nouveau_statut
    lot.save(update_fields=["statut"])
    if nouveau_statut == LotNumerisation.Statut.EN_CONTROLE:
        lot.documents.filter(
            statut__in=[Document.Statut.BROUILLON, Document.Statut.EN_INDEXATION]
        ).update(statut=Document.Statut.EN_CONTROLE)
    journaliser_action(
        request,
        JournalAudit.Action.VALIDATION
        if nouveau_statut == LotNumerisation.Statut.VALIDE
        else JournalAudit.Action.MODIFICATION,
        "LotNumerisation",
        lot,
        {"ancien_statut": ancien, "nouveau_statut": nouveau_statut},
    )
    return lot


@transaction.atomic
def archiver_lot(lot, request):
    """Archive tous les documents d'un lot validé."""
    if lot.statut != LotNumerisation.Statut.VALIDE:
        raise ConflitDigitization("Seul un lot validé peut être archivé.")
    documents = list(lot.documents.select_for_update().order_by("pk"))
    if not documents:
        raise ConflitDigitization("Un lot sans document ne peut pas être archivé.")
    if any(
        document.statut
        not in {Document.Statut.VALIDE, Document.Statut.ARCHIVE}
        for document in documents
    ):
        non_valides = [
            f"{document.reference} ({document.get_statut_display()})"
            for document in documents
            if document.statut
            not in {Document.Statut.VALIDE, Document.Statut.ARCHIVE}
        ]
        raise ConflitDigitization(
            "Archivage refusé : les documents suivants ne sont pas validés : "
            + ", ".join(non_valides)
        )
    from .serializers import ArchivageLotSerializer

    serializer = ArchivageLotSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    affectations = {
        item["document"].pk: item for item in serializer.validated_data["documents"]
    }
    if set(affectations) != {document.pk for document in documents}:
        raise ValidationError(
            {
                "documents": [
                    "Une affectation de dossier et d'emplacement est requise pour chaque document du lot."
                ]
            }
        )
    dossiers_autorises = dossiers_visibles(request.user)
    affectations_invisibles = [
        item["dossier"].pk
        for item in affectations.values()
        if item["dossier"].pk not in dossiers_autorises
    ]
    if affectations_invisibles:
        raise NotFound("Un des dossiers sélectionnés est introuvable.")
    types_sans_regle = {
        document.type_document_id
        for document in documents
        if not RegleConservation.objects.filter(
            type_document_id=document.type_document_id
        ).exists()
    }
    if types_sans_regle:
        raise ValidationError(
            {
                "documents": [
                    "Une règle de conservation doit être définie pour chaque type de document avant l'archivage."
                ]
            }
        )
    nb = 0
    for document in documents:
        affectation = affectations[document.pk]
        if document.statut == Document.Statut.ARCHIVE:
            if (
                document.dossier_id != affectation["dossier"].pk
                or document.emplacement_id != affectation["emplacement"].pk
            ):
                raise ConflitDigitization(
                    f"Le classement de {document.reference} diffère de son archivage existant."
                )
            continue
        document.dossier = affectation["dossier"]
        document.emplacement = affectation["emplacement"]
        document.statut = Document.Statut.ARCHIVE
        document.save(update_fields=["statut", "dossier", "emplacement"])
        journaliser_action(
            request,
            JournalAudit.Action.VALIDATION,
            "Document",
            document,
            {
                "evenement": "archivage",
                "ancien_statut": Document.Statut.VALIDE,
                "nouveau_statut": Document.Statut.ARCHIVE,
                "lot_id": lot.pk,
                "dossier_id": document.dossier_id,
                "emplacement_id": document.emplacement_id,
            },
        )
        nb += 1
    journaliser_action(
        request,
        JournalAudit.Action.VALIDATION,
        "LotNumerisation",
        lot,
        {"evenement": "archivage_lot", "nb_documents_archives": nb},
    )
    return nb


@transaction.atomic
def creer_controle(serializer, lot, utilisateur, request):
    if lot.statut != LotNumerisation.Statut.EN_CONTROLE:
        raise ConflitDigitization(
            "Le lot doit être en contrôle qualité avant la décision."
        )
    if lot.operateur_id == utilisateur.pk:
        raise ValidationError(
            {"lot": ["L’opérateur ne peut pas contrôler son propre lot."]}
        )
    if serializer.validated_data["taille_echantillon"] > lot.documents.count():
        raise ValidationError(
            {
                "taille_echantillon": [
                    "La taille de l'échantillon ne peut pas dépasser le nombre de documents du lot."
                ]
            }
        )
    controle = serializer.save(lot=lot, controleur=utilisateur)
    if controle.decision == ControleQualite.Decision.CONFORME:
        lot.statut = LotNumerisation.Statut.VALIDE
        action_lot = JournalAudit.Action.VALIDATION
        lot.documents.all().update(statut=Document.Statut.VALIDE)
    elif controle.decision == ControleQualite.Decision.A_REPRENDRE:
        lot.statut = LotNumerisation.Statut.A_REPRENDRE
        action_lot = JournalAudit.Action.MODIFICATION
        lot.documents.all().update(statut=Document.Statut.EN_INDEXATION)
    else:
        lot.statut = LotNumerisation.Statut.REJETE
        action_lot = JournalAudit.Action.VALIDATION
        lot.documents.all().update(statut=Document.Statut.REJETE)
    lot.save(update_fields=["statut"])
    journaliser_action(
        request,
        JournalAudit.Action.CREATION,
        "ControleQualite",
        controle,
        {
            "lot_id": lot.pk,
            "decision": controle.decision,
        },
    )
    journaliser_action(
        request,
        action_lot,
        "LotNumerisation",
        lot,
        {
            "ancien_statut": LotNumerisation.Statut.EN_CONTROLE,
            "nouveau_statut": lot.statut,
            "decision": controle.decision,
        },
    )
    return controle


def taches_ocr_visibles(utilisateur):
    documents = documents_visibles(utilisateur).values_list("pk", flat=True)
    return TacheOCR.objects.filter(document_id__in=documents).select_related(
        "document"
    )


def document_ocr_visible(utilisateur, document_id):
    try:
        return documents_visibles(utilisateur).get(pk=document_id)
    except Document.DoesNotExist as exc:
        raise NotFound("Document introuvable.") from exc


@transaction.atomic
def creer_tache_ocr(serializer, utilisateur, request):
    document = serializer.validated_data["document"]
    document_ocr_visible(utilisateur, document.pk)
    tache = serializer.save()
    journaliser_action(
        request,
        JournalAudit.Action.CREATION,
        "TacheOCR",
        tache,
        {
            "evenement": "ocr_en_attente",
            "document_id": document.pk,
            "langue": tache.langue,
        },
    )
    transaction.on_commit(
        lambda task_id=tache.pk: executer_ocr_arriere_plan(task_id)
    )
    return tache


@transaction.atomic
def relancer_tache_ocr(tache, request):
    if tache.statut not in {TacheOCR.Statut.TERMINEE, TacheOCR.Statut.ECHEC}:
        raise ConflitDigitization(
            "Seules les tâches terminées ou en échec peuvent être relancées."
        )
    ancien = tache.statut
    tache.relancer()
    journaliser_action(
        request,
        JournalAudit.Action.MODIFICATION,
        "TacheOCR",
        tache,
        {
            "evenement": "ocr_en_attente",
            "ancien_statut": ancien,
            "document_id": tache.document_id,
        },
    )
    transaction.on_commit(
        lambda task_id=tache.pk: executer_ocr_arriere_plan(task_id)
    )
    return tache
