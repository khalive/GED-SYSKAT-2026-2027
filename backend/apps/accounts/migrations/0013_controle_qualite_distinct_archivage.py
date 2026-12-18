from django.db import migrations


PERMISSIONS_ARCHIVISTE = (
    "document.creer",
    "document.modifier",
    "document.valider",
    "type_document.gerer",
)


def separer_controle_et_archivage(apps, schema_editor):
    Role = apps.get_model("accounts", "Role")
    Permission = apps.get_model("accounts", "Permission")
    database = schema_editor.connection.alias
    archiviste = Role.objects.using(database).filter(code="archiviste").first()
    if archiviste is not None:
        permissions = Permission.objects.using(database).filter(
            code__in=PERMISSIONS_ARCHIVISTE
        )
        archiviste.permissions.remove(*permissions)


def restaurer_controle_et_archivage(apps, schema_editor):
    Role = apps.get_model("accounts", "Role")
    Permission = apps.get_model("accounts", "Permission")
    database = schema_editor.connection.alias
    archiviste = Role.objects.using(database).filter(code="archiviste").first()
    if archiviste is not None:
        permissions = Permission.objects.using(database).filter(
            code__in=PERMISSIONS_ARCHIVISTE
        )
        archiviste.permissions.add(*permissions)


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0012_fusion_roles_administratifs"),
        ("documents", "0006_document_statut_rejete"),
    ]

    operations = [
        migrations.RunPython(
            separer_controle_et_archivage,
            restaurer_controle_et_archivage,
        ),
    ]
