import os
import platform
from datetime import timedelta
from pathlib import Path

import django
from django.conf import settings
from django.db import connection
from django.db.models import Q
from django.http import FileResponse
from django.utils import timezone
from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.audit import journaliser
from apps.accounts.models import JournalAudit, Utilisateur
from apps.conservation.models import BordereauElimination
from apps.digitization.models import LotNumerisation, TacheOCR
from apps.digitization.services import lots_visibles, taches_ocr_visibles
from apps.documents.models import Document
from apps.documents.permissions import PermissionMetierRequise
from apps.documents.services import documents_visibles
from apps.workflow.models import DemandeDuplicata

from .backup import (
    chemin_archive_sauvegarde,
    creer_sauvegarde,
    dossier_sauvegardes,
    restaurer_sauvegarde,
)
from .models import ConfigurationSysteme, Notification, Sauvegarde
from .serializers import (
    ConfigurationSystemeSerializer,
    NotificationSerializer,
    SauvegardeSerializer,
)


class TableauBordAPIView(APIView):
    permission_classes = [IsAuthenticated, PermissionMetierRequise]
    permission_code = "tableau_bord.consulter"

    def get(self, request):
        periode = request.query_params.get("periode", "30")
        if periode not in {"7", "30", "90", "365", "all"}:
            periode = "30"

        debut = None
        if periode != "all":
            debut = timezone.now() - timedelta(days=int(periode))

        utilisateur = request.user
        donnees = {"periode": periode, "indicateurs": {}, "actions": []}

        if utilisateur.a_permission("document.consulter"):
            documents = documents_visibles(utilisateur)
            if debut:
                documents = documents.filter(date_creation__gte=debut)
            donnees["indicateurs"]["documents"] = {
                "total": documents.count(),
                "par_statut": [
                    {"statut": statut, "nombre": documents.filter(statut=statut).count()}
                    for statut in Document.Statut.values
                ],
            }

        if utilisateur.a_permission("lots.consulter"):
            lots = lots_visibles(utilisateur)
            if debut:
                lots = lots.filter(date_debut__gte=debut.date())
            donnees["indicateurs"]["lots"] = {
                "total": lots.count(),
                "a_traiter": lots.filter(
                    statut__in=(LotNumerisation.Statut.CREE, LotNumerisation.Statut.EN_COURS)
                ).count(),
            }

        permissions_demandes = (
            "demandes.creer", "demandes.suivre",
            "dossiers_etudiants.consulter", "duplicata.verifier",
            "demandes.valider", "paiements.verifier", "documents.generer",
        )
        peut_voir_demandes_personnelles = (
            utilisateur.type_utilisateur == "ancien_etudiant"
            and any(
                utilisateur.a_permission(code)
                for code in ("demandes.creer", "demandes.suivre")
            )
        )
        peut_voir_demandes_metier = any(
            utilisateur.a_permission(code) for code in permissions_demandes[2:]
        )
        if peut_voir_demandes_personnelles or peut_voir_demandes_metier:
            demandes = DemandeDuplicata.objects.all()
            if peut_voir_demandes_personnelles and not peut_voir_demandes_metier:
                demandes = demandes.filter(demandeur__utilisateur=utilisateur)
            if debut:
                demandes = demandes.filter(date_depot__isnull=False, date_depot__gte=debut)
            donnees["indicateurs"]["demandes"] = {
                "total": demandes.count(),
                "en_attente": demandes.filter(
                    statut__in=(
                        DemandeDuplicata.Statut.SOUMISE,
                        DemandeDuplicata.Statut.EN_VERIFICATION,
                        DemandeDuplicata.Statut.PAIEMENT_EN_ATTENTE,
                        DemandeDuplicata.Statut.EN_VALIDATION,
                    )
                ).count(),
            }

        if utilisateur.a_permission("eliminations.valider"):
            bordereaux = BordereauElimination.objects.all()
            if debut:
                bordereaux = bordereaux.filter(date_creation__gte=debut.date())
            donnees["indicateurs"]["bordereaux"] = {
                "total": bordereaux.count(),
                "a_valider": bordereaux.filter(
                    statut=BordereauElimination.Statut.BROUILLON
                ).count(),
            }

        if utilisateur.a_permission("ocr.consulter"):
            taches = taches_ocr_visibles(utilisateur)
            if debut:
                taches = taches.filter(Q(debut__gte=debut) | Q(fin__gte=debut))
            donnees["indicateurs"]["taches_ocr"] = {
                "total": taches.count(),
                "en_echec": taches.filter(statut=TacheOCR.Statut.ECHEC).count(),
            }

        actions = [
            ("documents", "documents", "/documents", utilisateur.a_permission("document.consulter")),
            ("numerisation", "numerisation", "/numerisation",
             utilisateur.a_permission("lots.consulter")),
            ("demandes", "demandes", "/demandes",
             any(utilisateur.a_permission(code) for code in permissions_demandes)),
            ("conservation", "conservation", "/conservation",
             any(utilisateur.a_permission(code) for code in (
                 "conservation.gerer", "emplacements.gerer",
                 "eliminations.etablir", "eliminations.valider",
                 "eliminations.executer",
             ))),
            ("utilisateurs", "utilisateurs", "/utilisateurs",
             utilisateur.a_permission("utilisateurs.gerer")),
            ("roles", "roles", "/roles",
             utilisateur.a_permission("utilisateurs.gerer")
             and utilisateur.a_permission("roles.gerer")),
            ("audit", "audit", "/audit", utilisateur.a_permission("audit.consulter")),
            ("sauvegardes", "sauvegardes", "/systeme",
             utilisateur.a_permission("sauvegardes.gerer")),
        ]
        donnees["actions"] = [
            {"code": code, "libelle": libelle, "route": route}
            for code, libelle, route, autorise in actions
            if autorise
        ]
        return Response(donnees)


class NotificationViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    serializer_class = NotificationSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Notification.objects.none()
        return Notification.objects.filter(
            destinataire=self.request.user
        ).order_by("-id")

    @action(detail=True, methods=["post"], url_path="lire")
    def lire(self, request, pk=None):
        notification = self.get_object()
        if not notification.lue:
            notification.marquer_lue()
        return Response(self.get_serializer(notification).data)

    @action(detail=False, methods=["post"], url_path="lire-toutes")
    def lire_toutes(self, request):
        self.get_queryset().filter(lue=False).update(lue=True)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=["get"], url_path="non-lues")
    def non_lues(self, request):
        return Response({"count": self.get_queryset().filter(lue=False).count()})


class SauvegardeViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    queryset = Sauvegarde.objects.select_related("lancee_par")
    serializer_class = SauvegardeSerializer
    permission_classes = [IsAuthenticated, PermissionMetierRequise]
    permission_code = "sauvegardes.gerer"

    @extend_schema(
        responses={201: SauvegardeSerializer},
    )
    @action(detail=False, methods=["post"])
    def lancer(self, request):
        type_sauvegarde = request.data.get("type") or Sauvegarde.TypeSauvegarde.COMPLETE
        sauvegarde = creer_sauvegarde(type_sauvegarde, request.user, request)
        return Response(
            self.get_serializer(sauvegarde).data,
            status=status.HTTP_201_CREATED,
        )

    @extend_schema(
        request=None,
        responses={200: OpenApiResponse(description="Restauration effectuée")},
    )
    @action(detail=True, methods=["post"])
    def restaurer(self, request, pk=None):
        sauvegarde = self.get_object()
        resultat = restaurer_sauvegarde(sauvegarde, request)
        return Response(
            {
                **resultat,
                "sauvegarde": self.get_serializer(sauvegarde).data,
            },
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["get"])
    def telecharger(self, request, pk=None):
        sauvegarde = self.get_object()
        chemin = chemin_archive_sauvegarde(sauvegarde)
        if not chemin or not chemin.exists():
            return Response(
                {"detail": "Archive introuvable sur le disque."},
                status=status.HTTP_404_NOT_FOUND,
            )
        return FileResponse(
            chemin.open("rb"),
            as_attachment=True,
            filename=chemin.name,
            content_type="application/zip",
        )


def _taille_dossier(chemin: Path) -> tuple[int, int]:
    if not chemin.exists():
        return 0, 0
    total = 0
    nb = 0
    for f in chemin.rglob("*"):
        if f.is_file():
            try:
                total += f.stat().st_size
                nb += 1
            except OSError:
                pass
    return total, nb


class SupervisionAPIView(APIView):
    permission_classes = [IsAuthenticated, PermissionMetierRequise]
    permission_code = "supervision.consulter"

    def get(self, request):
        bdd_ok = True
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
        except Exception:
            bdd_ok = False

        media_octets, media_fichiers = _taille_dossier(Path(settings.MEDIA_ROOT))
        backup_octets, backup_fichiers = _taille_dossier(dossier_sauvegardes())
        derniere = (
            Sauvegarde.objects.filter(statut=Sauvegarde.Statut.TERMINEE)
            .order_by("-date")
            .first()
        )
        derniere_data = SauvegardeSerializer(derniere).data if derniere else None

        return Response(
            {
                "bdd": {
                    "operationnelle": bdd_ok,
                    "moteur": settings.DATABASES["default"]["ENGINE"].rsplit(".", 1)[-1],
                    "nom": str(settings.DATABASES["default"].get("NAME", "")),
                },
                "stockage": {
                    "media_octets": media_octets,
                    "media_fichiers": media_fichiers,
                    "sauvegardes_octets": backup_octets,
                    "sauvegardes_fichiers": backup_fichiers,
                },
                "compteurs": {
                    "utilisateurs_total": Utilisateur.objects.count(),
                    "utilisateurs_actifs": Utilisateur.objects.filter(is_active=True).count(),
                    "documents_total": Document.objects.count(),
                    "lots_total": LotNumerisation.objects.count(),
                    "taches_ocr_echec": TacheOCR.objects.filter(
                        statut=TacheOCR.Statut.ECHEC
                    ).count(),
                    "evenements_audit": JournalAudit.objects.count(),
                    "sauvegardes_terminees": Sauvegarde.objects.filter(
                        statut=Sauvegarde.Statut.TERMINEE
                    ).count(),
                },
                "derniere_sauvegarde": derniere_data,
                "environnement": {
                    "python": platform.python_version(),
                    "django": django.get_version(),
                    "systeme": platform.system(),
                    "mode_maintenance": ConfigurationSysteme.obtenir().mode_maintenance,
                },
            }
        )


class ConfigurationSystemeAPIView(APIView):
    permission_classes = [IsAuthenticated, PermissionMetierRequise]
    permission_code = "systeme.parametres.gerer"

    def get(self, request):
        config = ConfigurationSysteme.obtenir()
        return Response(ConfigurationSystemeSerializer(config).data)

    def patch(self, request):
        config = ConfigurationSysteme.obtenir()
        serializer = ConfigurationSystemeSerializer(
            config, data=request.data, partial=True
        )
        serializer.is_valid(raise_exception=True)
        serializer.save(modifie_par=request.user)
        journaliser(
            request,
            JournalAudit.Action.MODIFICATION,
            utilisateur=request.user,
            entite="ConfigurationSysteme",
            id_cible=config.pk,
            details={"champs": list(serializer.validated_data.keys())},
        )
        return Response(serializer.data)
