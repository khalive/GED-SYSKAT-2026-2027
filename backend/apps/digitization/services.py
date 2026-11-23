from django.db import transaction
from django.db.models import Count
from rest_framework.exceptions import APIException, NotFound, ValidationError

from apps.accounts.models import JournalAudit
from apps.documents.models import Document
from apps.documents.services import documents_visibles, journaliser_action
from .models import ControleQualite, LotNumerisation, TacheOCR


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
    if utilisateur.is_superuser or peut_controler:
        return queryset
    return queryset.filter(operateur=utilisateur)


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
def changer_statut_lot(lot, nouveau_statut, request):
    transitions = {
        LotNumerisation.Statut.CREE: LotNumerisation.Statut.EN_COURS,
        LotNumerisation.Statut.EN_COURS: LotNumerisation.Statut.EN_CONTROLE,
    }
    if transitions.get(lot.statut) != nouveau_statut:
        raise ValidationError(
            {"statut": ["Cette transition de statut de lot n'est pas autorisée."]}
        )
    ancien = lot.statut
    lot.statut = nouveau_statut
    lot.save(update_fields=["statut"])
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
    elif controle.decision == ControleQualite.Decision.A_REPRENDRE:
        lot.statut = LotNumerisation.Statut.EN_COURS
        action_lot = JournalAudit.Action.MODIFICATION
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
    journaliser_action(
        request,
        JournalAudit.Action.MODIFICATION,
        "TacheOCR",
        tache,
        {"evenement": "relance", "ancien_statut": ancien},
    )
    return tache
