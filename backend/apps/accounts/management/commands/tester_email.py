from django.conf import settings
from django.core.mail import send_mail
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = "Teste l'envoi SMTP configuré avec une adresse Gmail."

    def add_arguments(self, parser):
        parser.add_argument(
            "destinataire",
            nargs="?",
            help="Adresse destinataire. Par défaut, EMAIL_HOST_USER.",
        )

    def handle(self, *args, **options):
        destinataire = options["destinataire"] or settings.EMAIL_HOST_USER
        if not destinataire:
            raise CommandError(
                "Configurez EMAIL_HOST_USER dans backend/.env ou indiquez une adresse."
            )
        try:
            nombre = send_mail(
                subject="Test SMTP - GED ENG",
                message="Ce message confirme que l'envoi Gmail SMTP fonctionne.",
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[destinataire],
                fail_silently=False,
            )
        except Exception as exc:
            raise CommandError(f"Échec SMTP : {exc.__class__.__name__}") from exc
        if nombre != 1:
            raise CommandError("Le serveur SMTP a refusé l'envoi.")
        self.stdout.write(self.style.SUCCESS(f"E-mail envoyé à {destinataire}."))
