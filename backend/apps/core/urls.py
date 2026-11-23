from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import NotificationViewSet, SauvegardeViewSet, TableauBordAPIView

router = DefaultRouter()
router.register("notifications", NotificationViewSet, basename="notification")
router.register("sauvegardes", SauvegardeViewSet, basename="sauvegarde")

urlpatterns = [
    path("tableau-bord/", TableauBordAPIView.as_view(), name="tableau-bord"),
    path("", include(router.urls)),
]
