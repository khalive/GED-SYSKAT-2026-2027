from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiExample, OpenApiResponse, extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.documents.permissions import PermissionMetierRequise
from apps.documents.services import types_visibles
from .models import ControleQualite, LotNumerisation, TacheOCR
from .permissions import RoleLot2ActeurRequis
from .serializers import (
    ArchivageLotSerializer,
    ChangerStatutLotSerializer,
    ControleQualiteSerializer,
    LotNumerisationSerializer,
    PageControlesQualiteSerializer,
    TacheOCRSerializer,
)
from .services import (
    archiver_lot,
    changer_statut_lot,
    creer_controle,
    creer_lot,
    creer_tache_ocr,
    importer_fichiers_dans_lot,
    lots_visibles,
    relancer_tache_ocr,
    taches_ocr_visibles,
)


TAG_LOTS = ["Numérisation - Lots"]
TAG_CONTROLES = ["Numérisation - Contrôle qualité"]
TAG_OCR = ["Numérisation - OCR"]


class LotNumerisationViewSet(
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    queryset = LotNumerisation.objects.none()
    serializer_class = LotNumerisationSerializer
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    permission_classes = [
        IsAuthenticated,
        RoleLot2ActeurRequis,
        PermissionMetierRequise,
    ]
    filterset_fields = ["statut", "operateur", "date_debut"]
    search_fields = ["numero_lot", "operateur__username"]
    ordering_fields = ["numero_lot", "date_debut", "statut"]
    ordering = ["-date_debut", "numero_lot"]

    def get_permissions(self):
        cible = self.request.data.get("statut")
        if self.action in {"list", "retrieve"}:
            self.permission_code = "lots.consulter"
        elif self.action in {"create", "importer"}:
            self.permission_code = "lots.creer"
        elif self.action == "archiver":
            self.permission_code = "documents.classer"
        elif self.action == "changer_statut":
            self.permission_code = (
                "lots.creer"
                if cible == LotNumerisation.Statut.EN_CONTROLE
                else "lots.creer"
            )
        else:
            self.permission_code = "lots.consulter"
        return super().get_permissions()

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return LotNumerisation.objects.none()
        return lots_visibles(self.request.user)

    def perform_create(self, serializer):
        creer_lot(serializer, self.request.user, self.request)

    @extend_schema(
        tags=TAG_LOTS,
        summary="Lister les lots de numérisation",
        description="Permission requise : `lots.consulter`. Un opérateur voit ses lots; les rôles de contrôle voient tous les lots.",
        responses=LotNumerisationSerializer(many=True),
    )
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)

    @extend_schema(
        tags=TAG_LOTS,
        summary="Créer un lot de numérisation",
        description="Permission requise : `lots.creer`. L’opérateur connecté et le statut initial sont attribués par le serveur.",
        request=LotNumerisationSerializer,
        responses={201: LotNumerisationSerializer, 400: OpenApiResponse(description="Numéro de lot déjà utilisé ou données invalides.")},
        examples=[
            OpenApiExample(
                "Nouveau lot",
                value={"numero_lot": "LOT-2026-001", "date_debut": "2026-11-17", "nb_documents_prevus": 25},
                request_only=True,
            )
        ],
    )
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    @extend_schema(
        tags=TAG_LOTS,
        summary="Consulter un lot",
        description="Permission requise : `lots.consulter`.",
        responses=LotNumerisationSerializer,
    )
    def retrieve(self, request, *args, **kwargs):
        return super().retrieve(request, *args, **kwargs)

    @extend_schema(
        tags=TAG_LOTS,
        summary="Faire avancer un lot",
        description="Permission `lots.creer` pour démarrer ou soumettre au contrôle. Les décisions de validation ou rejet passent par l’API de contrôle qualité.",
        request=ChangerStatutLotSerializer,
        responses={200: LotNumerisationSerializer, 400: OpenApiResponse(description="Transition interdite."), 403: OpenApiResponse(description="Permission insuffisante.")},
    )
    @action(detail=True, methods=["post"], url_path="changer-statut")
    def changer_statut(self, request, pk=None):
        lot = self.get_object()
        lot = changer_statut_lot(lot, request.data.get("statut"), request)
        return Response(self.get_serializer(lot).data)

    @extend_schema(
        tags=TAG_LOTS,
        summary="Importer des documents dans un lot",
        description="Permission requise : `lots.creer`. `type_document` doit désigner un type visible pour l’opérateur. Importe un ou plusieurs fichiers et déclenche l'OCR en arrière-plan.",
        responses={201: OpenApiResponse(description="Documents importés avec succès.")},
    )
    @action(detail=True, methods=["post"], url_path="importer", parser_classes=[MultiPartParser, FormParser])
    def importer(self, request, pk=None):
        lot = self.get_object()
        fichiers = request.FILES.getlist("fichiers") or request.FILES.getlist("fichier")
        if not fichiers and "fichier" in request.FILES:
            fichiers = [request.FILES["fichier"]]
        if not fichiers:
            raise ValidationError({"fichier": ["Aucun fichier n'a été fourni pour l'import."]})
        try:
            type_document_id = int(request.data.get("type_document"))
        except (TypeError, ValueError):
            raise ValidationError(
                {"type_document": ["Sélectionnez un type de document valide."]}
            )
        type_document = get_object_or_404(
            types_visibles(request.user), pk=type_document_id
        )
        docs = importer_fichiers_dans_lot(lot, fichiers, type_document, request)
        lot.refresh_from_db()
        return Response(
            {
                "detail": f"{len(docs)} document(s) importé(s).",
                "nb_documents_importes": lot.nb_documents_importes,
                "progression": lot.calculer_progression(),
                "statut": lot.statut,
            },
            status=status.HTTP_201_CREATED,
        )

    @extend_schema(
        tags=TAG_LOTS,
        summary="Archiver les documents d'un lot validé",
        description="Réservé à l'Archiviste. Le lot doit être validé; tous ses documents doivent l'être, disposer d'une règle de conservation et recevoir un dossier ainsi qu'un emplacement.",
        request=ArchivageLotSerializer,
        responses={200: OpenApiResponse(description="Lot archivé.")},
    )
    @action(detail=True, methods=["post"], url_path="archiver")
    def archiver(self, request, pk=None):
        lot = self.get_object()
        nb = archiver_lot(lot, request)
        return Response(
            {
                "detail": f"{nb} document(s) archivé(s).",
                "nb_documents_archives": nb,
                "lot": self.get_serializer(lot).data,
            }
        )


