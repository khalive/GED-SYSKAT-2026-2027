import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone


class Notification(models.Model):
    """Message destiné à un utilisateur (e-mail, SMS ou interne)."""

    class Canal(models.TextChoices):
        EMAIL = "email", "E-mail"
        SMS = "sms", "SMS"
        INTERNE = "interne", "Dans l'application"

    class TypeEvenement(models.TextChoices):
        MESSAGE = "message", "Message"
        ACCUSE_LECTURE = "accuse_lecture", "Accusé de lecture"

    destinataire = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="notifications",
    )
    expediteur = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="notifications_envoyees",
    )
    groupe_id = models.UUIDField(default=uuid.uuid4, db_index=True)
    type_evenement = models.CharField(
        max_length=20,
        choices=TypeEvenement.choices,
        default=TypeEvenement.MESSAGE,
    )
    notification_origine = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="accuses_lecture",
    )
    canal = models.CharField(max_length=10, choices=Canal.choices, default=Canal.INTERNE)
    sujet = models.CharField(max_length=200)
    message = models.TextField()
    lue = models.BooleanField(default=False)
    date_envoi = models.DateTimeField(null=True, blank=True)
    date_reception = models.DateTimeField(null=True, blank=True)
    date_lecture = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-id"]

    def __str__(self):
        return f"{self.sujet} -> {self.destinataire}"

    def envoyer(self):
        """Enregistre l'envoi. L'envoi réel (SMTP, SMS) sera branché plus tard."""
        self.date_envoi = timezone.now()
        self.save(update_fields=["date_envoi"])

    def marquer_lue(self, date_lecture=None):
        if self.lue:
            return False

        self.lue = True
        self.date_lecture = date_lecture or timezone.now()
        self.save(update_fields=["lue", "date_lecture"])

        if (
            self.expediteur_id
            and self.expediteur_id != self.destinataire_id
            and self.type_evenement == self.TypeEvenement.MESSAGE
        ):
            identite = self.destinataire.get_full_name() or self.destinataire.username
            Notification.objects.create(
                destinataire=self.expediteur,
                sujet="Accusé de lecture",
                message=f"{identite} a lu votre notification « {self.sujet} ».",
                canal=self.Canal.INTERNE,
                type_evenement=self.TypeEvenement.ACCUSE_LECTURE,
                notification_origine=self,
                groupe_id=self.groupe_id,
                date_envoi=self.date_lecture,
            )
        return True


class PreferenceNotification(models.Model):
    utilisateur = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="preference_notification",
    )
    son_actif = models.BooleanField(default=False)

    def __str__(self):
        return f"Préférences de notification : {self.utilisateur}"


class Sauvegarde(models.Model):
    """Registre des sauvegardes du système."""

    class TypeSauvegarde(models.TextChoices):
        COMPLETE = "complete", "Complète"
        BASE_DONNEES = "base_donnees", "Base de données"
        FICHIERS = "fichiers", "Fichiers"

    class Statut(models.TextChoices):
        EN_COURS = "en_cours", "En cours"
        TERMINEE = "terminee", "Terminée"
        ECHEC = "echec", "Échec"

    type = models.CharField(max_length=15, choices=TypeSauvegarde.choices)
    date = models.DateTimeField(default=timezone.now)
    emplacement = models.CharField(max_length=300, blank=True)
    statut = models.CharField(
        max_length=10, choices=Statut.choices, default=Statut.EN_COURS
    )
    verifiee = models.BooleanField(default=False)
    lancee_par = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="sauvegardes",
    )

    class Meta:
        ordering = ["-date"]

    def __str__(self):
        return f"Sauvegarde {self.get_type_display()} du {self.date:%d/%m/%Y %H:%M}"


class ConfigurationSysteme(models.Model):
    """Paramètres globaux de la plateforme GED (singleton)."""

    class FrequenceSauvegarde(models.TextChoices):
        QUOTIDIENNE = "quotidienne", "Quotidienne"
        HEBDOMADAIRE = "hebdomadaire", "Hebdomadaire"
        MENSUELLE = "mensuelle", "Mensuelle"

    nom_plateforme = models.CharField(max_length=120, default="GED ENG")
    taille_max_fichier_mo = models.PositiveIntegerField(default=25)
    retention_sauvegardes_jours = models.PositiveIntegerField(default=30)
    sauvegarde_auto_active = models.BooleanField(default=True)
    frequence_sauvegarde = models.CharField(
        max_length=20,
        choices=FrequenceSauvegarde.choices,
        default=FrequenceSauvegarde.QUOTIDIENNE,
    )
    mode_maintenance = models.BooleanField(default=False)
    date_modification = models.DateTimeField(auto_now=True)
    modifie_par = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="configurations_modifiees",
    )

    class Meta:
        verbose_name = "Configuration système"

    @classmethod
    def obtenir(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj