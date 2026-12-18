from django.db import migrations


def accorder_catalogue_complet(apps, schema_editor):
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
        ("accounts", "0013_controle_qualite_distinct_archivage"),
    ]

    operations = [
        migrations.RunPython(
            accorder_catalogue_complet,
            migrations.RunPython.noop,
        ),
    ]
