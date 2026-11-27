from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    ConfigurationSystemeAPIView,
    NotificationViewSet,
    SauvegardeViewSet,
    SupervisionAPIView,
    TableauBordAPIView,
)

router = DefaultRouter()
router.register("notifications", NotificationViewSet, basename="notification")
router.register("sauvegardes", SauvegardeViewSet, basename="sauvegarde")

urlpatterns = [
    path("tableau-bord/", TableauBordAPIView.as_view(), name="tableau-bord"),
    path("supervision/", SupervisionAPIView.as_view(), name="supervision"),
    path(
        "parametres-systeme/",
        ConfigurationSystemeAPIView.as_view(),
        name="parametres-systeme",
    ),
    path("", include(router.urls)),
]
