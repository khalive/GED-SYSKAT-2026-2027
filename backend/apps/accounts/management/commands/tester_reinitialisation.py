from django.core.management.base import BaseCommand, CommandError

from apps.accounts.models import Utilisateur
from apps.accounts.password_reset import envoyer_lien_reinitialisation


class Command(BaseCommand):
    help = "Envoie un vrai lien de réinitialisation à un compte utilisateur actif."

    def add_arguments(self, parser):
        parser.add_argument("email", help="Adresse e-mail exacte du compte GED")

    def handle(self, *args, **options):
        email = options["email"].strip()
        user = Utilisateur.objects.filter(email__iexact=email, is_active=True).first()
        if user is None:
            raise CommandError(
                "Aucun compte actif n'utilise cette adresse e-mail."
            )
        try:
            nombre = envoyer_lien_reinitialisation(user)
        except Exception as exc:
            raise CommandError(f"Échec SMTP : {exc.__class__.__name__}") from exc
        if nombre != 1:
            raise CommandError("Gmail a refusé l'envoi du lien.")
        self.stdout.write(
            self.style.SUCCESS(
                f"Lien de réinitialisation envoyé à {email}."
            )
        )
