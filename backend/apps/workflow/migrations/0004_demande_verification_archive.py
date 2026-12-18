from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("workflow", "0003_paiement_date_creation_paiement_date_mise_a_jour_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="demandeduplicata",
            name="verification_archive",
            field=models.CharField(
                blank=True,
                choices=[
                    ("trouvee", "Document retrouvé"),
                    ("introuvable", "Document introuvable"),
                    ("archive_non_validee", "Archive non validée"),
                    ("ambigue", "Plusieurs documents correspondent"),
                    ("erreur", "Vérification indisponible"),
                ],
                max_length=24,
            ),
        ),
        migrations.AddField(
            model_name="demandeduplicata",
            name="date_verification_archive",
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