class ControlesQualiteView(APIView):
    lot2_role_requis = "controleur"
    permission_classes = [
        IsAuthenticated,
        RoleLot2ActeurRequis,
        PermissionMetierRequise,
    ]

    def get_permissions(self):
        decision = self.request.data.get("decision")
        if self.request.method == "GET":
            self.permission_code = "lots.consulter"
        elif decision == ControleQualite.Decision.CONFORME:
            self.permission_code = "lots.valider"
        elif decision == ControleQualite.Decision.REJETE:
            self.permission_code = "lots.rejeter"
        else:
            self.permission_code = "lots.controle"
        return super().get_permissions()

    def obtenir_lot(self, lot_id, utilisateur):
        return get_object_or_404(lots_visibles(utilisateur), pk=lot_id)

    @extend_schema(
        tags=TAG_CONTROLES,
        summary="Lister les contrôles d’un lot",
        description="Permission requise : `lots.consulter`.",
        responses=PageControlesQualiteSerializer,
    )
    def get(self, request, lot_id):
        lot = self.obtenir_lot(lot_id, request.user)
        controles = lot.controles.select_related("controleur")
        from rest_framework.pagination import PageNumberPagination

        paginator = PageNumberPagination()
        page = paginator.paginate_queryset(controles, request, view=self)
        return paginator.get_paginated_response(
            ControleQualiteSerializer(page, many=True).data
        )

    @extend_schema(
        tags=TAG_CONTROLES,
        summary="Enregistrer une décision de contrôle qualité",
        description="`lots.valider` pour conforme, `lots.rejeter` pour rejeté ou `lots.controle` pour à reprendre. L’opérateur ne peut pas contrôler son propre lot.",
        request=ControleQualiteSerializer,
        responses={
            201: ControleQualiteSerializer,
            400: OpenApiResponse(description="Taux invalide, lot non contrôlable ou séparation des tâches violée."),
            404: OpenApiResponse(description="Lot absent."),
            409: OpenApiResponse(description="Le lot n’est pas en contrôle."),
        },
        examples=[
            OpenApiExample(
                "Contrôle conforme",
                value={"taux_conformite": 98.5, "decision": "conforme", "commentaire": "Échantillon conforme."},
                request_only=True,
            )
        ],
    )
    def post(self, request, lot_id):
        lot = self.obtenir_lot(lot_id, request.user)
        serializer = ControleQualiteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        controle = creer_controle(serializer, lot, request.user, request)
        return Response(
            ControleQualiteSerializer(controle).data,
            status=status.HTTP_201_CREATED,
        )


