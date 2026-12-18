from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    DemandeDuplicataViewSet,
    DemandePaiementAPIView,
    DocumentGenereViewSet,
    EtapeWorkflowViewSet,
    PaiementViewSet,
    PieceJustificativeViewSet,
)

router = DefaultRouter()
router.register("demandes-duplicata", DemandeDuplicataViewSet, basename="demande-duplicata")
router.register("pieces-justificatives", PieceJustificativeViewSet, basename="piece-justificative")
router.register("paiements", PaiementViewSet, basename="paiement")
router.register("etapes-workflow", EtapeWorkflowViewSet, basename="etape-workflow")
router.register("documents-generes", DocumentGenereViewSet, basename="document-genere")

urlpatterns = [
    path("demandes/<int:pk>/paiement/", DemandePaiementAPIView.as_view(), name="demande-paiement"),
    path("", include(router.urls)),
]
