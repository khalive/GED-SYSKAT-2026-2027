from rest_framework import serializers

from .backup import chemin_archive_sauvegarde
from .models import (
    ConfigurationSysteme,
    Notification,
    PreferenceNotification,
    Sauvegarde,
)


class NotificationSerializer(serializers.ModelSerializer):
    destinataire_username = serializers.CharField(
        source="destinataire.username", read_only=True
    )
    expediteur_username = serializers.CharField(
        source="expediteur.username", read_only=True, allow_null=True
    )
    statut = serializers.SerializerMethodField()

    class Meta:
        model = Notification
        fields = (
            "id",
            "groupe_id",
            "type_evenement",
            "notification_origine",
            "canal",
            "sujet",
            "message",
            "destinataire",
            "destinataire_username",
            "expediteur",
            "expediteur_username",
            "lue",
            "statut",
            "date_envoi",
            "date_reception",
            "date_lecture",
        )
        read_only_fields = fields

    def get_statut(self, obj):
        if obj.lue:
            return "lu"
        if obj.date_reception is not None:
            return "recu"
        return "envoye"


class PreferenceNotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = PreferenceNotification
        fields = ("son_actif",)


class SauvegardeSerializer(serializers.ModelSerializer):
    lancee_par_username = serializers.CharField(
        source="lancee_par.username", read_only=True, allow_null=True
    )
    taille_octets = serializers.SerializerMethodField()
    telechargeable = serializers.SerializerMethodField()

    class Meta:
        model = Sauvegarde
        fields = (
            "id",
            "type",
            "date",
            "emplacement",
            "statut",
            "verifiee",
            "lancee_par",
            "lancee_par_username",
            "taille_octets",
            "telechargeable",
        )
        read_only_fields = fields

    def get_taille_octets(self, obj):
        chemin = chemin_archive_sauvegarde(obj)
        if chemin and chemin.exists():
            return chemin.stat().st_size
        return None

    def get_telechargeable(self, obj):
        chemin = chemin_archive_sauvegarde(obj)
        return bool(chemin and chemin.exists() and obj.statut == Sauvegarde.Statut.TERMINEE)


class ConfigurationSystemeSerializer(serializers.ModelSerializer):
    modifie_par_username = serializers.CharField(
        source="modifie_par.username", read_only=True, allow_null=True
    )

    class Meta:
        model = ConfigurationSysteme
        fields = (
            "nom_plateforme",
            "taille_max_fichier_mo",
            "retention_sauvegardes_jours",
            "sauvegarde_auto_active",
            "frequence_sauvegarde",
            "mode_maintenance",
            "date_modification",
            "modifie_par_username",
        )
        read_only_fields = ("date_modification", "modifie_par_username")
