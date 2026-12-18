from django.db import migrations, models


OPERATION = "fusion_roles_administratifs"
ANCIEN_ROLE = "super_administrateur"
PERMISSION_PARAMETRES = "systeme.parametres.gerer"


def _relation_details(modele, nom_relation, label_associe):
    champ_relation = modele._meta.get_field(nom_relation)
    table = champ_relation.remote_field.through
    champs_cles_etrangeres = [
        champ
        for champ in table._meta.fields
        if champ.is_relation and champ.many_to_one
    ]
    champ_proprietaire = next(
        champ
        for champ in champs_cles_etrangeres
        if champ.remote_field.model._meta.label_lower == modele._meta.label_lower
    )
    champ_associe = next(
        champ
        for champ in champs_cles_etrangeres
        if champ.remote_field.model._meta.label_lower == label_associe
    )
    return table, champ_proprietaire, champ_associe


def _ids_associes(modele, nom_relation, label_associe, id_associe, database):
    table, champ_proprietaire, champ_associe = _relation_details(
        modele, nom_relation, label_associe
    )
    return list(
        table.objects.using(database)
        .filter(**{champ_associe.attname: id_associe})
        .order_by(champ_proprietaire.attname)
        .values_list(champ_proprietaire.attname, flat=True)
    )


def _modifier_lien(
    modele,
    nom_relation,
    label_associe,
    id_proprietaire,
    id_associe,
    database,
    ajouter,
):
    table, champ_proprietaire, champ_associe = _relation_details(
        modele, nom_relation, label_associe
    )
    filtre = {
        champ_proprietaire.attname: id_proprietaire,
        champ_associe.attname: id_associe,
    }
    if ajouter:
        table.objects.using(database).get_or_create(**filtre)
    else:
        table.objects.using(database).filter(**filtre).delete()


def fusionner_roles(apps, schema_editor):
    database = schema_editor.connection.alias
    Role = apps.get_model("accounts", "Role")
    Permission = apps.get_model("accounts", "Permission")
    Utilisateur = apps.get_model("accounts", "Utilisateur")
    Instantane = apps.get_model("accounts", "RoleMigrationSnapshot")
    TypeDocument = apps.get_model("documents", "TypeDocument")
    Dossier = apps.get_model("documents", "Dossier")

    role_admin = Role.objects.using(database).filter(code="administrateur").first()
    if role_admin is None:
        raise RuntimeError("Le rôle Administrateur est absent; migration annulée.")
    permission_parametres = (
        Permission.objects.using(database).filter(code=PERMISSION_PARAMETRES).first()
    )
    if permission_parametres is None:
        raise RuntimeError(
            "La permission des paramètres système est absente; migration annulée."
        )

    ancien_role = Role.objects.using(database).filter(code=ANCIEN_ROLE).first()
    permissions_admin = set(
        role_admin.permissions.using(database).values_list("id", flat=True)
    )
    permissions_ancien_role = (
        set(ancien_role.permissions.using(database).values_list("id", flat=True))
        if ancien_role is not None
        else set()
    )
    permissions_a_transferer = permissions_ancien_role | {permission_parametres.pk}
    permissions_ajoutees = permissions_a_transferer - permissions_admin

    utilisateurs = []
    portees = {"TypeDocument": [], "Dossier": []}
    if ancien_role is not None:
        ids_utilisateurs = _ids_associes(
            Utilisateur, "roles", "accounts.role", ancien_role.pk, database
        )
        ids_utilisateurs_admin = set(
            _ids_associes(
                Utilisateur, "roles", "accounts.role", role_admin.pk, database
            )
        )
        for utilisateur in Utilisateur.objects.using(database).filter(
            pk__in=ids_utilisateurs
        ):
            utilisateurs.append(
                {
                    "id": utilisateur.pk,
                    "type_utilisateur": utilisateur.type_utilisateur,
                    "role_admin_deja_attribue": utilisateur.pk
                    in ids_utilisateurs_admin,
                }
            )

        for nom, modele in (("TypeDocument", TypeDocument), ("Dossier", Dossier)):
            ids_objets = _ids_associes(
                modele, "roles_autorises", "accounts.role", ancien_role.pk, database
            )
            ids_objets_admin = set(
                _ids_associes(
                    modele, "roles_autorises", "accounts.role", role_admin.pk, database
                )
            )
            portees[nom] = [
                {
                    "id": id_objet,
                    "role_admin_deja_attribue": id_objet in ids_objets_admin,
                }
                for id_objet in ids_objets
            ]

    Instantane.objects.using(database).create(
        operation=OPERATION,
        payload={
            "ancien_role": {
                "existe": ancien_role is not None,
                "id": ancien_role.pk if ancien_role is not None else None,
                "libelle": ancien_role.libelle if ancien_role is not None else None,
                "permission_ids": sorted(permissions_ancien_role),
            },
            "role_admin_id": role_admin.pk,
            "permission_ids_admin_avant": sorted(permissions_admin),
            "permission_ids_ajoutees_admin": sorted(permissions_ajoutees),
            "utilisateurs": utilisateurs,
            "portees": portees,
        },
    )

    lien_role_permission = Role.permissions.through
    for permission_id in permissions_a_transferer:
        lien_role_permission.objects.using(database).get_or_create(
            role_id=role_admin.pk,
            permission_id=permission_id,
        )

    if ancien_role is not None:
        for utilisateur in utilisateurs:
            _modifier_lien(
                Utilisateur,
                "roles",
                "accounts.role",
                utilisateur["id"],
                role_admin.pk,
                database,
                ajouter=True,
            )
            Utilisateur.objects.using(database).filter(pk=utilisateur["id"]).update(
                type_utilisateur="administrateur"
            )

        for nom, modele in (("TypeDocument", TypeDocument), ("Dossier", Dossier)):
            for portee in portees[nom]:
                _modifier_lien(
                    modele,
                    "roles_autorises",
                    "accounts.role",
                    portee["id"],
                    role_admin.pk,
                    database,
                    ajouter=True,
                )
        ancien_role.delete(using=database)


