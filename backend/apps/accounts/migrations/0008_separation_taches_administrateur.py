from django.db import migrations


def retirer_permissions_conflictuelles_administrateur(apps, schema_editor):
    Role = apps.get_model("accounts", "Role")
    Permission = apps.get_model("accounts", "Permission")
    database = schema_editor.connection.alias

    admin_role = Role.objects.using(database).filter(code="administrateur").first()
    if admin_role is not None:
        to_remove = Permission.objects.using(database).filter(
            code__in=[
                "lots.creer",
                "ocr.corriger",
                "lots.controle",
                "lots.valider",
                "lots.rejeter",
            ]
        )
        admin_role.permissions.remove(*to_remove)


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0007_changement_email_en_attente"),
        ("documents", "0005_permissions_api_documents"),
    ]

    operations = [
        migrations.RunPython(
            retirer_permissions_conflictuelles_administrateur,
            reverse_code=migrations.RunPython.noop,
        ),
    ]
