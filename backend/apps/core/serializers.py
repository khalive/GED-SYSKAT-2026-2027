from rest_framework import serializers

from .models import Notification, Sauvegarde


class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = ("id", "canal", "sujet", "message", "lue", "date_envoi")
        read_only_fields = fields


class SauvegardeSerializer(serializers.ModelSerializer):
    lancee_par_username = serializers.CharField(
        source="lancee_par.username", read_only=True, allow_null=True
    )

    class Meta:
        model = Sauvegarde
        fields = (
            "id", "type", "date", "emplacement", "statut", "verifiee",
            "lancee_par", "lancee_par_username",
        )
        read_only_fields = fields
