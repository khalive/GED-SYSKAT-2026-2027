import io
import logging

from decimal import Decimal

from django.conf import settings
from django.db import DatabaseError, transaction
from django.db.models import Max, Q
from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiExample, OpenApiParameter, OpenApiResponse, extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import APIException, NotFound, PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.audit import journaliser
from apps.accounts.models import JournalAudit
from apps.digitization.models import LotNumerisation
from apps.documents.models import Document
from apps.documents.services import documents_visibles

from .models import (
    DemandeDuplicata,
    DocumentGenere,
    EtapeWorkflow,
    Paiement,
    PieceJustificative,
)
from .notifications import notifier_role, notifier_utilisateur
from .payments import obtenir_fournisseur_paiement
from .serializers import (
    DemandeDuplicataCreateSerializer,
    DemandeDuplicataDeposerSerializer,
    DemandeDuplicataSerializer,
    DocumentGenereCreateSerializer,
    DocumentGenereSerializer,
    EtapeWorkflowCreateSerializer,
    EtapeWorkflowSerializer,
    PaiementBankilyInitSerializer,
    PaiementCreateSerializer,
    PaiementInitiationSerializer,
    PaiementRefusSerializer,
    PaiementSerializer,
    PaiementSimulationSerializer,
    PieceJustificativeCreateSerializer,
    PieceJustificativeSerializer,
)
from .services.bankily_provider import (
    initier_paiement_bankily,
    montant_officiel_demande,
    verifier_signature_bankily,
)
from .services.pdf_officiel import construire_pdf_officiel, est_pdf_valide_bytes

logger = logging.getLogger(__name__)


