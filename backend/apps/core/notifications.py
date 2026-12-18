import uuid

from django.utils import timezone

from apps.accounts.models import Utilisateur
from .models import Notification


def notifier_utilisateur(
    utilisateur, sujet: str, message: str, *, expediteur=None
) -> None:
    if (
        utilisateur is None
        or not utilisateur.is_active
        or (
            expediteur is not None
            and expediteur.pk == utilisateur.pk
        )
    ):
        return
    Notification.objects.create(
        destinataire=utilisateur,
        expediteur=expediteur,
        canal=Notification.Canal.INTERNE,
        sujet=sujet[:200],
        message=message,
        date_envoi=timezone.now(),
    )


def notifier_role(
    role_code: str,
    sujet: str,
    message: str,
    *,
    expediteur=None,
    permission_code: str | None = None,
) -> None:
    destinataires = Utilisateur.objects.filter(
        is_active=True,
        roles__code=role_code,
    )
    if expediteur is not None:
        destinataires = destinataires.exclude(pk=expediteur.pk)
    if permission_code:
        destinataires = destinataires.filter(
            roles__permissions__code=permission_code
        )
    maintenant = timezone.now()
    groupe_id = uuid.uuid4()
    notifications = [
        Notification(
            destinataire=utilisateur,
            expediteur=expediteur,
            groupe_id=groupe_id,
            canal=Notification.Canal.INTERNE,
            sujet=sujet[:200],
            message=message,
            date_envoi=maintenant,
        )
        for utilisateur in destinataires.distinct()
    ]
    if notifications:
        Notification.objects.bulk_create(notifications)
