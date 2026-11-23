from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    BordereauEliminationViewSet,
    EmplacementPhysiqueViewSet,
    LigneBordereauViewSet,
    RegleConservationViewSet,
)

router = DefaultRouter()
router.register("regles-conservation", RegleConservationViewSet, basename="regle-conservation")
router.register("emplacements", EmplacementPhysiqueViewSet, basename="emplacement")
router.register("bordereaux-elimination", BordereauEliminationViewSet, basename="bordereau-elimination")
router.register("lignes-bordereaux", LigneBordereauViewSet, basename="ligne-bordereau")

urlpatterns = [path("", include(router.urls))]
