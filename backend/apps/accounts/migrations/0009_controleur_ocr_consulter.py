from django.db import migrations


def ajouter_ocr_consulter_controleur(apps, schema_editor):
    Role = apps.get_model("accounts", "Role")
    Permission = apps.get_model("accounts", "Permission")
    role = Role.objects.filter(code="controleur").first()
    perm = Permission.objects.filter(code="ocr.consulter").first()
    if role is not None and perm is not None:
        role.permissions.add(perm)


def retirer_ocr_consulter_controleur(apps, schema_editor):
    Role = apps.get_model("accounts", "Role")
    Permission = apps.get_model("accounts", "Permission")
    role = Role.objects.filter(code="controleur").first()
    perm = Permission.objects.filter(code="ocr.consulter").first()
    if role is not None and perm is not None:
        role.permissions.remove(perm)


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0008_separation_taches_administrateur"),
    ]

    operations = [
        migrations.RunPython(
            ajouter_ocr_consulter_controleur,
            retirer_ocr_consulter_controleur,
        ),
    ]
