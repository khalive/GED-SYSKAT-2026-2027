import os
import mimetypes
from pathlib import Path

from django.db import transaction
from django.db.models import Count, Q
from django.contrib.postgres.search import SearchQuery, SearchVector
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.utils.http import content_disposition_header
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import (
    OpenApiExample,
    OpenApiParameter,
    OpenApiResponse,
    extend_schema,
)
from rest_framework import generics, mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import APIException, NotFound, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import JournalAudit
from .filters import DocumentFilter, DossierFilter, TypeDocumentFilter
from .models import (
    ChampMetadonnee,
    Classification,
    Document,
    Dossier,
    Page,
    TypeDocument,
    VersionDocument,
)
from .permissions import PermissionMetierRequise, RoleLot2Requis
from .serializers import (
    ChampMetadonneeSerializer,
    ChangerStatutDocumentSerializer,
    DocumentListSerializer,
    DocumentSerializer,
    DesarchiverDocumentSerializer,
    DossierSerializer,
    PageSerializer,
    PagePagesSerializer,
    RejeterDocumentSerializer,
    TypeDocumentListSerializer,
    TypeDocumentSerializer,
    VersionDocumentSerializer,
    VersionUploadSerializer,
    PageVersionsSerializer,
    VerificationIntegriteSerializer,
)
from .services import (
    classification_visible,
    document_modifiable_par_utilisateur,
    documents_visibles,
    dossiers_visibles,
    journaliser_action,
    journaliser_creation,
    journaliser_modification,
    journaliser_suppression,
    types_visibles,
)


TAG_TYPES = ["Documents - Types"]
TAG_DOSSIERS = ["Documents - Dossiers"]
TAG_DOCUMENTS = ["Documents"]
TAG_VERSIONS = ["Documents - Versions"]
TAG_PAGES = ["Documents - Pages"]
MAX_TAILLE_FICHIER = 50 * 1024 * 1024
SIGNATURES = {
    ".pdf": (b"%PDF-",),
    ".tif": (b"II*\x00", b"MM\x00*"),
    ".tiff": (b"II*\x00", b"MM\x00*"),
    ".jpg": (b"\xff\xd8\xff",),
    ".jpeg": (b"\xff\xd8\xff",),
    ".png": (b"\x89PNG\r\n\x1a\n",),
}


