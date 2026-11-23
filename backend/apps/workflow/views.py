from django.http import FileResponse
from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import BasePermission
from rest_framework.response import Response

from apps.accounts.audit import journaliser
from apps.accounts.models import JournalAudit

from .models import (
    DemandeDuplicata,
    DocumentGenere,
    EtapeWorkflow,
    Paiement,
    PieceJustificative,
)
from .serializers import (
    DemandeDuplicataCreateSerializer,
    DemandeDuplicataSerializer,
    DocumentGenereCreateSerializer,
    DocumentGenereSerializer,
    EtapeWorkflowCreateSerializer,
    EtapeWorkflowSerializer,
    PaiementCreateSerializer,
    PaiementSerializer,
    PieceJustificativeCreateSerializer,
    PieceJustificativeSerializer,
)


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
        "soumettre": ("demandes.creer",),
        "annuler": ("demandes.creer",),
        "verifier": ("duplicata.verifier",),
        "demander_paiement": ("duplicata.verifier",),
        "demarrer_validation": ("paiements.verifier",),
        "accepter": ("demandes.valider",),
        "rejeter": ("demandes.valider",),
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
        return DemandeDuplicataSerializer

    def perform_create(self, serializer):
        demande = serializer.save()
        journaliser(
            self.request, JournalAudit.Action.CREATION,
            utilisateur=self.request.user, entite="DemandeDuplicata",
            id_cible=demande.pk,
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
        try:
            demande.soumettre()
        except ValueError as exc:
            raise ValidationError({"statut": str(exc)}) from exc
        journaliser(
            request, JournalAudit.Action.MODIFICATION,
            entite="DemandeDuplicata", id_cible=demande.pk,
            details={"evenement": "demande_soumise"},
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
        return self._transition(
            demande,
            DemandeDuplicata.Statut.SOUMISE,
            DemandeDuplicata.Statut.EN_VERIFICATION,
            "demande_en_verification",
        )

    @action(detail=True, methods=["post"], url_path="demander-paiement")
    def demander_paiement(self, request, pk=None):
        demande = self.get_object()
        if demande.pieces.filter(verifiee=False).exists():
            raise ValidationError(
                {"pieces": "Toutes les pièces déposées doivent être vérifiées."}
            )
        return self._transition(
            demande,
            DemandeDuplicata.Statut.EN_VERIFICATION,
            DemandeDuplicata.Statut.PAIEMENT_EN_ATTENTE,
            "paiement_demande",
        )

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
        return self._transition(
            demande,
            DemandeDuplicata.Statut.PAIEMENT_EN_ATTENTE,
            DemandeDuplicata.Statut.EN_VALIDATION,
            "demande_en_validation",
        )

    @action(detail=True, methods=["post"])
    def accepter(self, request, pk=None):
        demande = self.get_object()
        return self._transition(
            demande,
            DemandeDuplicata.Statut.EN_VALIDATION,
            DemandeDuplicata.Statut.ACCEPTEE,
            "demande_acceptee",
        )

    @action(detail=True, methods=["post"])
    def rejeter(self, request, pk=None):
        demande = self.get_object()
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
        return Response(PieceJustificativeSerializer(piece).data)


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
        "refuser": ("paiements.verifier",),
    }

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Paiement.objects.none()
        utilisateur = self.request.user
        base = Paiement.objects.select_related(
            "demande__demandeur__utilisateur"
        )
        if utilisateur.a_permission("paiements.verifier"):
            return base
        if utilisateur.type_utilisateur == "ancien_etudiant":
            return base.filter(demande__demandeur__utilisateur=utilisateur)
        return base.none()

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

    @action(detail=True, methods=["post"])
    def confirmer(self, request, pk=None):
        paiement = self.get_object()
        if paiement.demande.demandeur.utilisateur_id == request.user.pk:
            raise PermissionDenied("Vous ne pouvez pas vérifier votre propre paiement.")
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
        return Response(PaiementSerializer(paiement).data)

    @action(detail=True, methods=["post"])
    def refuser(self, request, pk=None):
        paiement = self.get_object()
        if paiement.demande.demandeur.utilisateur_id == request.user.pk:
            raise PermissionDenied("Vous ne pouvez pas vérifier votre propre paiement.")
        if paiement.statut != Paiement.Statut.EN_ATTENTE:
            raise ValidationError(
                {"statut": "Seul un paiement en attente peut être refusé."}
            )
        paiement.statut = Paiement.Statut.REFUSE
        paiement.save(update_fields=("statut",))
        journaliser(
            request, JournalAudit.Action.MODIFICATION,
            entite="Paiement", id_cible=paiement.pk,
            details={"evenement": "paiement_refuse"},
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
        if DocumentGenere.objects.filter(demande=demande).exists():
            raise ValidationError(
                {"demande": "Un document a déjà été généré pour cette demande."}
            )
        document = serializer.save()
        journaliser(
            self.request, JournalAudit.Action.CREATION,
            entite="DocumentGenere", id_cible=document.pk,
        )

    @action(detail=True, methods=["get"])
    def telecharger(self, request, pk=None):
        document = self.get_object()
        if not document.fichier:
            raise ValidationError({"fichier": "Aucun fichier n'est disponible."})
        document.fichier.open("rb")
        return FileResponse(
            document.fichier,
            as_attachment=True,
            filename=document.fichier.name.rsplit("/", 1)[-1],
        )

    @extend_schema(
        request=None,
        responses={
            501: OpenApiResponse(
                description="Aucun fournisseur de signature électronique configuré"
            ),
        },
    )
    @action(detail=True, methods=["post"])
    def signer(self, request, pk=None):
        self.get_object()
        return Response(
            {
                "detail": (
                    "La signature électronique n'est pas configurée. "
                    "Aucun document n'a été marqué comme signé."
                )
            },
            status=status.HTTP_501_NOT_IMPLEMENTED,
        )