def restaurer_roles(apps, schema_editor):
    database = schema_editor.connection.alias
    Role = apps.get_model("accounts", "Role")
    Permission = apps.get_model("accounts", "Permission")
    Utilisateur = apps.get_model("accounts", "Utilisateur")
    Instantane = apps.get_model("accounts", "RoleMigrationSnapshot")
    TypeDocument = apps.get_model("documents", "TypeDocument")
    Dossier = apps.get_model("documents", "Dossier")

    instantane = (
        Instantane.objects.using(database).filter(operation=OPERATION).first()
    )
    if instantane is None:
        raise RuntimeError("Instantané de fusion absent; retour arrière annulé.")
    donnees = instantane.payload
    role_admin = Role.objects.using(database).filter(
        pk=donnees["role_admin_id"]
    ).first()
    if role_admin is None:
        raise RuntimeError("Le rôle Administrateur est absent; retour arrière annulé.")

    donnees_ancien_role = donnees["ancien_role"]
    ancien_role = None
    if donnees_ancien_role["existe"]:
        ancien_role = Role.objects.using(database).filter(code=ANCIEN_ROLE).first()
        if ancien_role is not None and ancien_role.pk != donnees_ancien_role["id"]:
            raise RuntimeError(
                "Un rôle portant le code historique existe déjà; "
                "retour arrière annulé."
            )
        if ancien_role is None:
            conflit_id = Role.objects.using(database).filter(
                pk=donnees_ancien_role["id"]
            ).exists()
            if conflit_id:
                raise RuntimeError(
                    "L’identifiant historique du rôle est déjà utilisé; "
                    "retour arrière annulé."
                )
            ancien_role = Role.objects.using(database).create(
                pk=donnees_ancien_role["id"],
                code=ANCIEN_ROLE,
                libelle=donnees_ancien_role["libelle"],
            )

        lien_role_permission = Role.permissions.through
        for permission_id in donnees_ancien_role["permission_ids"]:
            if Permission.objects.using(database).filter(pk=permission_id).exists():
                lien_role_permission.objects.using(database).get_or_create(
                    role_id=ancien_role.pk,
                    permission_id=permission_id,
                )

    for utilisateur in donnees["utilisateurs"]:
        compte = Utilisateur.objects.using(database).filter(
            pk=utilisateur["id"]
        ).first()
        if compte is None:
            continue
        Utilisateur.objects.using(database).filter(pk=compte.pk).update(
            type_utilisateur=utilisateur["type_utilisateur"]
        )
        if ancien_role is not None:
            _modifier_lien(
                Utilisateur,
                "roles",
                "accounts.role",
                compte.pk,
                ancien_role.pk,
                database,
                ajouter=True,
            )
        if not utilisateur["role_admin_deja_attribue"]:
            _modifier_lien(
                Utilisateur,
                "roles",
                "accounts.role",
                compte.pk,
                role_admin.pk,
                database,
                ajouter=False,
            )

    for nom, modele in (("TypeDocument", TypeDocument), ("Dossier", Dossier)):
        for portee in donnees["portees"][nom]:
            if ancien_role is not None and modele.objects.using(database).filter(
                pk=portee["id"]
            ).exists():
                _modifier_lien(
                    modele,
                    "roles_autorises",
                    "accounts.role",
                    portee["id"],
                    ancien_role.pk,
                    database,
                    ajouter=True,
                )
            if not portee["role_admin_deja_attribue"]:
                _modifier_lien(
                    modele,
                    "roles_autorises",
                    "accounts.role",
                    portee["id"],
                    role_admin.pk,
                    database,
                    ajouter=False,
                )

    lien_role_permission = Role.permissions.through
    for permission_id in donnees["permission_ids_ajoutees_admin"]:
        lien_role_permission.objects.using(database).filter(
            role_id=role_admin.pk,
            permission_id=permission_id,
        ).delete()
    instantane.delete(using=database)


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0011_rh_enseignant_permissions"),
        ("documents", "0005_permissions_api_documents"),
    ]

    operations = [
        migrations.CreateModel(
            name="RoleMigrationSnapshot",
            fields=[
                (
                    "id",
                    models.BigAutoField(
                        auto_created=True,
                        primary_key=True,
                        serialize=False,
                        verbose_name="ID",
                    ),
                ),
                ("operation", models.CharField(max_length=100, unique=True)),
                ("payload", models.JSONField(default=dict)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
            ],
            options={
                "verbose_name": "instantané de migration des rôles",
                "verbose_name_plural": "instantanés de migration des rôles",
            },
        ),
        migrations.RunPython(fusionner_roles, restaurer_roles),
    ]