class ConflitAPI(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "Cette opération entre en conflit avec l’état actuel de la ressource."
    default_code = "conflit"


class FichierTropVolumineux(APIException):
    status_code = status.HTTP_413_REQUEST_ENTITY_TOO_LARGE
    default_detail = "La taille maximale autorisée est de 50 Mo."
    default_code = "fichier_trop_volumineux"


def est_visible_type(type_document, utilisateur):
    if utilisateur.is_superuser or utilisateur.a_role("administrateur"):
        return True
    role_ids = set(utilisateur.roles.values_list("id", flat=True))
    autorises = set(type_document.roles_autorises.values_list("id", flat=True))
    if autorises and role_ids.isdisjoint(autorises):
        return False
    if type_document.confidentiel:
        return utilisateur.roles.filter(
            code__in={"administrateur", "archiviste", "controleur", "direction", "auditeur"}
        ).exists()
    return True


def dossiers_queryset_visibles(utilisateur):
    queryset = Dossier.objects.select_related("parent").prefetch_related(
        "roles_autorises"
    )
    if utilisateur.is_superuser:
        return queryset
    return queryset.filter(pk__in=dossiers_visibles(utilisateur))


def valider_fichier_televerse(fichier):
    if fichier.size > MAX_TAILLE_FICHIER:
        raise FichierTropVolumineux(
            {"fichier": ["La taille maximale autorisée est de 50 Mo."]}
        )
    extension = Path(fichier.name).suffix.lower()
    signatures = SIGNATURES.get(extension)
    if signatures is None:
        raise ValidationError(
            {"fichier": ["Format refusé. Formats acceptés : PDF, TIFF, JPG et PNG."]}
        )
    position = fichier.tell()
    signature = fichier.read(16)
    fichier.seek(position)
    if not any(signature.startswith(valeur) for valeur in signatures):
        raise ValidationError(
            {"fichier": ["Le contenu du fichier ne correspond pas à son extension."]}
        )


class TypeDocumentViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated, PermissionMetierRequise]
    queryset = TypeDocument.objects.all()
    filterset_class = TypeDocumentFilter
    search_fields = ["code", "libelle", "libelle_ar"]
    ordering_fields = ["code", "libelle", "confidentiel"]
    ordering = ["libelle"]
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_permissions(self):
        self.permission_code = "type_document.gerer"
        if self.action in {"list", "retrieve"} or (
            self.action == "champs" and self.request.method == "GET"
        ):
            self.permission_code = "type_document.consulter"
            if (
                self.action in {"list", "retrieve"}
                and self.request.user.is_authenticated
                and not self.request.user.a_permission("type_document.consulter")
            ):
                self.permission_code = "document.creer"
        return super().get_permissions()

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return TypeDocument.objects.none()
        return types_visibles(self.request.user).prefetch_related(
            "roles_autorises", "champs"
        )

    def get_serializer_class(self):
        return (
            TypeDocumentListSerializer
            if self.action == "list"
            else TypeDocumentSerializer
        )

    @extend_schema(
        tags=TAG_TYPES,
        summary="Lister les types de documents",
        description="Permission requise : `type_document.consulter` ou `document.creer`. Les types restreints sont filtrés selon les rôles.",
        responses=TypeDocumentListSerializer(many=True),
        examples=[
            OpenApiExample(
                "Type de document",
                value={"id": 1, "code": "DIPLOME", "libelle": "Diplôme", "libelle_ar": "", "confidentiel": False},
            )
        ],
    )
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)

    @extend_schema(
        tags=TAG_TYPES,
        summary="Créer un type de document",
        description="Permission requise : `type_document.gerer`. Le code est unique et composé de majuscules, chiffres et underscores.",
        request=TypeDocumentSerializer,
        responses={
            201: TypeDocumentSerializer,
            400: OpenApiResponse(description="Données invalides ou code déjà utilisé."),
            403: OpenApiResponse(description="Permission insuffisante."),
        },
        examples=[
            OpenApiExample(
                "Création",
                value={"code": "DIPLOME", "libelle": "Diplôme", "libelle_ar": "شهادة", "confidentiel": False, "roles_autorises": []},
                request_only=True,
            )
        ],
    )
    @transaction.atomic
    def create(self, request, *args, **kwargs):
        response = super().create(request, *args, **kwargs)
        journaliser_creation(request, "TypeDocument", response.data["id"])
        return response


    @extend_schema(
        tags=TAG_TYPES,
        summary="Consulter un type de document",
        description="Permission requise : `type_document.consulter` ou `document.creer`. Un type non autorisé est masqué par une réponse 404.",
        responses={200: TypeDocumentSerializer, 404: OpenApiResponse(description="Type absent ou non visible.")},
    )
    def retrieve(self, request, *args, **kwargs):
        return super().retrieve(request, *args, **kwargs)

    @extend_schema(
        tags=TAG_TYPES,
        summary="Modifier un type de document",
        description="Permission requise : `type_document.gerer`.",
        request=TypeDocumentSerializer,
        responses={200: TypeDocumentSerializer, 400: OpenApiResponse(description="Données invalides.")},
    )
    @transaction.atomic
    def partial_update(self, request, *args, **kwargs):
        instance = self.get_object()
        response = super().partial_update(request, *args, **kwargs)
        journaliser_modification(
            request, "TypeDocument", instance, {"champs": list(request.data)}
        )
        return response

    @extend_schema(
        tags=TAG_TYPES,
        summary="Supprimer un type de document",
        description="Permission requise : `type_document.gerer`. La suppression est refusée si des fiches de document utilisent ce type.",
        responses={
            204: OpenApiResponse(description="Type supprimé."),
            403: OpenApiResponse(description="Permission insuffisante."),
            404: OpenApiResponse(description="Type absent ou non visible."),
            409: OpenApiResponse(description="Le type est utilisé par au moins un document."),
        },
    )
    @transaction.atomic
    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if instance.documents.exists():
            raise ConflitAPI("Ce type ne peut pas être supprimé car il est utilisé par des documents.")
        journaliser_suppression(request, "TypeDocument", instance)
        return super().destroy(request, *args, **kwargs)

    @extend_schema(
        tags=TAG_TYPES,
        summary="Lister ou ajouter les champs de métadonnées",
        description="GET requiert `type_document.consulter`, POST requiert `type_document.gerer`.",
        request=ChampMetadonneeSerializer,
        responses={200: ChampMetadonneeSerializer(many=True), 201: ChampMetadonneeSerializer, 400: OpenApiResponse(description="Champ invalide ou nom déjà utilisé.")},
    )
    @action(detail=True, methods=["get", "post"], url_path="champs")
    def champs(self, request, pk=None):
        type_document = self.get_object()
        if request.method == "GET":
            return Response(
                ChampMetadonneeSerializer(type_document.champs.all(), many=True).data
            )
        serializer = ChampMetadonneeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if type_document.champs.filter(nom=serializer.validated_data["nom"]).exists():
            raise ValidationError({"nom": ["Ce nom existe déjà pour ce type."]})
        champ = serializer.save(type_document=type_document)
        journaliser_creation(request, "ChampMetadonnee", champ)
        return Response(
            ChampMetadonneeSerializer(champ).data,
            status=status.HTTP_201_CREATED,
        )

    @extend_schema(
        tags=TAG_TYPES,
        summary="Modifier ou supprimer un champ de métadonnées",
        description="Permission requise : `type_document.gerer`. Le champ doit appartenir au type de l’URL.",
        parameters=[
            OpenApiParameter(
                name="champ_id",
                type=OpenApiTypes.INT,
                location=OpenApiParameter.PATH,
            )
        ],
        request=ChampMetadonneeSerializer,
        responses={200: ChampMetadonneeSerializer, 204: OpenApiResponse(description="Champ supprimé."), 400: OpenApiResponse(description="Champ invalide."), 404: OpenApiResponse(description="Champ absent.")},
    )
    @action(
        detail=True,
        methods=["patch", "delete"],
        url_path=r"champs/(?P<champ_id>[^/.]+)",
    )
    def champ_detail(self, request, pk=None, champ_id=None):
        type_document = self.get_object()
        champ = get_object_or_404(
            ChampMetadonnee, pk=champ_id, type_document=type_document
        )
        if request.method == "DELETE":
            journaliser_suppression(request, "ChampMetadonnee", champ)
            champ.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)
        serializer = ChampMetadonneeSerializer(
            champ, data=request.data, partial=True
        )
        serializer.is_valid(raise_exception=True)
        nom = serializer.validated_data.get("nom")
        if nom and type_document.champs.exclude(pk=champ.pk).filter(nom=nom).exists():
            raise ValidationError({"nom": ["Ce nom existe déjà pour ce type."]})
        serializer.save()
        journaliser_modification(
            request, "ChampMetadonnee", champ, {"champs": list(request.data)}
        )
        return Response(serializer.data)


