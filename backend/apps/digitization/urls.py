from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import ControlesQualiteView, LotNumerisationViewSet, TacheOCRViewSet

router = DefaultRouter()
router.register("lots-numerisation", LotNumerisationViewSet, basename="lot-numerisation")
router.register("taches-ocr", TacheOCRViewSet, basename="tache-ocr")

urlpatterns = [
    path("", include(router.urls)),
    path(
        "lots-numerisation/<int:lot_id>/controles/",
        ControlesQualiteView.as_view(),
        name="lot-controles",
    ),
]
