from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("documents", "0005_permissions_api_documents"),
    ]

    operations = [
        migrations.AlterField(
            model_name="document",
            name="statut",
            field=models.CharField(
                choices=[
                    ("brouillon", "Brouillon"),
                    ("en_indexation", "En indexation"),
                    ("en_controle", "En contrôle"),
                    ("valide", "Validé"),
                    ("rejete", "Rejeté"),
                    ("archive", "Archivé"),
                    ("a_eliminer", "À éliminer"),
                    ("elimine", "Éliminé"),
                ],
                db_index=True,
                default="brouillon",
                max_length=15,
            ),
        ),
    ]
