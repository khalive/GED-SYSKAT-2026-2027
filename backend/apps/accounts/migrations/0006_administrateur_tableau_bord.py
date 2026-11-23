from django.db import migrations


def ajouter_permission_tableau_bord(apps, schema_editor):
    Role = apps.get_model("accounts", "Role")
    Permission = apps.get_model("accounts", "Permission")
    database = schema_editor.connection.alias

    role = Role.objects.using(database).filter(code="administrateur").first()
    permission = Permission.objects.using(database).filter(
        code="tableau_bord.consulter"
    ).first()
    if role is not None and permission is not None:
        Role.permissions.through.objects.using(database).get_or_create(
            role_id=role.pk,
            permission_id=permission.pk,
        )


def retirer_permission_tableau_bord(apps, schema_editor):
    Role = apps.get_model("accounts", "Role")
    Permission = apps.get_model("accounts", "Permission")
    database = schema_editor.connection.alias

    role = Role.objects.using(database).filter(code="administrateur").first()
    permission = Permission.objects.using(database).filter(
        code="tableau_bord.consulter"
    ).first()
    if role is not None and permission is not None:
        Role.permissions.through.objects.using(database).filter(
            role_id=role.pk,
            permission_id=permission.pk,
        ).delete()


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0005_utilisateur_english_language"),
    ]

    operations = [
        migrations.RunPython(
            ajouter_permission_tableau_bord,
            retirer_permission_tableau_bord,
        ),
    ]
