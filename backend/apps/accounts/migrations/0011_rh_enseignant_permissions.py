from django.db import migrations


PERMISSIONS_RH = (
    "dossiers_personnel.consulter",
    "dossiers_personnel.gerer",
    "dossier.consulter",
    "dossier.gerer",
    "document.consulter",
    "document.creer",
    "document.modifier",
    "document.telecharger",
    "type_document.consulter",
)

PERMISSIONS_ENSEIGNANT_LECTURE = (
    "pv_notes.consulter",
    "document.consulter",
    "dossier.consulter",
    "type_document.consulter",
)


def configurer_permissions_rh_et_enseignant(apps, schema_editor):
    Role = apps.get_model("accounts", "Role")
    Permission = apps.get_model("accounts", "Permission")

    rh = Role.objects.filter(code="agent_rh").first()
    if rh is not None:
        perms_rh = Permission.objects.filter(code__in=PERMISSIONS_RH)
        if perms_rh.exists():
            rh.permissions.add(*perms_rh)

    enseignant = Role.objects.filter(code="enseignant").first()
    if enseignant is not None:
        perms_ens = Permission.objects.filter(code__in=PERMISSIONS_ENSEIGNANT_LECTURE)
        if perms_ens.exists():
            enseignant.permissions.add(*perms_ens)


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0010_direction_documents_lecture_seule"),
    ]

    operations = [
        migrations.RunPython(
            configurer_permissions_rh_et_enseignant,
            migrations.RunPython.noop,
        ),
    ]