class ArchiveIndisponible(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = "Le système d'archivage est temporairement indisponible."
    default_code = "archive_indisponible"


class ConflitEtat(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "L'état actuel de la ressource ne permet pas cette opération."
    default_code = "conflit_etat"


def _paiement_demande_valide(demande):
    try:
        return demande.paiement.verifier()
    except Paiement.DoesNotExist:
        return False


def _original_demande_archive_valide(demande):
    if not demande.document_original_id:
        return False
    original = (
        Document.objects.select_related("lot")
        .filter(pk=demande.document_original_id)
        .first()
    )
    return bool(
        original
        and original.statut == Document.Statut.ARCHIVE
        and (
            not original.lot_id
            or original.lot.statut == LotNumerisation.Statut.VALIDE
        )
    )


_MOTS_CLES_ARCHIVE = {
    DemandeDuplicata.TypeDemande.DUPLICATA_DIPLOME: ("diplome", "diplôme"),
    DemandeDuplicata.TypeDemande.RELEVE_NOTES: ("releve", "relevé", "notes"),
    DemandeDuplicata.TypeDemande.ATTESTATION_SCOLARITE: ("attestation", "scolarite", "scolarité"),
    DemandeDuplicata.TypeDemande.ATTESTATION_REUSSITE: ("attestation", "reussite", "réussite"),
}


def _chercher_original_archive(demande, utilisateur):
    mots_cles = _MOTS_CLES_ARCHIVE.get(demande.type_demande)
    par_dossier = documents_visibles(utilisateur).filter(
        dossier__matricule=demande.demandeur.matricule
    )
    if mots_cles:
        filtre_type = Q()
        for mot in mots_cles:
            filtre_type |= (
                Q(type_document__code__icontains=mot)
                | Q(type_document__libelle__icontains=mot)
                | Q(titre__icontains=mot)
            )
        par_dossier = par_dossier.filter(filtre_type)
    archives_valides = par_dossier.filter(statut=Document.Statut.ARCHIVE).filter(
        Q(lot__isnull=True) | Q(lot__statut=LotNumerisation.Statut.VALIDE)
    )
    candidats = list(archives_valides.select_related("lot").order_by("pk")[:2])
    if len(candidats) == 1:
        return DemandeDuplicata.VerificationArchive.TROUVEE, candidats[0]
    if len(candidats) > 1:
        return DemandeDuplicata.VerificationArchive.AMBIGUE, None
    if par_dossier.exists():
        return DemandeDuplicata.VerificationArchive.ARCHIVE_NON_VALIDEE, None
    return DemandeDuplicata.VerificationArchive.INTROUVABLE, None


class PermissionWorkflow(BasePermission):
    """Les actions exposées au client déterminent les permissions métier requises."""

    def has_permission(self, request, view):
        utilisateur = request.user
        if not utilisateur or not utilisateur.is_authenticated:
            return False
        codes = getattr(view, "permission_codes", {}).get(
            getattr(view, "action", ""), ()
        )
        return any(utilisateur.a_permission(code) for code in codes)


LECTURE_DEMANDES = (
    "demandes.creer",
    "demandes.suivre",
    "dossiers_etudiants.consulter",
    "duplicata.verifier",
    "demandes.valider",
    "paiements.verifier",
    "documents.generer",
)


class DemandeDuplicataViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    viewsets.GenericViewSet,
):
    queryset = DemandeDuplicata.objects.none()
    permission_codes = {
        "list": LECTURE_DEMANDES,
        "retrieve": LECTURE_DEMANDES,
        "create": ("demandes.creer",),
        "deposer": ("demandes.creer",),
        "soumettre": ("demandes.creer",),
        "annuler": ("demandes.creer",),
        "verifier": ("duplicata.verifier",),
        "demander_paiement": ("duplicata.verifier",),
        "demarrer_validation": ("paiements.verifier",),
        "accepter": ("demandes.valider",),
        "rejeter": ("demandes.valider", "duplicata.verifier"),
        "demander_complement": ("demandes.valider", "duplicata.verifier"),
        "lier_original": ("duplicata.verifier",),
        "livrer": ("documents.generer",),
    }

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return DemandeDuplicata.objects.none()
        utilisateur = self.request.user
        base = DemandeDuplicata.objects.select_related(
            "demandeur__utilisateur", "document_original"
        ).prefetch_related("pieces", "etapes", "paiement", "document_genere")
        if (
            utilisateur.is_authenticated
            and utilisateur.type_utilisateur == "ancien_etudiant"
            and any(
                utilisateur.a_permission(code)
                for code in ("demandes.creer", "demandes.suivre")
            )
        ):
            return base.filter(demandeur__utilisateur=utilisateur)
        if any(utilisateur.a_permission(code) for code in LECTURE_DEMANDES[2:]):
            return base
        return base.none()

    def get_serializer_class(self):
        if self.action == "create":
            return DemandeDuplicataCreateSerializer
        if self.action == "deposer":
            return DemandeDuplicataDeposerSerializer
        return DemandeDuplicataSerializer

    def perform_create(self, serializer):
        demande = serializer.save()
        journaliser(
            self.request, JournalAudit.Action.CREATION,
            utilisateur=self.request.user, entite="DemandeDuplicata",
            id_cible=demande.pk,
        )

    @action(
        detail=False,
        methods=["post"],
        parser_classes=[MultiPartParser, FormParser],
        url_path="deposer",
    )
    @transaction.atomic
    def deposer(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        demande = serializer.save()
        journaliser(
            request,
            JournalAudit.Action.CREATION,
            utilisateur=request.user,
            entite="DemandeDuplicata",
            id_cible=demande.pk,
            details={"evenement": "demande_soumise_avec_pieces"},
        )
        for piece in demande.pieces.all():
            journaliser(
                request,
                JournalAudit.Action.CREATION,
                utilisateur=request.user,
                entite="PieceJustificative",
                id_cible=piece.pk,
            )
        notifier_role(
            "scolarite",
            f"Nouvelle demande soumise : {demande.numero_demande}",
            f"La demande {demande.numero_demande} et ses pièces sont prêtes pour vérification dans l'Espace Scolarité.",
            expediteur=request.user,
        )
        return Response(
            DemandeDuplicataSerializer(demande, context=self.get_serializer_context()).data,
            status=status.HTTP_201_CREATED,
        )

    def _exiger_demandeur(self, demande):
        if demande.demandeur.utilisateur_id != self.request.user.pk:
            raise PermissionDenied("Cette demande ne vous appartient pas.")

    def _transition(self, demande, statut_actuel, nouveau_statut, evenement):
        if demande.statut != statut_actuel:
            raise ValidationError(
                {"statut": f"Transition impossible depuis le statut « {demande.statut} »."}
            )
        demande.statut = nouveau_statut
        demande.save(update_fields=("statut",))
        journaliser(
            self.request, JournalAudit.Action.MODIFICATION,
            utilisateur=self.request.user, entite="DemandeDuplicata",
            id_cible=demande.pk, details={"evenement": evenement},
        )
        return Response(DemandeDuplicataSerializer(demande).data)

    @action(detail=True, methods=["post"])
    def soumettre(self, request, pk=None):
        demande = self.get_object()
        self._exiger_demandeur(demande)
        if demande.type_demande == DemandeDuplicata.TypeDemande.DUPLICATA_DIPLOME:
            types_pieces = set(demande.pieces.values_list("type_piece", flat=True))
            pieces_requises = {
                PieceJustificative.TypePiece.CNI,
                PieceJustificative.TypePiece.DECLARATION_PERTE,
            }
            manquantes = pieces_requises - types_pieces
            if manquantes:
                raise ValidationError(
                    {
                        "pieces": (
                            "La CNI et la déclaration de perte sont obligatoires "
                            "pour soumettre une demande de duplicata."
                        )
                    }
                )
        try:
            demande.soumettre()
        except ValueError as exc:
            raise ValidationError({"statut": str(exc)}) from exc
        journaliser(
            request, JournalAudit.Action.MODIFICATION,
            entite="DemandeDuplicata", id_cible=demande.pk,
            details={"evenement": "demande_soumise"},
        )
        notifier_role(
            "scolarite",
            f"Nouvelle demande soumise : {demande.numero_demande}",
            f"La demande {demande.numero_demande} est prête pour vérification dans l'Espace Scolarité.",
            expediteur=request.user,
        )
        return Response(DemandeDuplicataSerializer(demande).data)

    @action(detail=True, methods=["post"])
    def annuler(self, request, pk=None):
        demande = self.get_object()
        self._exiger_demandeur(demande)
        return self._transition(
            demande,
            DemandeDuplicata.Statut.BROUILLON,
            DemandeDuplicata.Statut.ANNULEE,
            "demande_annulee",
        )

    @action(detail=True, methods=["post"])
    def verifier(self, request, pk=None):
        demande = self.get_object()
        if demande.statut == DemandeDuplicata.Statut.SOUMISE:
            self._transition(
                demande,
                DemandeDuplicata.Statut.SOUMISE,
                DemandeDuplicata.Statut.EN_VERIFICATION,
                "demande_en_verification",
            )
        elif demande.statut != DemandeDuplicata.Statut.EN_VERIFICATION:
            raise ValidationError(
                {"statut": "Seule une demande soumise peut être vérifiée."}
            )
        notifier_utilisateur(
            demande.demandeur.utilisateur,
            f"Vérification en cours : {demande.numero_demande}",
            f"Votre demande {demande.numero_demande} est en cours de vérification par la Scolarité.",
            expediteur=request.user,
        )

        try:
            resultat, original = _chercher_original_archive(demande, request.user)
        except DatabaseError as exc:
            logger.exception(
                "Échec de la vérification d'archive pour la demande %s",
                demande.pk,
            )
            resultat = DemandeDuplicata.VerificationArchive.ERREUR
            demande.verification_archive = resultat
            demande.date_verification_archive = timezone.now()
            demande.save(
                update_fields=("verification_archive", "date_verification_archive")
            )
            journaliser(
                request,
                JournalAudit.Action.MODIFICATION,
                entite="DemandeDuplicata",
                id_cible=demande.pk,
                details={"evenement": "verification_archive_erreur"},
            )
            notifier_utilisateur(
                demande.demandeur.utilisateur,
                f"Vérification différée : {demande.numero_demande}",
                "La connexion au système d'archivage est temporairement indisponible. "
                "Votre demande n'a pas été transmise au service Financier.",
                expediteur=request.user,
            )
            raise ArchiveIndisponible() from exc

        demande.verification_archive = resultat
        demande.date_verification_archive = timezone.now()
        if original is not None:
            demande.document_original = original
            demande.save(
                update_fields=(
                    "document_original",
                    "verification_archive",
                    "date_verification_archive",
                )
            )
        else:
            demande.save(
                update_fields=("verification_archive", "date_verification_archive")
            )
        journaliser(
            request,
            JournalAudit.Action.VALIDATION,
            entite="DemandeDuplicata",
            id_cible=demande.pk,
            details={
                "evenement": "verification_archive",
                "resultat": resultat,
                "document_id": original.pk if original else None,
            },
        )
        messages = {
            DemandeDuplicata.VerificationArchive.TROUVEE:
                "Le document demandé a été retrouvé dans les archives. Votre dossier poursuit son traitement.",
            DemandeDuplicata.VerificationArchive.INTROUVABLE:
                "Le document demandé n'a pas été retrouvé dans les archives. Votre demande n'a pas été transmise au service Financier. Veuillez contacter la Scolarité pour connaître la suite à donner.",
            DemandeDuplicata.VerificationArchive.ARCHIVE_NON_VALIDEE:
                "Un document correspondant existe, mais son archivage n'est pas encore validé. Aucun paiement ne peut être demandé pour le moment.",
            DemandeDuplicata.VerificationArchive.AMBIGUE:
                "Plusieurs documents correspondent à votre dossier. La Scolarité doit confirmer le document avant toute demande de paiement.",
        }
        notifier_utilisateur(
            demande.demandeur.utilisateur,
            f"Résultat de la vérification d'archive : {demande.numero_demande}",
            messages[resultat],
            expediteur=request.user,
        )
        return Response(DemandeDuplicataSerializer(demande).data)

    @action(detail=True, methods=["post"], url_path="lier-original")
    @transaction.atomic
    def lier_original(self, request, pk=None):
        demande = self.get_object()
        if demande.statut != DemandeDuplicata.Statut.EN_VERIFICATION:
            raise ValidationError(
                {"statut": "L'original ne peut être rattaché qu'en vérification."}
            )
        reference = request.data.get("reference", "")
        if not isinstance(reference, str) or not reference.strip():
            raise ValidationError({"reference": "La référence du diplôme est obligatoire."})
        original = (
            documents_visibles(request.user)
            .filter(reference=reference.strip())
            .first()
        )
        if original is not None:
            original = Document.objects.select_for_update().get(pk=original.pk)
        if original is None or original.statut != Document.Statut.ARCHIVE:
            raise ValidationError(
                {"reference": "Diplôme introuvable dans une archive validée."}
            )
        if original.lot_id and original.lot.statut != LotNumerisation.Statut.VALIDE:
            raise ValidationError(
                {"reference": "Le lot de numérisation du diplôme n'est pas validé."}
            )
        demande.document_original = original
        demande.verification_archive = DemandeDuplicata.VerificationArchive.TROUVEE
        demande.date_verification_archive = timezone.now()
        demande.save(
            update_fields=(
                "document_original",
                "verification_archive",
                "date_verification_archive",
            )
        )
        journaliser(
            request,
            JournalAudit.Action.MODIFICATION,
            entite="DemandeDuplicata",
            id_cible=demande.pk,
            details={
                "evenement": "original_archive_rattache",
                "document_id": original.pk,
                "reference": original.reference,
            },
        )
        notifier_utilisateur(
            demande.demandeur.utilisateur,
            f"Diplôme original retrouvé : {demande.numero_demande}",
            f"Le diplôme {original.reference} a été retrouvé dans les archives. La demande poursuit son traitement.",
            expediteur=request.user,
        )
        return Response(DemandeDuplicataSerializer(demande).data)

    @action(detail=True, methods=["post"], url_path="demander-paiement")
    @transaction.atomic
    def demander_paiement(self, request, pk=None):
        demande = self.get_object()
        if demande.statut != DemandeDuplicata.Statut.EN_VERIFICATION:
            raise ValidationError(
                {"statut": "Le paiement ne peut être demandé qu'après la vérification."}
            )
        if demande.pieces.filter(verifiee=False).exists():
            raise ValidationError(
                {"pieces": "Toutes les pièces déposées doivent être vérifiées."}
            )
        original = demande.document_original
        if original is None:
            raise ValidationError(
                {"document_original": "Retrouvez et rattachez le document archivé avant de demander le paiement."}
            )
        original = Document.objects.select_for_update().get(pk=original.pk)
        if original.statut != Document.Statut.ARCHIVE:
            raise ValidationError(
                {"document_original": "Le document doit rester dans une archive validée avant le paiement."}
            )
        if (
            original.lot_id
            and original.lot.statut != LotNumerisation.Statut.VALIDE
        ):
            raise ValidationError(
                {"document_original": "Le lot de numérisation du document doit être validé avant le paiement."}
            )
        res = self._transition(
            demande,
            DemandeDuplicata.Statut.EN_VERIFICATION,
            DemandeDuplicata.Statut.PAIEMENT_EN_ATTENTE,
            "paiement_demande",
        )
        notifier_utilisateur(
            demande.demandeur.utilisateur,
            f"Paiement requis : {demande.numero_demande}",
            f"Votre demande {demande.numero_demande} est vérifiée. Veuillez procéder au règlement.",
            expediteur=request.user,
        )
        notifier_role(
            "financier",
            f"Paiement attendu : {demande.numero_demande}",
            f"La demande {demande.numero_demande} attend un paiement (Espace Financier).",
            expediteur=request.user,
        )
        return res

    @action(detail=True, methods=["post"], url_path="demarrer-validation")
    def demarrer_validation(self, request, pk=None):
        demande = self.get_object()
        try:
            paiement = demande.paiement
        except Paiement.DoesNotExist as exc:
            raise ValidationError(
                {"paiement": "Aucun paiement soumis pour cette demande."}
            ) from exc
        if not paiement.verifier():
            raise ValidationError(
                {"paiement": "Le paiement doit être vérifié avant validation."}
            )
        if demande.etapes.filter(statut=EtapeWorkflow.Statut.REJETEE).exists():
            raise ValidationError(
                {"etapes": "Une étape rejetée empêche la poursuite de la demande."}
            )
        if demande.etapes.filter(statut=EtapeWorkflow.Statut.EN_ATTENTE).exists():
            raise ValidationError(
                {"etapes": "Toutes les étapes du workflow doivent être traitées."}
            )
        res = self._transition(
            demande,
            DemandeDuplicata.Statut.PAIEMENT_EN_ATTENTE,
            DemandeDuplicata.Statut.EN_VALIDATION,
            "demande_en_validation",
        )
        notifier_role(
            "direction",
            f"Demande à valider : {demande.numero_demande}",
            f"Le paiement est confirmé. La demande {demande.numero_demande} attend la décision de la Direction.",
            expediteur=request.user,
        )
        return res

    @action(detail=True, methods=["post"])
    def accepter(self, request, pk=None):
        demande = self.get_object()
        if demande.statut != DemandeDuplicata.Statut.EN_VALIDATION:
            raise ValidationError(
                {"statut": "Seule une demande en validation peut être acceptée."}
            )
        if not _paiement_demande_valide(demande):
            raise ValidationError(
                {"paiement": "Un paiement validé est requis avant l'acceptation."}
            )
        if not _original_demande_archive_valide(demande):
            raise ValidationError(
                {"document_original": "Le diplôme doit rester dans une archive validée."}
            )
        res = self._transition(
            demande,
            DemandeDuplicata.Statut.EN_VALIDATION,
            DemandeDuplicata.Statut.ACCEPTEE,
            "demande_acceptee",
        )
        notifier_utilisateur(
            demande.demandeur.utilisateur,
            f"Demande acceptée : {demande.numero_demande}",
            f"Votre demande {demande.numero_demande} a été acceptée par la Direction.",
            expediteur=request.user,
        )
        notifier_role(
            "scolarite",
            f"Document à générer : {demande.numero_demande}",
            f"La demande {demande.numero_demande} est acceptée. Vous pouvez générer le document officiel.",
            expediteur=request.user,
        )
        return res

    @action(detail=True, methods=["post"])
    def rejeter(self, request, pk=None):
        demande = self.get_object()
        if demande.statut == DemandeDuplicata.Statut.EN_VERIFICATION:
            if not request.user.a_permission("duplicata.verifier"):
                raise PermissionDenied(
                    "La Scolarité doit être autorisée à rejeter une demande en vérification."
                )
        elif not request.user.a_permission("demandes.valider"):
            raise PermissionDenied(
                "La permission de validation des demandes est requise."
            )
        if demande.statut not in (
            DemandeDuplicata.Statut.EN_VERIFICATION,
            DemandeDuplicata.Statut.PAIEMENT_EN_ATTENTE,
            DemandeDuplicata.Statut.EN_VALIDATION,
        ):
            raise ValidationError(
                {"statut": "Cette demande ne peut pas être rejetée à ce stade."}
            )
        motif = request.data.get("motif", "")
        if not isinstance(motif, str) or not motif.strip():
            raise ValidationError({"motif": "Un motif de rejet est obligatoire."})
        motif = motif.strip()
        demande.statut = DemandeDuplicata.Statut.REJETEE
        demande.motif = f"{demande.motif}\n\nRejet : {motif}".strip()
        demande.save(update_fields=("statut", "motif"))
        journaliser(
            request, JournalAudit.Action.MODIFICATION,
            entite="DemandeDuplicata", id_cible=demande.pk,
            details={"evenement": "demande_rejetee"},
        )
        notifier_utilisateur(
            demande.demandeur.utilisateur,
            f"Demande rejetée : {demande.numero_demande}",
            f"Votre demande {demande.numero_demande} a été rejetée. Motif : {motif}",
            expediteur=request.user,
        )
        notifier_role(
            "scolarite",
            f"Demande rejetée : {demande.numero_demande}",
            f"La demande {demande.numero_demande} a été rejetée ({motif}).",
            expediteur=request.user,
        )
        return Response(DemandeDuplicataSerializer(demande).data)

    @action(detail=True, methods=["post"], url_path="demander-complement")
    def demander_complement(self, request, pk=None):
        demande = self.get_object()
        if demande.statut not in (
            DemandeDuplicata.Statut.SOUMISE,
            DemandeDuplicata.Statut.EN_VERIFICATION,
            DemandeDuplicata.Statut.EN_VALIDATION,
        ):
            raise ValidationError(
                {"statut": "Un complément d'information ne peut pas être demandé à ce stade."}
            )
        motif = request.data.get("motif", "")
        if not isinstance(motif, str) or not motif.strip():
            raise ValidationError({"motif": "Un motif de complément est obligatoire."})
        motif = motif.strip()
        demande.statut = DemandeDuplicata.Statut.COMPLEMENT_REQUIS
        demande.motif = f"{demande.motif}\n\nComplément demandé : {motif}".strip()
        demande.save(update_fields=("statut", "motif"))
        journaliser(
            request, JournalAudit.Action.MODIFICATION,
            entite="DemandeDuplicata", id_cible=demande.pk,
            details={"evenement": "complement_requis", "motif": motif},
        )
        notifier_utilisateur(
            demande.demandeur.utilisateur,
            f"Complément d'information requis : {demande.numero_demande}",
            f"Veuillez compléter votre demande {demande.numero_demande} : {motif}",
            expediteur=request.user,
        )
        notifier_role(
            "scolarite",
            f"Complément demandé : {demande.numero_demande}",
            f"Un complément d'information a été demandé pour {demande.numero_demande} ({motif}).",
            expediteur=request.user,
        )
        return Response(DemandeDuplicataSerializer(demande).data)

    @action(detail=True, methods=["post"])
    def livrer(self, request, pk=None):
        demande = self.get_object()
        try:
            document = demande.document_genere
        except DocumentGenere.DoesNotExist as exc:
            raise ValidationError(
                {"document_genere": "Générez le document officiel avant sa livraison."}
            ) from exc
        if not document.signe or not document.fichier:
            raise ValidationError(
                {"document_genere": "Le document doit être signé et disponible avant livraison."}
            )
        if not _paiement_demande_valide(demande):
            raise ValidationError(
                {"paiement": "Un paiement validé est requis avant la livraison."}
            )
        if not _original_demande_archive_valide(demande):
            raise ValidationError(
                {"document_original": "Le diplôme original n'est plus dans une archive validée."}
            )
        if demande.statut != DemandeDuplicata.Statut.ACCEPTEE:
            raise ValidationError(
                {"statut": "Seule une demande acceptée peut être livrée."}
            )
        demande.statut = DemandeDuplicata.Statut.LIVREE
        demande.save(update_fields=("statut",))
        journaliser(
            request, JournalAudit.Action.MODIFICATION,
            entite="DemandeDuplicata", id_cible=demande.pk,
            details={"evenement": "demande_livree"},
        )
        notifier_utilisateur(
            demande.demandeur.utilisateur,
            f"Document officiel livré : {demande.numero_demande}",
            f"Votre document officiel pour la demande {demande.numero_demande} est disponible au téléchargement.",
            expediteur=request.user,
        )
        return Response(DemandeDuplicataSerializer(demande).data)


class PieceJustificativeViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    queryset = PieceJustificative.objects.none()
    permission_codes = {
        "list": LECTURE_DEMANDES,
        "retrieve": LECTURE_DEMANDES,
        "deposer": ("demandes.creer",),
        "verifier": ("duplicata.verifier",),
    }
    parser_classes = [MultiPartParser, FormParser]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return PieceJustificative.objects.none()
        utilisateur = self.request.user
        base = PieceJustificative.objects.select_related(
            "demande__demandeur__utilisateur"
        )
        if utilisateur.type_utilisateur == "ancien_etudiant" and (
            utilisateur.a_permission("demandes.creer")
            or utilisateur.a_permission("demandes.suivre")
        ):
            return base.filter(demande__demandeur__utilisateur=utilisateur)
        if any(utilisateur.a_permission(code) for code in LECTURE_DEMANDES[2:]):
            return base
        return base.none()

    def get_serializer_class(self):
        if self.action == "deposer":
            return PieceJustificativeCreateSerializer
        return PieceJustificativeSerializer

    @action(detail=False, methods=["post"], url_path="deposer/(?P<demande_id>[^/.]+)")
    def deposer(self, request, demande_id=None):
        try:
            demande = DemandeDuplicata.objects.select_related(
                "demandeur__utilisateur"
            ).get(pk=demande_id)
        except DemandeDuplicata.DoesNotExist as exc:
            raise ValidationError({"demande": "Demande introuvable."}) from exc
        if demande.demandeur.utilisateur_id != request.user.pk:
            raise PermissionDenied("Cette demande ne vous appartient pas.")
        if demande.statut not in (
            DemandeDuplicata.Statut.BROUILLON,
            DemandeDuplicata.Statut.SOUMISE,
            DemandeDuplicata.Statut.COMPLEMENT_REQUIS,
        ):
            raise ValidationError(
                {"statut": "Les pièces ne peuvent plus être déposées à ce stade."}
            )
        serializer = PieceJustificativeCreateSerializer(
            data=request.data, context=self.get_serializer_context()
        )
        serializer.is_valid(raise_exception=True)
        piece = serializer.save(demande=demande)
        journaliser(
            request, JournalAudit.Action.CREATION,
            entite="PieceJustificative", id_cible=piece.pk,
        )
        return Response(
            PieceJustificativeSerializer(
                piece, context=self.get_serializer_context()
            ).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=["post"])
    def verifier(self, request, pk=None):
        piece = self.get_object()
        if piece.verifiee:
            raise ValidationError({"verifiee": "Cette pièce a déjà été vérifiée."})
        piece.verifiee = True
        piece.save(update_fields=("verifiee",))
        journaliser(
            request, JournalAudit.Action.VALIDATION,
            entite="PieceJustificative", id_cible=piece.pk,
        )
        if not piece.demande.pieces.filter(verifiee=False).exists():
            notifier_role(
                "scolarite",
                f"Pièces vérifiées : {piece.demande.numero_demande}",
                f"Toutes les pièces de {piece.demande.numero_demande} sont vérifiées. Vous pouvez demander le paiement.",
                expediteur=request.user,
            )
        return Response(PieceJustificativeSerializer(piece).data)


class DemandePaiementAPIView(APIView):
    """Consultation et initiation du paiement simulé pour une demande donnée."""

    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=["Workflow - Paiements"],
        summary="Détail du paiement d'une demande",
        description=(
            "Retourne le paiement associé à la demande. Rôles autorisés : ancien étudiant "
            "propriétaire, financier, scolarité, direction ou administrateur."
        ),
        parameters=[
            OpenApiParameter(
                name="pk",
                type=OpenApiTypes.INT,
                location=OpenApiParameter.PATH,
                description="Identifiant de la demande.",
            )
        ],
        responses={
            200: OpenApiResponse(
                response=PaiementSerializer,
                description="Paiement trouvé.",
                examples=[
                    OpenApiExample(
                        "Paiement en attente",
                        value={
                            "id": 12,
                            "demande": 5,
                            "demande_numero": "DEM-2026-0005",
                            "montant": "2000.00",
                            "mode": "mobile_money",
                            "statut": "en_attente",
                            "numero_recu": "REC-MOCK-2026-A1B2C3",
                            "reference_externe": "REC-MOCK-2026-A1B2C3",
                            "telephone_payeur": "",
                            "mode_simulation": True,
                            "motif_refus": "",
                        },
                    )
                ],
            ),
            403: OpenApiResponse(description="Rôle ou permission insuffisante."),
            404: OpenApiResponse(
                description="Demande ou paiement introuvable.",
                examples=[
                    OpenApiExample(
                        "Introuvable",
                        value={"detail": "Aucun paiement n'est enregistré pour cette demande."},
                    )
                ],
            ),
        },
    )
    def get(self, request, pk):
        utilisateur = request.user
        demande = DemandeDuplicata.objects.select_related("demandeur__utilisateur").filter(pk=pk).first()
        if demande is None:
            raise NotFound("Demande introuvable.")
        est_proprietaire = demande.demandeur.utilisateur_id == utilisateur.pk
        est_staff_workflow = any(
            utilisateur.a_permission(code)
            for code in (
                "paiements.verifier",
                "duplicata.verifier",
                "demandes.valider",
                "documents.generer",
                "utilisateurs.gerer",
            )
        ) or utilisateur.is_staff
        if utilisateur.type_utilisateur == "ancien_etudiant" and not est_staff_workflow:
            if not est_proprietaire:
                raise NotFound("Demande introuvable.")
        elif not (est_proprietaire or est_staff_workflow):
            raise PermissionDenied("Vous n'avez pas accès à ce paiement.")

        try:
            paiement = demande.paiement
        except Paiement.DoesNotExist as exc:
            raise NotFound("Aucun paiement n'est enregistré pour cette demande.") from exc
        return Response(PaiementSerializer(paiement).data)

    @extend_schema(
        tags=["Workflow - Paiements"],
        summary="Initier le paiement d'une demande (mode simulé)",
        description=(
            "Réservé à l'ancien étudiant propriétaire (`demandes.creer`). Calcule le montant "
            "officiel côté serveur (FRAIS_SERVICE), génère un reçu unique `REC-MOCK-AAAA-XXXXXX` "
            "et crée le paiement en statut `en_attente`."
        ),
        parameters=[
            OpenApiParameter(
                name="pk",
                type=OpenApiTypes.INT,
                location=OpenApiParameter.PATH,
                description="Identifiant de la demande en statut `paiement_en_attente`.",
            )
        ],
        request=PaiementInitiationSerializer,
        responses={
            201: OpenApiResponse(
                response=PaiementSerializer,
                description="Paiement initié en attente de vérification.",
                examples=[
                    OpenApiExample(
                        "Initiation réussie",
                        value={
                            "id": 12,
                            "demande": 5,
                            "demande_numero": "DEM-2026-0005",
                            "montant": "2000.00",
                            "mode": "mobile_money",
                            "statut": "en_attente",
                            "numero_recu": "REC-MOCK-2026-A1B2C3",
                            "mode_simulation": True,
                        },
                    )
                ],
            ),
            400: OpenApiResponse(
                description="Mode de paiement invalide.",
                examples=[OpenApiExample("Mode invalide", value={"mode": ["« carte » n'est pas un choix valide."]})],
            ),
            403: OpenApiResponse(description="Permission `demandes.creer` requise."),
            404: OpenApiResponse(description="Demande introuvable ou n'appartenant pas à l'utilisateur."),
            409: OpenApiResponse(
                description="Statut de demande invalide ou paiement déjà actif/validé.",
                examples=[
                    OpenApiExample(
                        "Conflit d'état",
                        value={"detail": "La demande n'est pas en attente de paiement."},
                    )
                ],
            ),
        },
    )
    @transaction.atomic
    def post(self, request, pk):
        if not request.user.a_permission("demandes.creer"):
            raise PermissionDenied("La permission de créer/payer une demande est requise.")

        demande = (
            DemandeDuplicata.objects.select_for_update()
            .select_related("demandeur__utilisateur")
            .filter(pk=pk)
            .first()
        )
        if demande is None or demande.demandeur.utilisateur_id != request.user.pk:
            raise NotFound("Demande introuvable.")
        if demande.statut != DemandeDuplicata.Statut.PAIEMENT_EN_ATTENTE:
            raise ConflitEtat("La demande n'est pas en attente de paiement.")

        existant = Paiement.objects.select_for_update().filter(demande=demande).first()
        if existant is not None and existant.statut in (
            Paiement.Statut.VALIDE,
            Paiement.Statut.EN_ATTENTE,
        ):
            raise ConflitEtat("Un paiement valide ou en attente existe déjà pour cette demande.")

        serializer = PaiementInitiationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        mode = serializer.validated_data["mode"]

        fournisseur = obtenir_fournisseur_paiement()
        resultat = fournisseur.initier(demande, mode)

        if existant is not None:
            existant.montant = resultat.montant
            existant.mode = resultat.mode
            existant.statut = resultat.statut
            existant.numero_recu = resultat.numero_recu
            existant.reference_externe = resultat.reference_externe
            existant.reponse_fournisseur = resultat.reponse_fournisseur
            existant.save()
            paiement = existant
        else:
            paiement = Paiement.objects.create(
                demande=demande,
                montant=resultat.montant,
                mode=resultat.mode,
                statut=resultat.statut,
                numero_recu=resultat.numero_recu,
                reference_externe=resultat.reference_externe,
                reponse_fournisseur=resultat.reponse_fournisseur,
            )

        journaliser(
            request,
            JournalAudit.Action.CREATION,
            entite="Paiement",
            id_cible=paiement.pk,
            details={
                "evenement": "paiement_initie",
                "mode": paiement.mode,
                "montant": str(paiement.montant),
                "numero_recu": paiement.numero_recu,
            },
        )
        notifier_utilisateur(
            demande.demandeur.utilisateur,
            f"Paiement initié : {demande.numero_demande}",
            f"Votre paiement de {paiement.montant} MRU (reçu {paiement.numero_recu}) est en attente de vérification.",
            expediteur=request.user,
        )
        notifier_role(
            "financier",
            f"Paiement à vérifier : {demande.numero_demande}",
            f"Un paiement de {paiement.montant} MRU (reçu {paiement.numero_recu}) attend votre vérification.",
            expediteur=request.user,
        )
        return Response(PaiementSerializer(paiement).data, status=status.HTTP_201_CREATED)


class PaiementViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    viewsets.GenericViewSet,
):
    queryset = Paiement.objects.none()
    permission_codes = {
        "list": ("paiements.verifier", "demandes.suivre", "demandes.creer"),
        "retrieve": ("paiements.verifier", "demandes.suivre", "demandes.creer"),
        "create": ("demandes.creer",),
        "confirmer": ("paiements.verifier",),
        "valider": ("paiements.verifier",),
        "refuser": ("paiements.verifier",),
        "simuler": ("demandes.creer", "paiements.verifier"),
        "initier_en_ligne": ("demandes.creer",),
        "statut": ("paiements.verifier", "demandes.suivre", "demandes.creer"),
        "simuler_sandbox": ("demandes.creer", "paiements.verifier"),
    }

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Paiement.objects.none()
        utilisateur = self.request.user
        base = Paiement.objects.select_related(
            "demande__demandeur__utilisateur"
        ).order_by("-date_creation", "-id")
        if utilisateur.a_permission("paiements.verifier"):
            qs = base
        elif utilisateur.type_utilisateur == "ancien_etudiant":
            qs = base.filter(demande__demandeur__utilisateur=utilisateur)
        else:
            return base.none()

        params = self.request.query_params
        statut = params.get("statut", "").strip()
        mode = params.get("mode", "").strip()
        date_filtre = params.get("date", "").strip()
        recherche = params.get("search", "").strip()
        if statut:
            qs = qs.filter(statut=statut)
        if mode:
            qs = qs.filter(mode=mode)
        if date_filtre:
            qs = qs.filter(date_creation__date=date_filtre)
        if recherche:
            qs = qs.filter(
                Q(numero_recu__icontains=recherche)
                | Q(reference_externe__icontains=recherche)
                | Q(demande__numero_demande__icontains=recherche)
            )
        return qs

    @extend_schema(
        tags=["Workflow - Paiements"],
        summary="Lister les paiements",
        description="Liste paginée des paiements pour le Financier (`paiements.verifier`) ou l'ancien étudiant propriétaire.",
        parameters=[
            OpenApiParameter(name="statut", type=OpenApiTypes.STR, required=False, description="Filtre par statut (en_attente, valide, refuse)."),
            OpenApiParameter(name="mode", type=OpenApiTypes.STR, required=False, description="Filtre par mode (mobile_money, virement, especes)."),
            OpenApiParameter(name="date", type=OpenApiTypes.DATE, required=False, description="Filtre par date (YYYY-MM-DD)."),
            OpenApiParameter(name="search", type=OpenApiTypes.STR, required=False, description="Recherche par numéro de reçu ou numéro de demande."),
        ],
        responses={200: PaiementSerializer(many=True), 403: OpenApiResponse(description="Accès refusé.")},
    )
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)

    @extend_schema(
        tags=["Workflow - Paiements"],
        summary="Consulter un paiement",
        description="Retourne le détail d'un paiement selon les droits du rôle.",
        responses={200: PaiementSerializer, 403: OpenApiResponse(description="Accès refusé."), 404: OpenApiResponse(description="Introuvable.")},
    )
    def retrieve(self, request, *args, **kwargs):
        return super().retrieve(request, *args, **kwargs)

    def get_serializer_class(self):
        if self.action == "create":
            return PaiementCreateSerializer
        return PaiementSerializer

    def perform_create(self, serializer):
        demande = serializer.validated_data["demande"]
        if demande.demandeur.utilisateur_id != self.request.user.pk:
            raise PermissionDenied("Cette demande ne vous appartient pas.")
        if demande.statut != DemandeDuplicata.Statut.PAIEMENT_EN_ATTENTE:
            raise ValidationError(
                {"demande": "Le paiement n'est pas attendu pour cette demande."}
            )
        if Paiement.objects.filter(demande=demande).exists():
            raise ValidationError(
                {"demande": "Un paiement est déjà associé à cette demande."}
            )
        paiement = serializer.save()
        journaliser(
            self.request, JournalAudit.Action.CREATION,
            entite="Paiement", id_cible=paiement.pk,
        )
        notifier_role(
            "financier",
            f"Paiement soumis : {demande.numero_demande}",
            f"Un paiement de {paiement.montant} MRU a été soumis pour {demande.numero_demande}.",
            expediteur=self.request.user,
        )

    @action(detail=True, methods=["post"])
    def confirmer(self, request, pk=None):
        paiement = self.get_object()
        if paiement.demande.demandeur.utilisateur_id == request.user.pk:
            raise PermissionDenied("Vous ne pouvez pas vérifier votre propre paiement.")
        if paiement.mode == Paiement.Mode.BANKILY:
            raise ValidationError(
                {"mode": "Les paiements Bankily sont confirmés par leur notification fournisseur."}
            )
        if paiement.montant != montant_officiel_demande(
            paiement.demande.type_demande
        ):
            raise ValidationError(
                {"montant": "Le montant ne correspond pas au tarif officiel de la demande."}
            )
        if (
            paiement.statut != Paiement.Statut.EN_ATTENTE
            or paiement.montant <= 0
            or not paiement.numero_recu.strip()
        ):
            raise ValidationError(
                {"statut": "Le paiement doit être en attente et référencé."}
            )
        paiement.statut = Paiement.Statut.VALIDE
        paiement.save(update_fields=("statut",))
        journaliser(
            request, JournalAudit.Action.VALIDATION,
            entite="Paiement", id_cible=paiement.pk,
        )
        notifier_utilisateur(
            paiement.demande.demandeur.utilisateur,
            f"Paiement confirmé : {paiement.demande.numero_demande}",
            f"Votre paiement pour la demande {paiement.demande.numero_demande} a été confirmé.",
            expediteur=request.user,
        )
        notifier_role(
            "scolarite",
            f"Paiement validé : {paiement.demande.numero_demande}",
            f"Le paiement de {paiement.demande.numero_demande} est validé.",
            expediteur=request.user,
        )
        return Response(PaiementSerializer(paiement).data)

    @extend_schema(
        tags=["Workflow - Paiements"],
        summary="Simuler le résultat d'un paiement (mode mock uniquement)",
        description=(
            "Disponible uniquement si `PAYMENT_MOCK_ENABLED=True` (sinon 404). "
            "`succes` laisse le paiement en attente de vérification du Financier ; "
            "`echec` passe le paiement en `refuse` et notifie le demandeur."
        ),
        request=PaiementSimulationSerializer,
        responses={
            200: OpenApiResponse(
                response=PaiementSerializer,
                description="Simulation appliquée.",
                examples=[
                    OpenApiExample(
                        "Simulation succès",
                        value={"id": 12, "statut": "en_attente", "numero_recu": "REC-MOCK-2026-A1B2C3"},
                    )
                ],
            ),
            400: OpenApiResponse(description="Résultat de simulation invalide."),
            403: OpenApiResponse(description="Rôle non autorisé."),
            404: OpenApiResponse(description="Mode simulation désactivé ou paiement introuvable."),
            409: OpenApiResponse(description="Le paiement n'est plus en attente."),
        },
    )
    @action(detail=True, methods=["post"])
    @transaction.atomic
    def simuler(self, request, pk=None):
        if not getattr(settings, "PAYMENT_MOCK_ENABLED", False):
            raise Http404("Le mode simulation est désactivé.")
        paiement = get_object_or_404(
            self.get_queryset().select_for_update(of=("self",)), pk=pk
        )
        if paiement.statut != Paiement.Statut.EN_ATTENTE:
            raise ConflitEtat("Seul un paiement en attente peut être simulé.")

        serializer = PaiementSimulationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        resultat = serializer.validated_data["resultat"]

        reponse = dict(paiement.reponse_fournisseur or {})
        reponse["simulation"] = resultat
        reponse["horodatage_simulation"] = timezone.now().isoformat()

        if resultat == "echec":
            reponse["motif_refus"] = "Paiement refusé lors de la simulation."
            paiement.statut = Paiement.Statut.REFUSE
            paiement.reponse_fournisseur = reponse
            paiement.save(update_fields=("statut", "reponse_fournisseur", "date_mise_a_jour"))
            journaliser(
                request,
                JournalAudit.Action.MODIFICATION,
                entite="Paiement",
                id_cible=paiement.pk,
                details={"evenement": "paiement_simule_echec"},
            )
            notifier_utilisateur(
                paiement.demande.demandeur.utilisateur,
                f"Paiement refusé : {paiement.demande.numero_demande}",
                f"Le paiement simulé pour {paiement.demande.numero_demande} a échoué. Vous pouvez réessayer.",
                expediteur=request.user,
            )
        else:
            paiement.reponse_fournisseur = reponse
            paiement.save(update_fields=("reponse_fournisseur", "date_mise_a_jour"))
            journaliser(
                request,
                JournalAudit.Action.MODIFICATION,
                entite="Paiement",
                id_cible=paiement.pk,
                details={"evenement": "paiement_simule_succes"},
            )
            notifier_role(
                "financier",
                f"Paiement confirmé côté client : {paiement.demande.numero_demande}",
                f"Le paiement {paiement.numero_recu} ({paiement.montant} MRU) est prêt pour validation.",
                expediteur=request.user,
            )
        return Response(PaiementSerializer(paiement).data)

    @extend_schema(
        tags=["Workflow - Paiements"],
        summary="Valider un paiement (Financier uniquement)",
        description=(
            "Vérifie le montant officiel et le reçu (`verifier()`), passe le paiement à `valide`, "
            "approuve l'étape `financier` du circuit, fait passer la demande à `en_validation` et "
            "notifie le demandeur. Séparation des tâches : l'initiateur ne peut pas valider."
        ),
        request=None,
        responses={
            200: OpenApiResponse(
                response=PaiementSerializer,
                description="Paiement validé et demande transmise en validation.",
                examples=[OpenApiExample("Validation réussie", value={"id": 12, "statut": "valide"})],
            ),
            400: OpenApiResponse(
                description="Montant ou reçu invalide.",
                examples=[OpenApiExample("Reçu manquant", value={"montant": "Le montant ou le reçu du paiement est invalide."})],
            ),
            403: OpenApiResponse(description="Rôle Financier requis ou séparation des tâches."),
            404: OpenApiResponse(description="Paiement introuvable."),
            409: OpenApiResponse(description="Paiement déjà traité ou demande dans un mauvais statut."),
        },
    )
    @action(detail=True, methods=["post"])
    @transaction.atomic
    def valider(self, request, pk=None):
        paiement = get_object_or_404(
            self.get_queryset().select_for_update(of=("self",)), pk=pk
        )
        if paiement.demande.demandeur.utilisateur_id == request.user.pk:
            raise PermissionDenied("Vous ne pouvez pas vérifier votre propre paiement.")
        if paiement.statut != Paiement.Statut.EN_ATTENTE:
            raise ConflitEtat("Ce paiement a déjà été traité.")
        if paiement.mode == Paiement.Mode.BANKILY:
            raise ValidationError(
                {"mode": "Les paiements Bankily sont confirmés par leur notification fournisseur."}
            )
        demande = DemandeDuplicata.objects.select_for_update().get(pk=paiement.demande_id)
        if demande.statut != DemandeDuplicata.Statut.PAIEMENT_EN_ATTENTE:
            raise ConflitEtat("La demande n'est pas en attente de paiement.")

        fournisseur = obtenir_fournisseur_paiement()
        if not fournisseur.verifier(paiement):
            raise ValidationError(
                {"montant": "Le montant ou le reçu du paiement est invalide."}
            )

        paiement.statut = Paiement.Statut.VALIDE
        paiement.save(update_fields=("statut", "date_mise_a_jour"))
        if not paiement.verifier():
            raise ValidationError({"numero_recu": "La référence du reçu est obligatoire."})

        etape_financier = demande.etapes.filter(
            role_requis="financier", statut=EtapeWorkflow.Statut.EN_ATTENTE
        ).first()
        if etape_financier is None and not demande.etapes.filter(
            role_requis="financier", statut=EtapeWorkflow.Statut.APPROUVEE
        ).exists():
            ordre_suivant = (demande.etapes.aggregate(m=Max("ordre"))["m"] or 0) + 1
            etape_financier = EtapeWorkflow.objects.create(
                demande=demande,
                ordre=ordre_suivant,
                role_requis="financier",
            )
        if etape_financier is not None:
            etape_financier.approuver(request.user, "Paiement vérifié et validé.")

        demande.statut = DemandeDuplicata.Statut.EN_VALIDATION
        demande.save(update_fields=("statut",))

        journaliser(
            request,
            JournalAudit.Action.VALIDATION,
            entite="Paiement",
            id_cible=paiement.pk,
            details={"evenement": "paiement_valide", "numero_recu": paiement.numero_recu},
        )
        notifier_utilisateur(
            demande.demandeur.utilisateur,
            f"Paiement validé : {demande.numero_demande}",
            f"Votre paiement ({paiement.numero_recu}) a été validé. La demande passe en validation Direction.",
            expediteur=request.user,
        )
        notifier_role(
            "scolarite",
            f"Paiement validé : {demande.numero_demande}",
            f"Le paiement de {demande.numero_demande} est validé.",
            expediteur=request.user,
        )
        notifier_role(
            "direction",
            f"Demande à valider : {demande.numero_demande}",
            f"Le paiement est validé. La demande {demande.numero_demande} attend la décision de la Direction.",
            expediteur=request.user,
        )
        return Response(PaiementSerializer(paiement).data)

    @extend_schema(
        tags=["Workflow - Paiements"],
        summary="Refuser un paiement (Financier uniquement)",
        description="Refuse un paiement en attente avec un motif obligatoire et notifie le demandeur pour qu'il puisse réessayer.",
        request=PaiementRefusSerializer,
        responses={
            200: OpenApiResponse(
                response=PaiementSerializer,
                description="Paiement refusé.",
                examples=[OpenApiExample("Refus enregistré", value={"id": 12, "statut": "refuse", "motif_refus": "Reçu illisible"})],
            ),
            400: OpenApiResponse(description="Motif obligatoire manquant."),
            403: OpenApiResponse(description="Rôle Financier requis ou séparation des tâches."),
            404: OpenApiResponse(description="Paiement introuvable."),
            409: OpenApiResponse(description="Le paiement n'est plus en attente."),
        },
    )
    @action(detail=True, methods=["post"])
    @transaction.atomic
    def refuser(self, request, pk=None):
        paiement = get_object_or_404(
            self.get_queryset().select_for_update(of=("self",)), pk=pk
        )
        if paiement.demande.demandeur.utilisateur_id == request.user.pk:
            raise PermissionDenied("Vous ne pouvez pas vérifier votre propre paiement.")
        if paiement.mode == Paiement.Mode.BANKILY:
            raise ValidationError(
                {"mode": "Les paiements Bankily sont gérés par leur notification fournisseur."}
            )
        if paiement.statut != Paiement.Statut.EN_ATTENTE:
            raise ConflitEtat("Seul un paiement en attente peut être refusé.")
        serializer = PaiementRefusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        motif = serializer.validated_data["motif"]

        reponse = dict(paiement.reponse_fournisseur or {})
        reponse["motif_refus"] = motif
        paiement.statut = Paiement.Statut.REFUSE
        paiement.reponse_fournisseur = reponse
        paiement.save(update_fields=("statut", "reponse_fournisseur", "date_mise_a_jour"))
        journaliser(
            request, JournalAudit.Action.MODIFICATION,
            entite="Paiement", id_cible=paiement.pk,
            details={"evenement": "paiement_refuse", "motif": motif},
        )
        notifier_utilisateur(
            paiement.demande.demandeur.utilisateur,
            f"Paiement refusé : {paiement.demande.numero_demande}",
            f"Votre paiement pour {paiement.demande.numero_demande} a été refusé ({motif}). Vous pouvez soumettre un nouveau paiement.",
            expediteur=request.user,
        )
        return Response(PaiementSerializer(paiement).data)

    @action(detail=False, methods=["post"], url_path="initier-en-ligne")
    @transaction.atomic
    def initier_en_ligne(self, request):
        serializer = PaiementBankilyInitSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        demande_id = serializer.validated_data["demande"]
        telephone = serializer.validated_data["telephone_payeur"].strip()

        demande = (
            DemandeDuplicata.objects.select_for_update()
            .select_related("demandeur__utilisateur")
            .filter(pk=demande_id)
            .first()
        )
        if demande is None:
            raise ValidationError({"demande": "Demande introuvable."})
        if demande.demandeur.utilisateur_id != request.user.pk:
            raise PermissionDenied("Cette demande ne vous appartient pas.")
        if demande.statut != DemandeDuplicata.Statut.PAIEMENT_EN_ATTENTE:
            raise ValidationError(
                {"demande": "Le paiement n'est pas attendu pour cette demande."}
            )

        existant = Paiement.objects.select_for_update().filter(demande=demande).first()
        if existant is not None:
            if existant.statut == Paiement.Statut.VALIDE:
                raise ValidationError({"demande": "Cette demande est déjà payée."})
            if existant.statut == Paiement.Statut.EN_ATTENTE:
                raise ValidationError(
                    {"demande": "Un paiement est déjà en attente pour cette demande."}
                )

        montant = montant_officiel_demande(demande.type_demande)
        reponse_fournisseur = initier_paiement_bankily(demande, telephone, montant)
        reference_externe = reponse_fournisseur["reference_externe"]

        if existant is not None:
            existant.montant = montant
            existant.mode = Paiement.Mode.BANKILY
            existant.statut = Paiement.Statut.EN_ATTENTE
            existant.numero_recu = ""
            existant.reference_externe = reference_externe
            existant.telephone_payeur = telephone
            existant.reponse_fournisseur = reponse_fournisseur
            existant.save()
            paiement = existant
        else:
            paiement = Paiement.objects.create(
                demande=demande,
                montant=montant,
                mode=Paiement.Mode.BANKILY,
                statut=Paiement.Statut.EN_ATTENTE,
                reference_externe=reference_externe,
                telephone_payeur=telephone,
                reponse_fournisseur=reponse_fournisseur,
            )

        journaliser(
            request,
            JournalAudit.Action.CREATION,
            entite="Paiement",
            id_cible=paiement.pk,
            details={"mode": "bankily", "reference_externe": reference_externe},
        )
        notifier_role(
            "financier",
            f"Paiement Bankily initié : {demande.numero_demande}",
            f"Transaction {reference_externe} ({montant} MRU) initiée via Bankily.",
            expediteur=request.user,
        )
        data = PaiementSerializer(paiement).data
        data["message"] = reponse_fournisseur.get("message", "")
        data["mode_execution"] = reponse_fournisseur.get("mode_execution", "sandbox")
        return Response(data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["get"])
    def statut(self, request, pk=None):
        paiement = self.get_object()
        return Response(PaiementSerializer(paiement).data)

    @action(
        detail=False,
        methods=["post"],
        url_path="webhook/bankily",
        permission_classes=[AllowAny],
        authentication_classes=[],
        parser_classes=[JSONParser],
    )
    @transaction.atomic
    def webhook_bankily(self, request):
        signature = request.headers.get("X-Bankily-Signature", "")
        if not verifier_signature_bankily(request.body, signature):
            journaliser(
                request,
                JournalAudit.Action.MODIFICATION,
                entite="Paiement",
                details={"evenement": "webhook_bankily_signature_invalide"},
            )
            return Response(
                {"detail": "Signature webhook invalide."},
                status=status.HTTP_403_FORBIDDEN,
            )

        ref = str(request.data.get("reference_externe", "")).strip()
        statut_ext = str(request.data.get("statut", "")).strip().upper()
        montant_recu = request.data.get("montant")
        numero_recu = str(request.data.get("numero_recu", "")).strip()

        paiement = (
            Paiement.objects.select_for_update()
            .select_related("demande__demandeur__utilisateur")
            .filter(reference_externe=ref)
            .first()
        )
        if paiement is None:
            raise ValidationError({"reference_externe": "Transaction inconnue."})

        if paiement.statut == Paiement.Statut.VALIDE:
            return Response({"recu": True, "statut": paiement.statut})

        try:
            montant_decimal = Decimal(str(montant_recu))
        except Exception as exc:
            raise ValidationError({"montant": "Montant invalide."}) from exc
        if montant_decimal != paiement.montant:
            journaliser(
                request,
                JournalAudit.Action.MODIFICATION,
                entite="Paiement",
                id_cible=paiement.pk,
                details={"evenement": "webhook_montant_incoherent", "recu": str(montant_decimal)},
            )
            raise ValidationError({"montant": "Le montant reçu ne correspond pas au paiement attendu."})

        correspondance = {
            "SUCCESS": Paiement.Statut.VALIDE,
            "PAID": Paiement.Statut.VALIDE,
            "FAILED": Paiement.Statut.REFUSE,
            "CANCELLED": Paiement.Statut.ANNULE,
            "EXPIRED": Paiement.Statut.EXPIRE,
        }
        nouveau_statut = correspondance.get(statut_ext)
        if not nouveau_statut:
            raise ValidationError({"statut": f"Statut fournisseur inconnu : {statut_ext}"})

        paiement.statut = nouveau_statut
        if numero_recu:
            paiement.numero_recu = numero_recu
        elif nouveau_statut == Paiement.Statut.VALIDE and not paiement.numero_recu:
            paiement.numero_recu = f"BKL-{paiement.pk:06d}"
        paiement.reponse_fournisseur = {
            **(paiement.reponse_fournisseur or {}),
            "webhook": request.data,
        }
        paiement.save()

        journaliser(
            request,
            JournalAudit.Action.VALIDATION
            if nouveau_statut == Paiement.Statut.VALIDE
            else JournalAudit.Action.MODIFICATION,
            entite="Paiement",
            id_cible=paiement.pk,
            details={"evenement": f"webhook_bankily_{nouveau_statut}", "reference_externe": ref},
        )
        if nouveau_statut == Paiement.Statut.VALIDE:
            notifier_utilisateur(
                paiement.demande.demandeur.utilisateur,
                f"Paiement Bankily validé : {paiement.demande.numero_demande}",
                f"Votre paiement Bankily ({paiement.montant} MRU) a été confirmé.",
            )
            notifier_role(
                "financier",
                f"Paiement Bankily encaissé : {paiement.demande.numero_demande}",
                f"Le paiement Bankily {ref} ({paiement.montant} MRU) est validé.",
            )
            notifier_role(
                "scolarite",
                f"Paiement Bankily validé : {paiement.demande.numero_demande}",
                f"La demande {paiement.demande.numero_demande} est payée via Bankily.",
            )
        else:
            notifier_utilisateur(
                paiement.demande.demandeur.utilisateur,
                f"Paiement Bankily non abouti : {paiement.demande.numero_demande}",
                f"La transaction Bankily ({ref}) s'est terminée avec le statut : {nouveau_statut}.",
            )
        return Response({"recu": True, "statut": paiement.statut})

    @action(detail=True, methods=["post"], url_path="simuler-sandbox")
    @transaction.atomic
    def simuler_sandbox(self, request, pk=None):
        if getattr(settings, "BANKILY_ENV", "sandbox_simule") != "sandbox_simule":
            raise PermissionDenied("Le simulateur Sandbox est désactivé hors environnement sandbox_simule.")
        paiement = self.get_object()
        if paiement.mode != Paiement.Mode.BANKILY or not paiement.reference_externe:
            raise ValidationError({"mode": "Seule une transaction Bankily peut être simulée."})
        issue = str(request.data.get("issue", "SUCCESS")).strip().upper()
        if issue not in {"SUCCESS", "FAILED", "CANCELLED"}:
            raise ValidationError({"issue": "Issue attendue : SUCCESS, FAILED ou CANCELLED."})
        if paiement.statut == Paiement.Statut.VALIDE:
            return Response(PaiementSerializer(paiement).data)

        paiement.statut = (
            Paiement.Statut.VALIDE
            if issue == "SUCCESS"
            else (Paiement.Statut.REFUSE if issue == "FAILED" else Paiement.Statut.ANNULE)
        )
        if issue == "SUCCESS" and not paiement.numero_recu:
            paiement.numero_recu = f"SBX-{paiement.pk:06d}"
        paiement.reponse_fournisseur = {
            **(paiement.reponse_fournisseur or {}),
            "sandbox_issue": issue,
        }
        paiement.save()
        journaliser(
            request,
            JournalAudit.Action.VALIDATION if issue == "SUCCESS" else JournalAudit.Action.MODIFICATION,
            entite="Paiement",
            id_cible=paiement.pk,
            details={"evenement": f"bankily_sandbox_{issue.lower()}"},
        )
        if issue == "SUCCESS":
            notifier_utilisateur(
                paiement.demande.demandeur.utilisateur,
                f"Paiement Bankily validé : {paiement.demande.numero_demande}",
                f"Votre paiement Bankily Sandbox ({paiement.montant} MRU) est validé.",
                expediteur=request.user,
            )
            notifier_role(
                "financier",
                f"Paiement Bankily validé : {paiement.demande.numero_demande}",
                f"La transaction Sandbox {paiement.reference_externe} est validée.",
                expediteur=request.user,
            )
            notifier_role(
                "scolarite",
                f"Paiement Bankily validé : {paiement.demande.numero_demande}",
                f"La demande {paiement.demande.numero_demande} est payée via Bankily.",
                expediteur=request.user,
            )
        return Response(PaiementSerializer(paiement).data)


class EtapeWorkflowViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    viewsets.GenericViewSet,
):
    queryset = EtapeWorkflow.objects.none()
    permission_codes = {
        "list": LECTURE_DEMANDES,
        "retrieve": LECTURE_DEMANDES,
        "create": ("demandes.valider",),
        "approuver": (
            "dossiers_etudiants.consulter", "duplicata.verifier",
            "paiements.verifier", "demandes.valider",
        ),
        "rejeter": (
            "dossiers_etudiants.consulter", "duplicata.verifier",
            "paiements.verifier", "demandes.valider",
        ),
    }

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return EtapeWorkflow.objects.none()
        utilisateur = self.request.user
        base = EtapeWorkflow.objects.select_related(
            "demande__demandeur__utilisateur", "assignee_a"
        )
        if utilisateur.type_utilisateur == "ancien_etudiant" and (
            utilisateur.a_permission("demandes.suivre")
            or utilisateur.a_permission("demandes.creer")
        ):
            return base.filter(demande__demandeur__utilisateur=utilisateur)
        if any(utilisateur.a_permission(code) for code in LECTURE_DEMANDES[2:]):
            return base
        return base.none()

    def get_serializer_class(self):
        if self.action == "create":
            return EtapeWorkflowCreateSerializer
        return EtapeWorkflowSerializer

    def perform_create(self, serializer):
        demande = serializer.validated_data["demande"]
        if demande.statut not in (
            DemandeDuplicata.Statut.SOUMISE,
            DemandeDuplicata.Statut.EN_VERIFICATION,
        ):
            raise ValidationError(
                {"demande": "Les étapes ne peuvent être ajoutées qu'avant validation."}
            )
        etape = serializer.save()
        journaliser(
            self.request, JournalAudit.Action.CREATION,
            entite="EtapeWorkflow", id_cible=etape.pk,
        )
        notifier_role(
            etape.role_requis,
            f"Nouvelle étape assignée : {etape.demande.numero_demande}",
            f"L'étape {etape.ordre} de la demande {etape.demande.numero_demande} requiert l'action de votre espace.",
            expediteur=self.request.user,
        )

    @action(detail=True, methods=["post"])
    def approuver(self, request, pk=None):
        etape = self.get_object()
        try:
            etape.approuver(request.user, request.data.get("commentaire", ""))
        except ValueError as exc:
            raise ValidationError({"detail": str(exc)}) from exc
        journaliser(
            request, JournalAudit.Action.VALIDATION,
            entite="EtapeWorkflow", id_cible=etape.pk,
        )
        return Response(EtapeWorkflowSerializer(etape).data)

    @action(detail=True, methods=["post"])
    def rejeter(self, request, pk=None):
        etape = self.get_object()
        motif = request.data.get("motif", "")
        if not isinstance(motif, str) or not motif.strip():
            raise ValidationError({"motif": "Un motif de rejet est obligatoire."})
        motif = motif.strip()
        try:
            etape.rejeter(request.user, motif)
        except ValueError as exc:
            raise ValidationError({"detail": str(exc)}) from exc
        journaliser(
            request, JournalAudit.Action.MODIFICATION,
            entite="EtapeWorkflow", id_cible=etape.pk,
            details={"evenement": "etape_rejetee"},
        )
        return Response(EtapeWorkflowSerializer(etape).data)


class DocumentGenereViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    viewsets.GenericViewSet,
):
    queryset = DocumentGenere.objects.none()
    permission_codes = {
        "list": ("documents.generer", "documents_livres.telecharger", "demandes.valider"),
        "retrieve": ("documents.generer", "documents_livres.telecharger", "demandes.valider"),
        "create": ("documents.generer",),
        "signer": ("documents.signer",),
        "telecharger": ("documents.generer", "documents_livres.telecharger", "demandes.valider"),
        "consulter": ("documents.generer", "documents_livres.telecharger", "demandes.valider"),
    }
    parser_classes = [MultiPartParser, FormParser]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return DocumentGenere.objects.none()
        utilisateur = self.request.user
        base = DocumentGenere.objects.select_related(
            "demande__demandeur__utilisateur", "signe_par"
        )
        if utilisateur.a_permission("documents.generer") or utilisateur.a_permission(
            "demandes.valider"
        ):
            return base
        if utilisateur.a_permission("documents_livres.telecharger"):
            return base.filter(
                demande__demandeur__utilisateur=utilisateur,
                demande__statut=DemandeDuplicata.Statut.LIVREE,
                signe=True,
            )
        return base.none()

    def get_serializer_class(self):
        if self.action == "create":
            return DocumentGenereCreateSerializer
        return DocumentGenereSerializer

    def perform_create(self, serializer):
        demande = serializer.validated_data["demande"]
        if demande.statut != DemandeDuplicata.Statut.ACCEPTEE:
            raise ValidationError(
                {"demande": "Seule une demande acceptée peut produire un document."}
            )
        if not _paiement_demande_valide(demande):
            raise ValidationError(
                {"paiement": "Un paiement validé est requis avant la génération."}
            )
        if not _original_demande_archive_valide(demande):
            raise ValidationError(
                {"document_original": "Le diplôme doit rester dans une archive validée."}
            )
        if DocumentGenere.objects.filter(demande=demande).exists():
            raise ValidationError(
                {"demande": "Un document a déjà été généré pour cette demande."}
            )
        document = serializer.save()
        journaliser(
            self.request, JournalAudit.Action.CREATION,
            entite="DocumentGenere", id_cible=document.pk,
        )
        notifier_role(
            "direction",
            f"Document à signer : {document.numero_officiel}",
            f"Le document {document.numero_officiel} ({document.demande.numero_demande}) est prêt pour signature dans l'Espace Direction.",
            expediteur=self.request.user,
        )

    @action(detail=True, methods=["get"])
    def telecharger(self, request, pk=None):
        document = self.get_object()
        return self._reponse_pdf(document, as_attachment=True)

    @action(detail=True, methods=["get"])
    def consulter(self, request, pk=None):
        document = self.get_object()
        journaliser(
            request,
            JournalAudit.Action.CONSULTATION,
            entite="DocumentGenere",
            id_cible=document.pk,
        )
        return self._reponse_pdf(document, as_attachment=False)

    @staticmethod
    def _reponse_pdf(document, as_attachment):
        if not document.fichier:
            raise NotFound("Aucun fichier PDF n'est disponible.")
        contenu = b""
        if document.fichier.storage.exists(document.fichier.name):
            try:
                with document.fichier.open("rb") as fh:
                    contenu = fh.read()
            except FileNotFoundError:
                contenu = b""
        if not est_pdf_valide_bytes(contenu):
            contenu = construire_pdf_officiel(document)
        nom_fichier = (
            document.fichier.name.rsplit("/", 1)[-1]
            if document.fichier.name
            else f"{document.numero_officiel or 'document'}.pdf"
        )
        return FileResponse(
            io.BytesIO(contenu),
            as_attachment=as_attachment,
            filename=nom_fichier,
            content_type="application/pdf",
        )

    @extend_schema(
        request=None,
        responses={
            200: DocumentGenereSerializer,
            400: OpenApiResponse(description="Document déjà signé ou fichier absent"),
        },
    )
    @action(detail=True, methods=["post"])
    def signer(self, request, pk=None):
        document = self.get_object()
        if (
            not request.user.a_role("direction")
            or request.user.a_role("administrateur")
        ):
            raise PermissionDenied(
                "Seule la Direction peut signer un document officiel."
            )
        if document.demande.statut != DemandeDuplicata.Statut.ACCEPTEE:
            raise ValidationError(
                {"demande": "La demande doit être acceptée avant la signature."}
            )
        if not _paiement_demande_valide(document.demande):
            raise ValidationError(
                {"paiement": "Un paiement validé est requis avant la signature."}
            )
        if not _original_demande_archive_valide(document.demande):
            raise ValidationError(
                {"document_original": "Le diplôme doit rester dans une archive validée."}
            )
        if document.signe:
            raise ValidationError({"detail": "Ce document est déjà signé."})
        if not document.fichier:
            raise ValidationError({"fichier": "Aucun fichier disponible à signer."})
        document.signer(request.user)
        journaliser(
            request,
            JournalAudit.Action.VALIDATION,
            entite="DocumentGenere",
            id_cible=document.pk,
            details={"evenement": "document_signe", "numero_officiel": document.numero_officiel},
        )
        notifier_role(
            "scolarite",
            f"Document signé : {document.numero_officiel}",
            f"Le document {document.numero_officiel} ({document.demande.numero_demande}) a été signé par la Direction et peut être livré.",
            expediteur=request.user,
        )
        notifier_utilisateur(
            document.demande.demandeur.utilisateur,
            f"Document signé : {document.numero_officiel}",
            f"Le document officiel pour votre demande {document.demande.numero_demande} a été signé.",
            expediteur=request.user,
        )
        return Response(DocumentGenereSerializer(document).data)
