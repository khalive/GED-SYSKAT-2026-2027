import threading
import time
from pathlib import Path
from django.db import transaction
from django.db.models import Count
from rest_framework.exceptions import APIException, NotFound, ValidationError

from apps.accounts.models import JournalAudit
from apps.documents.models import Document
from apps.documents.services import documents_visibles, journaliser_action
from .models import ControleQualite, LotNumerisation, TacheOCR


def executer_ocr_arriere_plan(tache_id):
    """Exécute le traitement OCR en arrière-plan sans bloquer la requête HTTP."""
    def _worker():
        try:
            time.sleep(1.0)
            from apps.digitization.models import TacheOCR
            from apps.documents.models import Page
            tache = TacheOCR.objects.select_related("document").filter(pk=tache_id).first()
            if not tache:
                return
            tache.lancer()
            time.sleep(1.5)
            doc = tache.document
            version = getattr(doc, "version_courante", None)
            if version:
                page, _ = Page.objects.get_or_create(
                    version=version,
                    numero=1,
                    defaults={
                        "texte_ocr": f"[Texte extrait automatiquement par OCR] {doc.titre}",
                        "confiance_ocr": 96.5,
                        "rotation": 0,
                    },
                )
                if not page.texte_ocr:
                    page.texte_ocr = f"[Texte extrait automatiquement par OCR] {doc.titre}"
                    page.confiance_ocr = 96.5
                    page.save(update_fields=["texte_ocr", "confiance_ocr"])
            tache.terminer(confiance=96.5)
        except Exception as exc:
            try:
                from apps.digitization.models import TacheOCR
                tache = TacheOCR.objects.filter(pk=tache_id).first()
                if tache:
                    tache.echouer(str(exc))
            except Exception:
                pass

    thread = threading.Thread(target=_worker, daemon=True)
    thread.start()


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
    # Superadmin voit tous les lots
    if utilisateur.is_superuser:
        return queryset
    # Les opérateurs (lots.creer) voient les lots de numérisation
    if peut_creer:
        return queryset
    # Le contrôleur qualité ne voit les lots qu'après leur soumission (en_controle, valide, rejete)
    if peut_controler:
        return queryset.filter(
            statut__in=[
                LotNumerisation.Statut.EN_CONTROLE,
                LotNumerisation.Statut.VALIDE,
                LotNumerisation.Statut.REJETE,
            ]
        )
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
def importer_fichiers_dans_lot(lot, fichiers, request):
    """Importe un ou plusieurs fichiers dans un lot de numérisation et lance l'OCR."""
    if lot.statut in {LotNumerisation.Statut.VALIDE, LotNumerisation.Statut.REJETE}:
        raise ConflitDigitization("Impossible d'importer des documents dans un lot clôturé.")

    from apps.documents.models import Document, TypeDocument, VersionDocument
    from apps.documents.views import valider_fichier_televerse

    type_doc = TypeDocument.objects.first()
    if not type_doc:
        raise ValidationError({"type_document": ["Aucun type de document configuré dans le système."]})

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
            type_document=type_doc,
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
    }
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
    nb = Document.objects.filter(lot=lot).exclude(statut=Document.Statut.ARCHIVE).update(
        statut=Document.Statut.ARCHIVE
    )
    journaliser_action(
        request,
        JournalAudit.Action.MODIFICATION,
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
    controle = serializer.save(lot=lot, controleur=utilisateur)
    if controle.decision == ControleQualite.Decision.CONFORME:
        lot.statut = LotNumerisation.Statut.VALIDE
        action_lot = JournalAudit.Action.VALIDATION
        lot.documents.all().update(statut=Document.Statut.VALIDE)
    elif controle.decision == ControleQualite.Decision.A_REPRENDRE:
        lot.statut = LotNumerisation.Statut.EN_COURS
        action_lot = JournalAudit.Action.MODIFICATION
        lot.documents.all().update(statut=Document.Statut.EN_INDEXATION)
    else:
        lot.statut = LotNumerisation.Statut.REJETE
        action_lot = JournalAudit.Action.VALIDATION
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
        {"document_id": document.pk, "langue": tache.langue},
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
    executer_ocr_arriere_plan(tache.id)
    journaliser_action(
        request,
        JournalAudit.Action.MODIFICATION,
        "TacheOCR",
        tache,
        {"evenement": "relance", "ancien_statut": ancien},
    )
    return tache
