from django.db import migrations


PERMISSIONS_ADMINISTRATEUR = {
    "utilisateurs.gerer",
    "roles.gerer",
    "permissions.gerer",
    "types_documents.gerer",
    "plan_classement.gerer",
    "sauvegardes.gerer",
    "supervision.consulter",
    "audit.consulter",
    "audit.exporter",
    "systeme.parametres.gerer",
    "type_document.consulter",
    "type_document.gerer",
    "document.consulter",
}


def limiter_permissions_administrateur(apps, schema_editor):
    Role = apps.get_model("accounts", "Role")
    Permission = apps.get_model("accounts", "Permission")
    database = schema_editor.connection.alias
    administrateur = Role.objects.using(database).filter(
        code="administrateur"
    ).first()
    if administrateur is None:
        return
    permissions_interdites = Permission.objects.using(database).exclude(
        code__in=PERMISSIONS_ADMINISTRATEUR
    )
    administrateur.permissions.remove(*permissions_interdites)


def restaurer_permissions_administrateur(apps, schema_editor):
    Role = apps.get_model("accounts", "Role")
    Permission = apps.get_model("accounts", "Permission")
    database = schema_editor.connection.alias
    administrateur = Role.objects.using(database).filter(
        code="administrateur"
    ).first()
    if administrateur is not None:
        administrateur.permissions.add(*Permission.objects.using(database).all())


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0014_administrateur_catalogue_complet"),
    ]

    operations = [
        migrations.RunPython(
            limiter_permissions_administrateur,
            restaurer_permissions_administrateur,
        ),
    ]
