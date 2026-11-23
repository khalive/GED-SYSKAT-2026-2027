from django.db.models import Count
from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.response import Response

from apps.accounts.audit import journaliser
from apps.accounts.models import JournalAudit
from apps.documents.models import Document
from apps.documents.permissions import PermissionMetierRequise

from .models import (
    BordereauElimination,
    EmplacementPhysique,
    LigneBordereau,
    RegleConservation,
)
from .serializers import (
    BordereauCreateSerializer,
    BordereauSerializer,
    BordereauUpdateSerializer,
    EmplacementPhysiqueSerializer,
    LigneBordereauSerializer,
    LigneBordereauUpdateSerializer,
    RegleConservationSerializer,
)


class PermissionBordereau(BasePermission):
    permission_par_action = {
        "create": ("eliminations.etablir",),
        "update": ("eliminations.etablir",),
        "partial_update": ("eliminations.etablir",),
        "destroy": ("eliminations.etablir",),
        "valider": ("eliminations.valider",),
        "rejeter": ("eliminations.valider",),
        "executer": ("eliminations.executer",),
    }

    def has_permission(self, request, view):
        utilisateur = request.user
        if not utilisateur or not utilisateur.is_authenticated:
            return False
        codes = self.permission_par_action.get(
            getattr(view, "action", ""),
            ("eliminations.etablir", "eliminations.valider", "eliminations.executer"),
        )
        return any(utilisateur.a_permission(code) for code in codes)


class RegleConservationViewSet(viewsets.ModelViewSet):
    queryset = RegleConservation.objects.select_related("type_document")
    serializer_class = RegleConservationSerializer
    permission_classes = [IsAuthenticated, PermissionMetierRequise]
    permission_code = "conservation.gerer"
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ("sort_final", "type_document")

    def perform_create(self, serializer):
        serializer.save()
        journaliser(
            self.request, JournalAudit.Action.CREATION,
            entite="RegleConservation", id_cible=serializer.instance.pk,
        )

    def perform_update(self, serializer):
        serializer.save()
        journaliser(
            self.request, JournalAudit.Action.MODIFICATION,
            entite="RegleConservation", id_cible=serializer.instance.pk,
        )


class EmplacementPhysiqueViewSet(viewsets.ModelViewSet):
    serializer_class = EmplacementPhysiqueSerializer
    permission_classes = [IsAuthenticated, PermissionMetierRequise]
    permission_code = "emplacements.gerer"
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ("etat", "salle")
    search_fields = ("salle", "rayon", "boite")

    def get_queryset(self):
        return EmplacementPhysique.objects.annotate(
            nombre_documents=Count("documents", distinct=True)
        )

    def perform_create(self, serializer):
        serializer.save()
        journaliser(
            self.request, JournalAudit.Action.CREATION,
            entite="EmplacementPhysique", id_cible=serializer.instance.pk,
        )

    def perform_update(self, serializer):
        serializer.save()
        journaliser(
            self.request, JournalAudit.Action.MODIFICATION,
            entite="EmplacementPhysique", id_cible=serializer.instance.pk,
        )