class DossierViewSet(viewsets.ModelViewSet):
    queryset = Dossier.objects.none()
    serializer_class = DossierSerializer
    permission_classes = [IsAuthenticated, PermissionMetierRequise]
    filterset_class = DossierFilter
    search_fields = ["cote", "intitule"]
    ordering_fields = ["cote", "intitule", "annee_debut"]
    ordering = ["cote"]
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_permissions(self):
        self.permission_code = (
            "dossier.consulter"
            if self.action in {"list", "retrieve", "sous_dossiers", "arbre"}
            else "dossier.gerer"
        )
        return super().get_permissions()

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Dossier.objects.none()
        return dossiers_queryset_visibles(self.request.user).annotate(
            nb_documents=Count("documents")
        )

    def perform_create(self, serializer):
        parent = serializer.validated_data.get("parent")
        if parent and not dossiers_queryset_visibles(self.request.user).filter(
            pk=parent.pk
        ).exists():
            raise NotFound("Dossier parent introuvable.")
        dossier = serializer.save()
        journaliser_creation(self.request, "Dossier", dossier)

    @extend_schema(
        tags=TAG_DOSSIERS,
        summary="Lister les dossiers",
        description="Permission requise : `dossier.consulter`. Recherche, filtres et pagination sont activés.",
        responses=DossierSerializer(many=True),
    )
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)

    @extend_schema(
        tags=TAG_DOSSIERS,
        summary="Créer un dossier",
        description="Permission requise : `dossier.gerer`. La cote doit être unique et un cycle hiérarchique est interdit.",
        request=DossierSerializer,
        responses={201: DossierSerializer, 400: OpenApiResponse(description="Données invalides ou parent cyclique.")},
    )
    @transaction.atomic
    def create(self, request, *args, **kwargs):
        response = super().create(request, *args, **kwargs)
        journaliser_creation(request, "Dossier", response.data["id"])
        return response

    @extend_schema(
        tags=TAG_DOSSIERS,
        summary="Consulter un dossier",
        description="Permission requise : `dossier.consulter`. Les dossiers non autorisés répondent 404.",
        responses={200: DossierSerializer, 404: OpenApiResponse(description="Dossier absent ou non visible.")},
    )
    def retrieve(self, request, *args, **kwargs):
        return super().retrieve(request, *args, **kwargs)

    @extend_schema(
        tags=TAG_DOSSIERS,
        summary="Modifier un dossier",
        description="Permission requise : `dossier.gerer`.",
        request=DossierSerializer,
        responses={200: DossierSerializer, 400: OpenApiResponse(description="Données invalides.")},
    )
    @transaction.atomic
    def partial_update(self, request, *args, **kwargs):
        instance = self.get_object()
        parent = request.data.get("parent")
        if parent and str(parent).isdigit() and not dossiers_queryset_visibles(
            request.user
        ).filter(pk=int(parent)).exists():
            raise NotFound("Dossier parent introuvable.")
        response = super().partial_update(request, *args, **kwargs)
        journaliser_modification(
            request, "Dossier", instance, {"champs": list(request.data)}
        )
        return response

    @extend_schema(
        tags=TAG_DOSSIERS,
        summary="Supprimer un dossier",
        description="Permission requise : `dossier.gerer`. Suppression refusée si le dossier contient des documents ou des sous-dossiers.",
        responses={204: OpenApiResponse(description="Dossier supprimé."), 409: OpenApiResponse(description="Dossier protégé.")},
    )
    @transaction.atomic
    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if instance.documents.exists() or instance.sous_dossiers.exists():
            raise ConflitAPI("Un dossier contenant des documents ou des sous-dossiers ne peut pas être supprimé.")
        journaliser_suppression(request, "Dossier", instance)
        return super().destroy(request, *args, **kwargs)

    @extend_schema(
        tags=TAG_DOSSIERS,
        summary="Lister les sous-dossiers directs",
        description="Permission requise : `dossier.consulter`. Le chargement est progressif et ne renvoie qu’un niveau.",
        responses=DossierSerializer(many=True),
    )
    @action(detail=True, methods=["get"], url_path="sous-dossiers")
    def sous_dossiers(self, request, pk=None):
        parent = self.get_object()
        dossiers = self.filter_queryset(self.get_queryset()).filter(parent=parent)
        page = self.paginate_queryset(dossiers)
        serializer = self.get_serializer(page if page is not None else dossiers, many=True)
        return self.get_paginated_response(serializer.data) if page is not None else Response(serializer.data)

    @extend_schema(
        tags=TAG_DOSSIERS,
        summary="Lister les racines ou les enfants directs",
        description="Permission requise : `dossier.consulter`. Passez `parent` pour charger un niveau d’enfants; sans ce paramètre, les racines sont retournées.",
        responses=DossierSerializer(many=True),
    )
    @action(detail=False, methods=["get"], url_path="arbre")
    def arbre(self, request):
        dossiers = self.filter_queryset(self.get_queryset())
        parent_id = request.query_params.get("parent")
        if parent_id:
            parent = get_object_or_404(dossiers, pk=parent_id)
            dossiers = dossiers.filter(parent=parent)
        else:
            dossiers = dossiers.filter(parent__isnull=True)
        page = self.paginate_queryset(dossiers)
        serializer = self.get_serializer(page if page is not None else dossiers, many=True)
        return self.get_paginated_response(serializer.data) if page is not None else Response(serializer.data)


