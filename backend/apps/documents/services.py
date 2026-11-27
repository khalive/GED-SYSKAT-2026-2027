from django.db.models import Q

from apps.accounts.audit import journaliser
from apps.accounts.models import JournalAudit
from .models import Classification, Document, Dossier, TypeDocument


ROLES_CONFIDENTIEL = {
    "administrateur",
    "archiviste",
    "controleur",
    "direction",
    "auditeur",
}


def types_visibles(utilisateur):
    if utilisateur.is_superuser:
        return TypeDocument.objects.all()
    roles = utilisateur.roles.all()
    queryset = TypeDocument.objects.filter(
        Q(roles_autorises__isnull=True) | Q(roles_autorises__in=roles)
    ).distinct()
    if not utilisateur.roles.filter(code__in=ROLES_CONFIDENTIEL).exists():
        queryset = queryset.filter(confidentiel=False)
    if utilisateur.type_utilisateur in {"ancien_etudiant", "externe"}:
        queryset = queryset.none()
    return queryset


def dossier_visible(dossier, role_ids):
    """Vérifie les restrictions du dossier et de tous ses ancêtres."""
    courant = dossier
    while courant is not None:
        autorises = set(courant.roles_autorises.values_list("id", flat=True))
        if autorises and role_ids.isdisjoint(autorises):
            return False
        courant = courant.parent
    return True


def dossiers_visibles(utilisateur):
    """Construit les dossiers visibles à partir de leurs restrictions héritées."""
    role_ids = set(utilisateur.roles.values_list("id", flat=True))
    privilegie = utilisateur.is_superuser or utilisateur.roles.filter(
        code__in=ROLES_CONFIDENTIEL
    ).exists()
    lignes = list(
        Dossier.objects.values_list("id", "parent_id", "classification").order_by("id")
    )
    relations = {}
    for dossier_id, role_id in Dossier.roles_autorises.through.objects.values_list(
        "dossier_id", "role_id"
    ):
        relations.setdefault(dossier_id, set()).add(role_id)
    parents = {dossier_id: parent_id for dossier_id, parent_id, _ in lignes}
    classifications = {
        dossier_id: classification
        for dossier_id, _, classification in lignes
    }
    visibles = set()
    for dossier_id, _, _ in lignes:
        courant = dossier_id
        autorise = True
        while courant is not None:
            roles_dossier = relations.get(courant, set())
            if roles_dossier and role_ids.isdisjoint(roles_dossier):
                autorise = False
                break
            if (
                classifications[courant] == Classification.CONFIDENTIEL
                and not privilegie
            ):
                autorise = False
                break
            courant = parents.get(courant)
        if autorise:
            visibles.add(dossier_id)
    return visibles


def classification_visible(classification, utilisateur):
    if classification == Classification.CONFIDENTIEL:
        return utilisateur.is_superuser or utilisateur.roles.filter(
            code__in=ROLES_CONFIDENTIEL
        ).exists()
    return utilisateur.type_utilisateur not in {"ancien_etudiant", "externe"}


def documents_visibles(utilisateur):
    role_ids = set(utilisateur.roles.values_list("id", flat=True))
    queryset = (
        Document.objects.select_related("type_document", "dossier", "cree_par", "lot")
        .prefetch_related("type_document__roles_autorises")
        .order_by("-date_creation")
    )
    if utilisateur.is_superuser:
        return queryset
    queryset = queryset.filter(
        Q(type_document__roles_autorises__isnull=True)
        | Q(type_document__roles_autorises__in=role_ids)
    )
    queryset = queryset.filter(
        Q(dossier__isnull=True) | Q(dossier_id__in=dossiers_visibles(utilisateur))
    )
    if not utilisateur.roles.filter(code__in=ROLES_CONFIDENTIEL).exists():
        queryset = queryset.exclude(classification=Classification.CONFIDENTIEL)
        queryset = queryset.exclude(type_document__confidentiel=True)
    if utilisateur.type_utilisateur in {"ancien_etudiant", "externe"}:
        queryset = queryset.none()
    if (
        utilisateur.roles.filter(code="archiviste").exists()
        and not utilisateur.roles.filter(code__in={"administrateur", "super_administrateur"}).exists()
        and not utilisateur.is_superuser
    ):
        queryset = queryset.filter(
            lot__isnull=False,
            lot__statut="valide",
        )
    return queryset.distinct()


def journaliser_action(request, action, entite, cible, details=None):
    return journaliser(
        request,
        action,
        utilisateur=request.user,
        entite=entite,
        id_cible=getattr(cible, "pk", cible),
        details=details,
    )


def journaliser_creation(request, entite, cible, details=None):
    return journaliser_action(
        request, JournalAudit.Action.CREATION, entite, cible, details
    )


def journaliser_modification(request, entite, cible, details=None):
    return journaliser_action(
        request, JournalAudit.Action.MODIFICATION, entite, cible, details
    )


def journaliser_suppression(request, entite, cible, details=None):
    return journaliser_action(
        request, JournalAudit.Action.SUPPRESSION, entite, cible, details
    )