class BordereauEliminationViewSet(viewsets.ModelViewSet):
    queryset = (
        BordereauElimination.objects.select_related("etabli_par")
        .prefetch_related("lignes__document")
    )
    permission_classes = [IsAuthenticated, PermissionBordereau]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ("statut",)
    search_fields = ("numero",)

    def get_serializer_class(self):
        if self.action == "create":
            return BordereauCreateSerializer
        if self.action in ("update", "partial_update"):
            return BordereauUpdateSerializer
        return BordereauSerializer

    def perform_create(self, serializer):
        bordereau = serializer.save()
        journaliser(
            self.request, JournalAudit.Action.CREATION,
            entite="BordereauElimination", id_cible=bordereau.pk,
        )

    def perform_update(self, serializer):
        if serializer.instance.statut != BordereauElimination.Statut.BROUILLON:
            raise ValidationError("Seul un bordereau en brouillon peut être modifié.")
        bordereau = serializer.save()
        journaliser(
            self.request, JournalAudit.Action.MODIFICATION,
            entite="BordereauElimination", id_cible=bordereau.pk,
        )

    def perform_destroy(self, instance):
        if instance.statut != BordereauElimination.Statut.BROUILLON:
            raise ValidationError("Seul un bordereau en brouillon peut être supprimé.")
        bordereau_id = instance.pk
        instance.delete()
        journaliser(
            self.request, JournalAudit.Action.SUPPRESSION,
            entite="BordereauElimination", id_cible=bordereau_id,
        )

    @extend_schema(
        request=None,
        responses={
            200: BordereauSerializer,
            400: OpenApiResponse(description="Bordereau non validable"),
        },
    )
    @action(detail=True, methods=["post"])
    def valider(self, request, pk=None):
        bordereau = self.get_object()
        try:
            bordereau.valider(request.user)
        except ValueError as exc:
            raise ValidationError({"detail": str(exc)}) from exc
        journaliser(
            request, JournalAudit.Action.VALIDATION,
            entite="BordereauElimination", id_cible=bordereau.pk,
        )
        return Response(BordereauSerializer(bordereau).data)

    @extend_schema(
        request=None,
        responses={
            200: BordereauSerializer,
            400: OpenApiResponse(description="Bordereau non rejetable"),
        },
    )
    @action(detail=True, methods=["post"])
    def rejeter(self, request, pk=None):
        bordereau = self.get_object()
        try:
            bordereau.rejeter(request.user)
        except ValueError as exc:
            raise ValidationError({"detail": str(exc)}) from exc
        journaliser(
            request, JournalAudit.Action.MODIFICATION,
            entite="BordereauElimination", id_cible=bordereau.pk,
            details={"evenement": "bordereau_rejete"},
        )
        return Response(BordereauSerializer(bordereau).data)

    @extend_schema(
        request=None,
        responses={
            200: BordereauSerializer,
            400: OpenApiResponse(description="Bordereau non exécutable"),
        },
    )
    @action(detail=True, methods=["post"])
    def executer(self, request, pk=None):
        bordereau = self.get_object()
        try:
            bordereau.executer(request.user)
        except ValueError as exc:
            raise ValidationError({"detail": str(exc)}) from exc
        journaliser(
            request, JournalAudit.Action.MODIFICATION,
            entite="BordereauElimination", id_cible=bordereau.pk,
            details={"evenement": "bordereau_execute"},
        )
        return Response(BordereauSerializer(bordereau).data)


class PermissionLigneBordereau(BasePermission):
    def has_permission(self, request, view):
        utilisateur = request.user
        if not utilisateur or not utilisateur.is_authenticated:
            return False
        if getattr(view, "action", "") in (
            "create", "update", "partial_update", "destroy"
        ):
            return utilisateur.a_permission("eliminations.etablir")
        return any(
            utilisateur.a_permission(code)
            for code in (
                "eliminations.etablir",
                "eliminations.valider",
                "eliminations.executer",
            )
        )


class LigneBordereauViewSet(viewsets.ModelViewSet):
    queryset = LigneBordereau.objects.select_related("bordereau", "document")
    permission_classes = [IsAuthenticated, PermissionLigneBordereau]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ("bordereau",)
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_serializer_class(self):
        if self.action == "partial_update":
            return LigneBordereauUpdateSerializer
        return LigneBordereauSerializer

    def perform_create(self, serializer):
        bordereau = serializer.validated_data["bordereau"]
        document = serializer.validated_data["document"]
        if bordereau.statut != BordereauElimination.Statut.BROUILLON:
            raise ValidationError("Les lignes ne peuvent être ajoutées qu'à un brouillon.")
        if document.statut != Document.Statut.A_ELIMINER:
            raise ValidationError("Le document doit être marqué « à éliminer ».")
        if LigneBordereau.objects.filter(document=document).exclude(
            bordereau__statut=BordereauElimination.Statut.REJETE
        ).exists():
            raise ValidationError("Le document figure déjà dans un bordereau actif.")
        serializer.save()

    def perform_update(self, serializer):
        if serializer.instance.bordereau.statut != BordereauElimination.Statut.BROUILLON:
            raise ValidationError("Seul un bordereau en brouillon peut être modifié.")
        serializer.save()

    def perform_destroy(self, instance):
        if instance.bordereau.statut != BordereauElimination.Statut.BROUILLON:
            raise ValidationError("Seul un bordereau en brouillon peut être modifié.")
        instance.delete()
