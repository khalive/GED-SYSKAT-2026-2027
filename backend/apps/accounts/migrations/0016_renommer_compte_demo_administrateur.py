from django.db import migrations
from django.db.migrations.exceptions import IrreversibleError


ANCIEN_IDENTIFIANT = "ged-demo-superadmin"
NOUVEL_IDENTIFIANT = "ged-demo-administrateur"
ANCIEN_EMAIL = f"{ANCIEN_IDENTIFIANT}@example.test"
NOUVEL_EMAIL = f"{NOUVEL_IDENTIFIANT}@example.test"
OPERATION_FUSION = "fusion_compte_demo_administrateur"


def _fusionner_references_utilisateur(apps, database, ancien, nouveau):
    label_utilisateur = "accounts.utilisateur"
    for modele in apps.get_models(include_auto_created=True):
        for champ in modele._meta.fields:
            if not (
                champ.is_relation
                and champ.remote_field
                and champ.remote_field.model._meta.label_lower == label_utilisateur
            ):
                continue
            references_anciennes = modele.objects.using(database).filter(
                **{champ.attname: ancien.pk}
            )
            if not references_anciennes.exists():
                continue
            if modele._meta.auto_created:
                for reference in references_anciennes:
                    criteres = {
                        champ_concret.attname: (
                            nouveau.pk
                            if champ_concret == champ
                            else getattr(reference, champ_concret.attname)
                        )
                        for champ_concret in modele._meta.concrete_fields
                        if not champ_concret.primary_key
                    }
                    doublon = modele.objects.using(database).filter(**criteres).exists()
                    if doublon:
                        reference.delete(using=database)
                    else:
                        modele.objects.using(database).filter(
                            pk=reference.pk
                        ).update(**{champ.attname: nouveau.pk})
                continue
            if champ.one_to_one and modele.objects.using(database).filter(
                **{champ.attname: nouveau.pk}
            ).exists():
                raise RuntimeError(
                    f"Fusion impossible : les deux comptes possèdent une relation "
                    f"unique vers {modele._meta.label}.{champ.name}."
                )
            references_anciennes.update(**{champ.attname: nouveau.pk})


def renommer_compte_demo(apps, schema_editor):
    Utilisateur = apps.get_model("accounts", "Utilisateur")
    Instantane = apps.get_model("accounts", "RoleMigrationSnapshot")
    database = schema_editor.connection.alias
    ancien = Utilisateur.objects.using(database).filter(
        username__iexact=ANCIEN_IDENTIFIANT
    ).first()
    if ancien is None:
        return
    nouveau = Utilisateur.objects.using(database).filter(
        username__iexact=NOUVEL_IDENTIFIANT
    ).first()

    if nouveau is not None:
        _fusionner_references_utilisateur(apps, database, ancien, nouveau)
        Instantane.objects.using(database).create(
            operation=OPERATION_FUSION,
            payload={"ancien_id": ancien.pk, "nouveau_id": nouveau.pk},
        )
        ancien.delete(using=database)
        return

    nouvel_email = (
        NOUVEL_EMAIL
        if ancien.email.casefold() == ANCIEN_EMAIL.casefold()
        else ancien.email
    )
    if Utilisateur.objects.using(database).exclude(pk=ancien.pk).filter(
        email__iexact=nouvel_email
    ).exists():
        raise RuntimeError("L'adresse e-mail de démonstration est déjà utilisée.")

    ancien.username = NOUVEL_IDENTIFIANT
    ancien.email = nouvel_email
    ancien.save(using=database, update_fields=["username", "email"])


def restaurer_compte_demo(apps, schema_editor):
    Utilisateur = apps.get_model("accounts", "Utilisateur")
    Instantane = apps.get_model("accounts", "RoleMigrationSnapshot")
    database = schema_editor.connection.alias
    if Instantane.objects.using(database).filter(
        operation=OPERATION_FUSION
    ).exists():
        raise IrreversibleError(
            "La fusion de deux comptes Administrateur a transféré des historiques; "
            "cette migration ne peut pas être annulée."
        )
    compte = Utilisateur.objects.using(database).filter(
        username__iexact=NOUVEL_IDENTIFIANT
    ).first()
    if compte is None:
        return
    if Utilisateur.objects.using(database).filter(
        username__iexact=ANCIEN_IDENTIFIANT
    ).exists():
        raise RuntimeError(
            "L'ancien compte de démonstration existe déjà; "
            "retour arrière annulé."
        )

    ancien_email = (
        ANCIEN_EMAIL
        if compte.email.casefold() == NOUVEL_EMAIL.casefold()
        else compte.email
    )
    if Utilisateur.objects.using(database).exclude(pk=compte.pk).filter(
        email__iexact=ancien_email
    ).exists():
        raise RuntimeError(
            "L'ancienne adresse e-mail de démonstration est déjà utilisée; "
            "retour arrière annulé."
        )

    compte.username = ANCIEN_IDENTIFIANT
    compte.email = ancien_email
    compte.save(using=database, update_fields=["username", "email"])


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0015_limit_administrateur_permissions"),
    ]

    operations = [
        migrations.RunPython(renommer_compte_demo, restaurer_compte_demo),
    ]