class DocumentViewSet(viewsets.ModelViewSet):
    queryset = Document.objects.none()
    permission_classes = [IsAuthenticated, PermissionMetierRequise, RoleLot2Requis]
    filterset_class = DocumentFilter
    search_fields = ["reference", "titre", "titre_ar"]
    ordering_fields = ["date_creation", "annee_document", "reference"]
    ordering = ["-date_creation"]
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_permissions(self):
        permissions = {
            "list": "document.consulter",
            "retrieve": "document.consulter",
            "create": "document.creer",
            "partial_update": "document.modifier",
            "destroy": "document.supprimer",
            "verifier_integrite": "document.consulter",
            "desarchiver": "documents.classer",
            "rejeter": "document.valider",
            "versions": "document.consulter" if self.request.method == "GET" else "document.modifier",
        }
        if self.action == "changer_statut":
            cible = self.request.data.get("statut")
            self.permission_code = (
                "documents.classer"
                if cible == Document.Statut.ARCHIVE
                else (
                    "document.valider"
                    if cible == Document.Statut.VALIDE
                    else "document.modifier"
                )
            )
        else:
            self.permission_code = permissions.get(self.action, "document.consulter")
        return super().get_permissions()

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Document.objects.none()
        queryset = documents_visibles(self.request.user)
        if self.action == "list":
            return queryset.select_related(
                "type_document", "dossier", "lot", "emplacement"
            )
        return queryset.prefetch_related("versions__pages")

    def get_serializer_class(self):
        if self.action == "list":
            return DocumentListSerializer
        if self.action == "versions" and self.request.method == "POST":
            return VersionUploadSerializer
        return DocumentSerializer

    def perform_create(self, serializer):
        type_document = serializer.validated_data["type_document"]
        if not est_visible_type(type_document, self.request.user):
            raise NotFound("Type de document introuvable.")
        classification = serializer.validated_data.get(
            "classification", Classification.INTERNE
        )
        if not classification_visible(classification, self.request.user):
            raise ValidationError(
                {"classification": ["Vous ne pouvez pas créer un document avec cette classification."]}
            )
        dossier = serializer.validated_data.get("dossier")
        if dossier and dossier.pk not in dossiers_visibles(self.request.user):
            raise NotFound("Dossier introuvable.")
        serializer.save(cree_par=self.request.user)
        journaliser_creation(
            self.request, "Document", serializer.instance, {"reference": serializer.instance.reference}
        )

    @extend_schema(
        tags=TAG_DOCUMENTS,
        summary="Lister les fiches documentaires",
        description="Permission requise : `document.consulter`. Les résultats sont filtrés côté serveur par rôles autorisés, dossier et classification.",
        responses=DocumentListSerializer(many=True),
    )
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)

    @extend_schema(
        tags=TAG_DOCUMENTS,
        summary="Créer une fiche documentaire",
        description="Permission requise : `document.creer`. `cree_par` et `empreinte_sha256` sont définis côté serveur.",
        request=DocumentSerializer,
        responses={201: DocumentSerializer, 400: OpenApiResponse(description="Fiche invalide; les erreurs de métadonnées sont détaillées par clé.")},
        examples=[
            OpenApiExample(
                "Métadonnées invalides",
                value={"metadonnees": {"mention": ["Ce champ est obligatoire."]}},
                response_only=True,
                status_codes=["400"],
            )
        ],
    )
    @transaction.atomic
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    @extend_schema(
        tags=TAG_DOCUMENTS,
        summary="Consulter une fiche documentaire",
        description="Permission requise : `document.consulter`. Une fiche interdite est masquée par une réponse 404.",
        responses={200: DocumentSerializer, 404: OpenApiResponse(description="Fiche absente ou non visible.")},
    )
    def retrieve(self, request, *args, **kwargs):
        return super().retrieve(request, *args, **kwargs)

    @extend_schema(
        tags=TAG_DOCUMENTS,
        summary="Modifier une fiche documentaire",
        description="Permission requise : `document.modifier`. Une fiche validée ou archivée n’est modifiable qu’avec `document.valider`.",
        request=DocumentSerializer,
        responses={200: DocumentSerializer, 400: OpenApiResponse(description="Données invalides."), 409: OpenApiResponse(description="La fiche est verrouillée.")},
    )
    @transaction.atomic
    def partial_update(self, request, *args, **kwargs):
        document = self.get_object()
        if not document_modifiable_par_utilisateur(document, request.user):
            raise ConflitAPI(
                "Une fiche transmise au contrôle ou verrouillée ne peut pas être modifiée par ce rôle."
            )
        serializer = self.get_serializer(document, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        type_document = serializer.validated_data.get(
            "type_document", document.type_document
        )
        if not est_visible_type(type_document, request.user):
            raise NotFound("Type de document introuvable.")
        dossier = serializer.validated_data.get("dossier", document.dossier)
        if dossier and dossier.pk not in dossiers_visibles(request.user):
            raise NotFound("Dossier introuvable.")
        classification = serializer.validated_data.get(
            "classification", document.classification
        )
        if not classification_visible(classification, request.user):
            raise ValidationError(
                {"classification": ["Vous ne pouvez pas attribuer cette classification."]}
            )
        serializer.save()
        journaliser_modification(
            request, "Document", document, {"champs": list(request.data)}
        )
        return Response(serializer.data)

    @extend_schema(
        tags=TAG_DOCUMENTS,
        summary="Supprimer une fiche documentaire",
        description="Permission requise : `document.supprimer`. Seules les fiches en brouillon peuvent être supprimées.",
        responses={204: OpenApiResponse(description="Fiche supprimée."), 409: OpenApiResponse(description="Seules les fiches en brouillon peuvent être supprimées.")},
    )
    @transaction.atomic
    def destroy(self, request, *args, **kwargs):
        document = self.get_object()
        if document.statut != Document.Statut.BROUILLON:
            raise ConflitAPI("Seules les fiches en brouillon peuvent être supprimées.")
        journaliser_suppression(
            request,
            "Document",
            document,
            {"cree_par_id": document.cree_par_id, "reference": document.reference},
        )
        return super().destroy(request, *args, **kwargs)

    @extend_schema(
        tags=TAG_DOCUMENTS,
        summary="Changer le statut d’une fiche",
        description="Permission `document.modifier` pour le flux d’indexation, `document.valider` pour valider et `documents.classer` pour archiver. Transitions autorisées : brouillon → en_indexation → en_controle → valide → archive. Le créateur ne peut pas valider sa propre fiche.",
        request=ChangerStatutDocumentSerializer,
        responses={200: DocumentSerializer, 400: OpenApiResponse(description="Transition interdite ou auto-validation."), 403: OpenApiResponse(description="Permission insuffisante.")},
    )
    @action(detail=True, methods=["post"], url_path="changer-statut")
    @transaction.atomic
    def changer_statut(self, request, pk=None):
        document = self.get_object()
        cible = request.data.get("statut")
        transitions = {
            Document.Statut.BROUILLON: Document.Statut.EN_INDEXATION,
            Document.Statut.EN_INDEXATION: Document.Statut.EN_CONTROLE,
            Document.Statut.EN_CONTROLE: Document.Statut.VALIDE,
            Document.Statut.VALIDE: Document.Statut.ARCHIVE,
        }
        if transitions.get(document.statut) != cible:
            raise ValidationError({"statut": ["Cette transition de statut n'est pas autorisée."]})
        if cible in {Document.Statut.VALIDE, Document.Statut.ARCHIVE} and document.lot_id:
            raise ValidationError(
                {"statut": ["Les documents d'un lot doivent suivre le workflow du lot."]}
            )
        if cible == Document.Statut.EN_CONTROLE and not document.versions.exists():
            raise ValidationError(
                {"statut": ["Un fichier doit être téléversé avant la transmission au contrôle."]}
            )
        if cible == Document.Statut.VALIDE and document.cree_par_id == request.user.pk:
            raise ValidationError({"statut": ["Vous ne pouvez pas valider un document que vous avez créé."]})
        if cible in {Document.Statut.VALIDE, Document.Statut.ARCHIVE}:
            action_audit = JournalAudit.Action.VALIDATION
        else:
            action_audit = JournalAudit.Action.MODIFICATION
        ancien = document.statut
        document.statut = cible
        document.save(update_fields=["statut"])
        journaliser_action(
            request, action_audit, "Document", document,
            {"ancien_statut": ancien, "nouveau_statut": cible},
        )
        return Response(DocumentSerializer(document).data)

    @extend_schema(
        tags=TAG_DOCUMENTS,
        summary="Refuser une fiche et la renvoyer en correction",
        description="Permission requise : `document.valider`. Réservé aux fiches hors lot transmises au contrôle; le motif est conservé dans le journal d’audit.",
        request=RejeterDocumentSerializer,
        responses={
            200: DocumentSerializer,
            400: OpenApiResponse(description="Fiche non contrôlable ou motif invalide."),
            403: OpenApiResponse(description="Permission insuffisante."),
        },
    )
    @action(detail=True, methods=["post"], url_path="rejeter")
    @transaction.atomic
    def rejeter(self, request, pk=None):
        document = self.get_object()
        if document.lot_id:
            raise ValidationError(
                {"document": ["Les documents d'un lot doivent être rejetés via son contrôle qualité."]}
            )
        if document.statut != Document.Statut.EN_CONTROLE:
            raise ValidationError(
                {"statut": ["Seule une fiche en contrôle peut être renvoyée en correction."]}
            )
        if document.cree_par_id == request.user.pk:
            raise ValidationError(
                {"document": ["Vous ne pouvez pas contrôler une fiche que vous avez créée."]}
            )
        serializer = RejeterDocumentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ancien = document.statut
        document.statut = Document.Statut.EN_INDEXATION
        document.save(update_fields=["statut"])
        journaliser_action(
            request,
            JournalAudit.Action.VALIDATION,
            "Document",
            document,
            {
                "evenement": "rejet_pour_correction",
                "ancien_statut": ancien,
                "nouveau_statut": document.statut,
                "motif": serializer.validated_data["motif"],
            },
        )
        return Response(DocumentSerializer(document).data)

    @extend_schema(
        tags=TAG_DOCUMENTS,
        summary="Vérifier l’intégrité du fichier courant",
        description="Permission requise : `document.consulter`. Recalcule l’empreinte SHA-256 du fichier courant.",
        responses=VerificationIntegriteSerializer,
    )
    @action(detail=True, methods=["get"], url_path="verifier-integrite")
    def verifier_integrite(self, request, pk=None):
        document = self.get_object()
        version = document.version_courante
        if version is None or not version.fichier:
            resultat = {"integre": False, "empreinte": ""}
            journaliser_action(
                request,
                JournalAudit.Action.CONSULTATION,
                "Document",
                document,
                {"evenement": "verification_integrite", "integre": False},
            )
            return Response(resultat)
        empreinte = version.calculer_empreinte()
        integre = empreinte == version.empreinte_sha256
        journaliser_action(
            request,
            JournalAudit.Action.CONSULTATION,
            "Document",
            document,
            {"evenement": "verification_integrite", "integre": integre},
        )
        return Response({"integre": integre, "empreinte": empreinte})

    @extend_schema(
        tags=TAG_DOCUMENTS,
        summary="Désarchiver un document",
        description="Réservé à l’Archiviste. Le document revient à l’état validé; son dossier et son emplacement sont conservés. Un motif est obligatoire et audité.",
        request=DesarchiverDocumentSerializer,
        responses={
            200: DocumentSerializer,
            400: OpenApiResponse(description="Document non archivé ou motif invalide."),
            403: OpenApiResponse(description="Action réservée à l’Archiviste."),
        },
    )
    @action(detail=True, methods=["post"], url_path="desarchiver")
    @transaction.atomic
    def desarchiver(self, request, pk=None):
        document = self.get_object()
        if document.statut != Document.Statut.ARCHIVE:
            raise ValidationError(
                {"statut": ["Seul un document archivé peut être désarchivé."]}
            )
        serializer = DesarchiverDocumentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        document.statut = Document.Statut.VALIDE
        document.save(update_fields=["statut"])
        journaliser_action(
            request,
            JournalAudit.Action.MODIFICATION,
            "Document",
            document,
            {
                "evenement": "desarchivage",
                "ancien_statut": Document.Statut.ARCHIVE,
                "nouveau_statut": Document.Statut.VALIDE,
                "motif": serializer.validated_data["motif"],
            },
        )
        return Response(DocumentSerializer(document).data)

    @extend_schema(
        tags=TAG_VERSIONS,
        summary="Lister ou téléverser une version",
        description="GET requiert `document.consulter`; POST requiert `document.modifier`. Upload multipart limité à 50 Mo, PDF/TIFF/JPG/PNG vérifiés par signature binaire.",
        request=VersionUploadSerializer,
        responses={200: PageVersionsSerializer, 201: VersionDocumentSerializer, 400: OpenApiResponse(description="Fichier ou commentaire invalide."), 413: OpenApiResponse(description="Fichier supérieur à 50 Mo.")},
    )
    @action(detail=True, methods=["get", "post"], url_path="versions")
    @transaction.atomic
    def versions(self, request, pk=None):
        document = self.get_object()
        if request.method == "GET":
            versions = document.versions.all()
            page = self.paginate_queryset(versions)
            data = VersionDocumentSerializer(
                page if page is not None else versions, many=True
            ).data
            return self.get_paginated_response(data) if page is not None else Response(data)
        if not document_modifiable_par_utilisateur(document, request.user):
            raise ConflitAPI(
                "Une fiche transmise au contrôle ou verrouillée ne peut pas être modifiée par ce rôle."
            )
        serializer = VersionUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        fichier = serializer.validated_data["fichier"]
        valider_fichier_televerse(fichier)
        document = Document.objects.select_for_update().get(pk=document.pk)
        numero = (document.versions.order_by("-numero_version").values_list("numero_version", flat=True).first() or 0) + 1
        version = VersionDocument.objects.create(
            document=document,
            numero_version=numero,
            fichier=fichier,
            courante=True,
        )
        commentaire = serializer.validated_data.get("commentaire", "")
        journaliser_creation(
            request,
            "VersionDocument",
            version,
            {"document_id": document.pk, "commentaire": commentaire},
        )
        if document.lot_id and document.lot.statut in {
            "en_cours",
            "a_reprendre",
        }:
            from apps.digitization.models import TacheOCR
            from apps.digitization.services import executer_ocr_arriere_plan

            tache = TacheOCR.objects.create(
                document=document,
                langue=TacheOCR.Langue.BILINGUE,
            )
            journaliser_creation(
                request,
                "TacheOCR",
                tache,
                {
                    "evenement": "ocr_demarre",
                    "document_id": document.pk,
                    "langue": tache.langue,
                },
            )
            transaction.on_commit(
                lambda task_id=tache.pk: executer_ocr_arriere_plan(task_id)
            )
        return Response(
            VersionDocumentSerializer(version).data,
            status=status.HTTP_201_CREATED,
        )


class VersionDownloadView(APIView):
    permission_classes = [IsAuthenticated, PermissionMetierRequise]
    permission_code = "document.telecharger"

    @extend_schema(
        tags=TAG_VERSIONS,
        summary="Télécharger une version",
        description="Permission requise : `document.telecharger`. Vérifie l’empreinte SHA-256 et écrit une ligne d’audit avant de transmettre le fichier.",
        responses={200: OpenApiResponse(description="Flux du fichier avec Content-Disposition."), 404: OpenApiResponse(description="Version absente ou document non visible."), 409: OpenApiResponse(description="Empreinte invalide; fichier non transmis.")},
    )
    def get(self, request, version_id):
        version = get_object_or_404(
            VersionDocument.objects.select_related(
                "document", "document__type_document", "document__dossier"
            ),
            pk=version_id,
        )
        document = get_object_or_404(
            documents_visibles(request.user), pk=version.document_id
        )
        if (
            not version.fichier
            or not version.fichier.storage.exists(version.fichier.name)
        ):
            raise NotFound("Le fichier de cette version n'est plus disponible.")
        empreinte = version.calculer_empreinte()
        if empreinte != version.empreinte_sha256:
            journaliser_action(
                request,
                JournalAudit.Action.MODIFICATION,
                "VersionDocument",
                version,
                {"alerte_integrite": True, "empreinte_attendue": version.empreinte_sha256, "empreinte_calculee": empreinte},
            )
            raise ConflitAPI("L’intégrité du fichier n’a pas pu être vérifiée.")
        journaliser_action(
            request,
            JournalAudit.Action.TELECHARGEMENT,
            "VersionDocument",
            version,
            {"document_id": document.pk, "numero_version": version.numero_version},
        )
        version.fichier.open("rb")
        content_type = mimetypes.guess_type(version.fichier.name)[0]
        response = FileResponse(
            version.fichier,
            content_type=content_type or "application/octet-stream",
        )
        response["Content-Disposition"] = content_disposition_header(
            True, os.path.basename(version.fichier.name)
        )
        return response


class VersionCouranteView(generics.GenericAPIView):
    permission_classes = [IsAuthenticated, PermissionMetierRequise]
    permission_code = "document.modifier"
    serializer_class = VersionDocumentSerializer

    @extend_schema(
        tags=TAG_VERSIONS,
        summary="Définir une version comme courante",
        description="Permission requise : `document.modifier`. La fiche doit être visible; la contrainte de base garantit une seule version courante.",
        responses={200: VersionDocumentSerializer, 404: OpenApiResponse(description="Version absente ou document non visible.")},
    )
    @transaction.atomic
    def post(self, request, version_id):
        version = get_object_or_404(
            VersionDocument.objects.select_related("document"), pk=version_id
        )
        document = get_object_or_404(
            documents_visibles(request.user), pk=version.document_id
        )
        if not document_modifiable_par_utilisateur(document, request.user):
            raise ConflitAPI(
                "Une fiche transmise au contrôle ou verrouillée ne peut pas être modifiée par ce rôle."
            )
        VersionDocument.objects.filter(
            document=version.document, courante=True
        ).exclude(pk=version.pk).update(courante=False)
        version.courante = True
        version.save(update_fields=["courante"])
        Document.objects.filter(pk=version.document_id).update(
            empreinte_sha256=version.empreinte_sha256
        )
        journaliser_modification(
            request, "VersionDocument", version, {"courante": True}
        )
        return Response(VersionDocumentSerializer(version).data)


class VersionPagesView(generics.GenericAPIView):
    permission_classes = [IsAuthenticated, PermissionMetierRequise]
    permission_code = "document.consulter"
    serializer_class = PageSerializer
    queryset = VersionDocument.objects.none()

    @extend_schema(
        tags=TAG_PAGES,
        summary="Lister les pages d’une version",
        description="Permission requise : `document.consulter`. La création de pages reste réservée à la chaîne de numérisation. `search` interroge le texte OCR avec la configuration PostgreSQL française.",
        parameters=[
            OpenApiParameter(
                name="search",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                description="Recherche plein texte dans la transcription OCR.",
            )
        ],
        responses=PagePagesSerializer,
    )
    def get(self, request, version_id):
        version = get_object_or_404(
            VersionDocument.objects.select_related("document"), pk=version_id
        )
        get_object_or_404(documents_visibles(request.user), pk=version.document_id)
        pages = version.pages.all()
        recherche = request.query_params.get("search", "").strip()
        if recherche:
            pages = pages.annotate(
                texte_recherche=SearchVector("texte_ocr", config="french")
            ).filter(
                texte_recherche=SearchQuery(recherche, config="french")
            )
        page = self.paginate_queryset(pages)
        data = PageSerializer(page if page is not None else pages, many=True).data
        return self.get_paginated_response(data) if page is not None else Response(data)


class PageViewSet(viewsets.GenericViewSet, mixins.RetrieveModelMixin, mixins.UpdateModelMixin):
    queryset = Page.objects.none()
    serializer_class = PageSerializer
    permission_classes = [IsAuthenticated, PermissionMetierRequise]
    http_method_names = ["get", "patch", "head", "options"]

    def get_permissions(self):
        self.permission_code = (
            "ocr.corriger"
            if self.action == "partial_update"
            else "document.consulter"
        )
        return super().get_permissions()

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Page.objects.none()
        visible_ids = documents_visibles(self.request.user).values_list("pk", flat=True)
        return Page.objects.filter(version__document_id__in=visible_ids).select_related(
            "version", "version__document"
        )

    @extend_schema(
        tags=TAG_PAGES,
        summary="Consulter une page",
        description="Permission requise : `document.consulter`. L’image se récupère via l’endpoint authentifié `/image/`.",
        responses=PageSerializer,
    )
    def retrieve(self, request, *args, **kwargs):
        return super().retrieve(request, *args, **kwargs)

    @extend_schema(
        tags=TAG_PAGES,
        summary="Corriger le texte OCR ou la rotation",
        description="Permission requise : `ocr.corriger`. La correction manuelle du texte OCR est auditée avec les anciennes et nouvelles valeurs tronquées à 500 caractères.",
        request=PageSerializer,
        responses={200: PageSerializer, 400: OpenApiResponse(description="Rotation ou texte invalide.")},
    )
    @transaction.atomic
    def partial_update(self, request, *args, **kwargs):
        page = self.get_object()
        if not document_modifiable_par_utilisateur(
            page.version.document, request.user
        ):
            raise ConflitAPI(
                "Le texte OCR ne peut pas être modifié après la transmission au contrôle."
            )
        ancien_texte = page.texte_ocr
        serializer = self.get_serializer(page, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        details = {"champs": list(request.data)}
        if "texte_ocr" in serializer.validated_data:
            details["texte_ocr_ancien"] = ancien_texte[:500]
            details["texte_ocr_nouveau"] = page.texte_ocr[:500]
        journaliser_modification(request, "Page", page, details)
        return Response(serializer.data)

    @extend_schema(
        tags=TAG_PAGES,
        summary="Afficher l’image d’une page",
        description="Permission requise : `document.consulter`. L’image n’est jamais exposée sur `/media/`.",
        responses={200: OpenApiResponse(description="Flux image authentifié."), 404: OpenApiResponse(description="Page ou image absente.")},
    )
    @action(detail=True, methods=["get"], url_path="image")
    def image(self, request, pk=None):
        page = self.get_object()
        if not page.image:
            raise NotFound("Cette page ne possède pas d’image.")
        journaliser_action(
            request,
            JournalAudit.Action.TELECHARGEMENT,
            "Page",
            page,
            {"type": "image"},
        )
        page.image.open("rb")
        return FileResponse(page.image.file, content_type="application/octet-stream")