class TacheOCRViewSet(
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    queryset = TacheOCR.objects.none()
    serializer_class = TacheOCRSerializer
    permission_classes = [
        IsAuthenticated,
        RoleLot2ActeurRequis,
        PermissionMetierRequise,
    ]
    filterset_fields = ["document", "langue", "statut"]
    search_fields = ["document__reference", "document__titre"]
    ordering_fields = ["id", "statut", "langue"]
    ordering = ["-id"]

    def get_permissions(self):
        self.permission_code = (
            "ocr.lancer"
            if self.action in {"create", "relancer"}
            else "ocr.consulter"
        )
        return super().get_permissions()

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return TacheOCR.objects.none()
        return taches_ocr_visibles(self.request.user)

    def perform_create(self, serializer):
        creer_tache_ocr(serializer, self.request.user, self.request)

    @extend_schema(
        tags=TAG_OCR,
        summary="Lister les tâches OCR",
        description="Permission requise : `ocr.consulter`. Le contenu des documents suit les mêmes restrictions de confidentialité que l’API documents.",
        responses=TacheOCRSerializer(many=True),
    )
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)

    @extend_schema(
        tags=TAG_OCR,
        summary="Créer une tâche OCR",
        description="Permission requise : `ocr.lancer`. Crée une tâche en attente; aucun moteur OCR n’est exécuté par cette API.",
        request=TacheOCRSerializer,
        responses={201: TacheOCRSerializer, 400: OpenApiResponse(description="Document ou langue invalide."), 404: OpenApiResponse(description="Document absent ou non visible.")},
        examples=[
            OpenApiExample(
                "Tâche OCR",
                value={"document": 12, "langue": "ara+fra"},
                request_only=True,
            )
        ],
    )
    @extend_schema(
        tags=TAG_OCR,
        summary="Consulter une tâche OCR",
        description="Permission requise : `ocr.consulter`.",
        responses=TacheOCRSerializer,
    )
    def retrieve(self, request, *args, **kwargs):
        return super().retrieve(request, *args, **kwargs)

    @extend_schema(
        tags=TAG_OCR,
        summary="Relancer une tâche OCR",
        description="Permission requise : `ocr.lancer`. Seules les tâches terminées ou en échec peuvent être relancées.",
        responses={200: TacheOCRSerializer, 404: OpenApiResponse(description="Tâche absente ou document non visible."), 409: OpenApiResponse(description="Tâche non relançable.")},
    )
    @action(detail=True, methods=["post"], url_path="relancer")
    def relancer(self, request, pk=None):
        tache = self.get_object()
        tache = relancer_tache_ocr(tache, request)
        return Response(self.get_serializer(tache).data)
