from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0004_profils_et_permissions_initiaux"),
    ]

    operations = [
        migrations.AlterField(
            model_name="utilisateur",
            name="langue",
            field=models.CharField(
                choices=[("fr", "Français"), ("ar", "العربية"), ("en", "English")],
                default="fr",
                max_length=2,
            ),
        ),
    ]
