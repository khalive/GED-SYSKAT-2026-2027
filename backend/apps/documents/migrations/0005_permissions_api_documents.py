from django.db import migrations


PERMISSIONS = (
    ("type_document.consulter", "type_document", "consulter"),
    ("type_document.gerer", "type_document", "gerer"),
    ("dossier.consulter", "dossier", "consulter"),
    ("dossier.gerer", "dossier", "gerer"),
    ("document.consulter", "document", "consulter"),
    ("document.creer", "document", "creer"),
    ("document.modifier", "document", "modifier"),
    ("document.valider", "document", "valider"),
    ("document.telecharger", "document", "telecharger"),
    ("document.supprimer", "document", "supprimer"),
    ("lots.consulter", "lots", "consulter"),
    ("ocr.consulter", "ocr", "consulter"),
    ("ocr.lancer", "ocr", "lancer"),
)

ROLE_PERMISSIONS = {
    "administrateur": tuple(code for code, _, _ in PERMISSIONS)
    + ("lots.creer", "lots.controle", "lots.valider", "lots.rejeter", "ocr.corriger"),
    "operateur": (
        "type_document.consulter",
        "dossier.consulter",
        "document.consulter",
        "document.creer",
        "document.modifier",
        "lots.consulter",
        "ocr.consulter",
        "ocr.lancer",
    ),
    "archiviste": (
        "type_document.consulter",
        "type_document.gerer",
        "dossier.consulter",
        "dossier.gerer",
        "document.consulter",
        "document.creer",
        "document.modifier",
        "document.valider",
        "document.telecharger",
        "lots.consulter",
    ),
    "controleur": (
        "type_document.consulter",
        "dossier.consulter",
        "document.consulter",
        "document.valider",
        "lots.consulter",
    ),
    "scolarite": (
        "type_document.consulter",
        "dossier.consulter",
        "document.consulter",
        "document.telecharger",
    ),
    "direction": (
        "type_document.consulter",
        "dossier.consulter",
        "document.consulter",
        "document.valider",
    ),
    "auditeur": (
        "type_document.consulter",
        "dossier.consulter",
        "document.consulter",
    ),
}


def ajouter_permissions(apps, schema_editor):
    Permission = apps.get_model("accounts", "Permission")
    Role = apps.get_model("accounts", "Role")
    database = schema_editor.connection.alias
    permissions = {}

    for code, ressource, action in PERMISSIONS:
        permission, _ = Permission.objects.using(database).get_or_create(
            code=code,
            defaults={"ressource": ressource, "action": action},
        )
        permissions[code] = permission

    for role_code, permission_codes in ROLE_PERMISSIONS.items():
        role = Role.objects.using(database).filter(code=role_code).first()
        if role is not None:
            role.permissions.add(
                *[
                    permissions.get(code)
                    or Permission.objects.using(database).get(code=code)
                    for code in permission_codes
                ]
            )

class Migration(migrations.Migration):

    dependencies = [
        ("documents", "0004_dossier_roles_autorises"),
        ("accounts", "0004_profils_et_permissions_initiaux"),
    ]

    operations = [
        migrations.RunPython(ajouter_permissions, migrations.RunPython.noop),
    ]
