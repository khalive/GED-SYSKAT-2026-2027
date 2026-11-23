import hashlib
import math
from urllib.parse import urlencode

from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.template.loader import render_to_string


def empreinte_jeton_email(token):
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def envoyer_confirmation_email(user, nouvelle_adresse, token):
    lien = (
        f"{settings.FRONTEND_URL.rstrip('/')}/confirmer-changement-email?"
        f"{urlencode({'token': token})}"
    )
    contexte = {
        "user": user,
        "nouvelle_adresse": nouvelle_adresse,
        "lien": lien,
        "validite_heures": max(1, math.ceil(settings.EMAIL_CHANGE_TIMEOUT / 3600)),
    }
    message = EmailMultiAlternatives(
        subject="Confirmez votre nouvelle adresse e-mail - GED ENG",
        body=render_to_string(
            "accounts/email_change_confirmation.txt",
            contexte,
        ),
        from_email=settings.DEFAULT_FROM_EMAIL,
        to=[nouvelle_adresse],
    )
    message.attach_alternative(
        render_to_string("accounts/email_change_confirmation.html", contexte),
        "text/html",
    )
    return message.send(fail_silently=False)
