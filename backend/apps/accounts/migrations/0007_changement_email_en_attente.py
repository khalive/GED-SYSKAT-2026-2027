from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0006_administrateur_tableau_bord"),
    ]

    operations = [
        migrations.CreateModel(
            name="ChangementEmailEnAttente",
            fields=[
                (
                    "id",
                    models.BigAutoField(
                        auto_created=True,
                        primary_key=True,
                        serialize=False,
                        verbose_name="ID",
                    ),
                ),
                ("nouvelle_adresse", models.EmailField(max_length=254)),
                ("empreinte_jeton", models.CharField(max_length=64, unique=True)),
                ("demande_le", models.DateTimeField()),
                (
                    "utilisateur",
                    models.OneToOneField(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="changement_email_en_attente",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
        ),
    ]
