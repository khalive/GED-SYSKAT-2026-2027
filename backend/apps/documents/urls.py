from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    DocumentViewSet,
    DossierViewSet,
    PageViewSet,
    TypeDocumentViewSet,
    VersionCouranteView,
    VersionDownloadView,
    VersionPagesView,
)

router = DefaultRouter()
router.register("types-documents", TypeDocumentViewSet, basename="type-document")
router.register("dossiers", DossierViewSet, basename="dossier")
router.register("documents", DocumentViewSet, basename="document")
router.register("pages", PageViewSet, basename="page")

urlpatterns = [
    path("", include(router.urls)),
    path(
        "versions/<int:version_id>/telecharger/",
        VersionDownloadView.as_view(),
        name="version-telecharger",
    ),
    path(
        "versions/<int:version_id>/definir-courante/",
        VersionCouranteView.as_view(),
        name="version-definir-courante",
    ),
    path(
        "versions/<int:version_id>/pages/",
        VersionPagesView.as_view(),
        name="version-pages",
    ),
]
