from django.db import migrations


PERMISSIONS_RETIREES = (
    "document.creer",
    "document.modifier",
    "document.supprimer",
    "document.valider",
    "dossier.gerer",
    "type_document.gerer",
    "ocr.corriger",
)

PERMISSIONS_LECTURE = (
    "document.consulter",
    "dossier.consulter",
    "type_document.consulter",
)


def restreindre_direction_lecture_seule(apps, schema_editor):
    Role = apps.get_model("accounts", "Role")
    Permission = apps.get_model("accounts", "Permission")

    direction = Role.objects.filter(code="direction").first()
    if direction is None:
        return

    a_retirer = Permission.objects.filter(code__in=PERMISSIONS_RETIREES)
    if a_retirer.exists():
        direction.permissions.remove(*a_retirer)

    a_garantir = Permission.objects.filter(code__in=PERMISSIONS_LECTURE)
    if a_garantir.exists():
        direction.permissions.add(*a_garantir)


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0009_controleur_ocr_consulter"),
    ]

    operations = [
        migrations.RunPython(
            restreindre_direction_lecture_seule,
            migrations.RunPython.noop,
        ),
    ]
