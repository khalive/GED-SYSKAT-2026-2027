from importlib import import_module

from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.db.migrations.exceptions import IrreversibleError
from django.test import TransactionTestCase


ROLE_HISTORIQUE = import_module(
    "apps.accounts.migrations.0012_fusion_roles_administratifs"
).ANCIEN_ROLE


class FusionRolesMigrationTests(TransactionTestCase):
    serialized_rollback = True
    migrate_from = [
        ("accounts", "0011_rh_enseignant_permissions"),
        ("documents", "0005_permissions_api_documents"),
    ]
    migrate_to = [
        ("accounts", "0012_fusion_roles_administratifs"),
        ("documents", "0005_permissions_api_documents"),
    ]

    def setUp(self):
        super().setUp()
        MigrationExecutor(connection).migrate(self.migrate_from)
        apps_avant = MigrationExecutor(connection).loader.project_state(
            self.migrate_from
        ).apps
        Role = apps_avant.get_model("accounts", "Role")
        Permission = apps_avant.get_model("accounts", "Permission")
        Utilisateur = apps_avant.get_model("accounts", "Utilisateur")
        TypeDocument = apps_avant.get_model("documents", "TypeDocument")
        Dossier = apps_avant.get_model("documents", "Dossier")

        self.role_ancien = Role.objects.get(code=ROLE_HISTORIQUE)
        self.role_admin = Role.objects.get(code="administrateur")
        permission, _ = Permission.objects.get_or_create(
            code="migration.role.test",
            defaults={"ressource": "migration", "action": "test"},
        )
        self.permission_ajoutee = permission.pk
        self.permission_parametres = Permission.objects.get(
            code="systeme.parametres.gerer"
        ).pk
        self.permissions_admin_avant = set(
            self.role_admin.permissions.values_list("id", flat=True)
        )
        self.permissions_ancien_avant = set(
            self.role_ancien.permissions.values_list("id", flat=True)
        )
        self.role_ancien.permissions.add(permission)

        self.utilisateur_deja_admin = Utilisateur.objects.create_user(
            username="migration-admin-existing",
            email="migration-admin-existing@example.org",
            password="test",
            type_utilisateur="externe",
        )
        self.utilisateur_deja_admin.roles.add(self.role_ancien, self.role_admin)
        self.utilisateur_a_migrer = Utilisateur.objects.create_user(
            username="migration-admin-new",
            email="migration-admin-new@example.org",
            password="test",
            type_utilisateur="externe",
        )
        self.utilisateur_a_migrer.roles.add(self.role_ancien)

        self.type_avec_admin = TypeDocument.objects.create(
            code="MIGRATION-ADMIN-1", libelle="Document restreint 1"
        )
        self.type_avec_admin.roles_autorises.add(self.role_ancien, self.role_admin)
        self.type_sans_admin = TypeDocument.objects.create(
            code="MIGRATION-ADMIN-2", libelle="Document restreint 2"
        )
        self.type_sans_admin.roles_autorises.add(self.role_ancien)
        self.dossier_avec_admin = Dossier.objects.create(
            cote="MIGRATION-ADMIN-1", intitule="Dossier restreint 1"
        )
        self.dossier_avec_admin.roles_autorises.add(
            self.role_ancien, self.role_admin
        )
        self.dossier_sans_admin = Dossier.objects.create(
            cote="MIGRATION-ADMIN-2", intitule="Dossier restreint 2"
        )
        self.dossier_sans_admin.roles_autorises.add(self.role_ancien)

        self.ids_utilisateurs = (
            self.utilisateur_deja_admin.pk,
            self.utilisateur_a_migrer.pk,
        )
        self.ids_types = (self.type_avec_admin.pk, self.type_sans_admin.pk)
        self.ids_dossiers = (
            self.dossier_avec_admin.pk,
            self.dossier_sans_admin.pk,
        )
        MigrationExecutor(connection).migrate(self.migrate_to)

    def tearDown(self):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())
        super().tearDown()

    def test_migration_et_retour_arriere_restaurent_les_liens_exactement(self):
        apps_apres = MigrationExecutor(connection).loader.project_state(
            self.migrate_to
        ).apps
        Role = apps_apres.get_model("accounts", "Role")
        Utilisateur = apps_apres.get_model("accounts", "Utilisateur")
        TypeDocument = apps_apres.get_model("documents", "TypeDocument")
        Dossier = apps_apres.get_model("documents", "Dossier")

        role_admin = Role.objects.get(code="administrateur")
        self.assertFalse(Role.objects.filter(code=ROLE_HISTORIQUE).exists())
        self.assertTrue(
            role_admin.permissions.filter(code="systeme.parametres.gerer").exists()
        )
        self.assertTrue(
            role_admin.permissions.filter(code="migration.role.test").exists()
        )
        self.assertEqual(
            set(role_admin.permissions.values_list("id", flat=True)),
            self.permissions_admin_avant
            | self.permissions_ancien_avant
            | {self.permission_parametres, self.permission_ajoutee},
        )
        for utilisateur in Utilisateur.objects.filter(pk__in=self.ids_utilisateurs):
            self.assertEqual(utilisateur.type_utilisateur, "administrateur")
            self.assertTrue(utilisateur.roles.filter(pk=role_admin.pk).exists())
        for modele, ids in (
            (TypeDocument, self.ids_types),
            (Dossier, self.ids_dossiers),
        ):
            for objet in modele.objects.filter(pk__in=ids):
                self.assertTrue(objet.roles_autorises.filter(pk=role_admin.pk).exists())

        MigrationExecutor(connection).migrate(self.migrate_from)
        apps_retour = MigrationExecutor(connection).loader.project_state(
            self.migrate_from
        ).apps
        RoleRetour = apps_retour.get_model("accounts", "Role")
        UtilisateurRetour = apps_retour.get_model("accounts", "Utilisateur")
        TypeDocumentRetour = apps_retour.get_model("documents", "TypeDocument")
        DossierRetour = apps_retour.get_model("documents", "Dossier")

        role_admin_retour = RoleRetour.objects.get(code="administrateur")
        role_ancien_retour = RoleRetour.objects.get(code=ROLE_HISTORIQUE)
        self.assertEqual(role_ancien_retour.pk, self.role_ancien.pk)
        self.assertEqual(
            set(role_admin_retour.permissions.values_list("id", flat=True)),
            self.permissions_admin_avant,
        )
        self.assertEqual(
            set(role_ancien_retour.permissions.values_list("id", flat=True)),
            self.permissions_ancien_avant | {self.permission_ajoutee},
        )
        compte_deja_admin = UtilisateurRetour.objects.get(
            pk=self.ids_utilisateurs[0]
        )
        compte_migre = UtilisateurRetour.objects.get(pk=self.ids_utilisateurs[1])
        self.assertEqual(compte_deja_admin.type_utilisateur, "externe")
        self.assertTrue(compte_deja_admin.roles.filter(pk=role_admin_retour.pk).exists())
        self.assertTrue(compte_deja_admin.roles.filter(pk=role_ancien_retour.pk).exists())
        self.assertEqual(compte_migre.type_utilisateur, "externe")
        self.assertFalse(compte_migre.roles.filter(pk=role_admin_retour.pk).exists())
        self.assertTrue(compte_migre.roles.filter(pk=role_ancien_retour.pk).exists())

        for modele, ids in (
            (TypeDocumentRetour, self.ids_types),
            (DossierRetour, self.ids_dossiers),
        ):
            objet_avec_admin = modele.objects.get(pk=ids[0])
            objet_sans_admin = modele.objects.get(pk=ids[1])
            self.assertTrue(
                objet_avec_admin.roles_autorises.filter(
                    pk=role_admin_retour.pk
                ).exists()
            )
            self.assertTrue(
                objet_avec_admin.roles_autorises.filter(
                    pk=role_ancien_retour.pk
                ).exists()
            )
            self.assertFalse(
                objet_sans_admin.roles_autorises.filter(
                    pk=role_admin_retour.pk
                ).exists()
            )
            self.assertTrue(
                objet_sans_admin.roles_autorises.filter(
                    pk=role_ancien_retour.pk
                ).exists()
            )


class RenommerCompteDemoMigrationTests(TransactionTestCase):
    serialized_rollback = True
    migrate_from = [
        ("accounts", "0015_limit_administrateur_permissions"),
        ("core", "0003_notification_date_lecture_and_more"),
    ]
    migrate_to = [
        ("accounts", "0016_renommer_compte_demo_administrateur"),
        ("core", "0003_notification_date_lecture_and_more"),
    ]

    def setUp(self):
        super().setUp()
        MigrationExecutor(connection).migrate(self.migrate_from)
        apps_avant = MigrationExecutor(connection).loader.project_state(
            self.migrate_from
        ).apps
        Utilisateur = apps_avant.get_model("accounts", "Utilisateur")
        utilisateur = Utilisateur.objects.create(
            username="ged-demo-superadmin",
            email="ged-demo-superadmin@example.test",
            password="password-hash",
        )
        self.utilisateur_id = utilisateur.pk
        MigrationExecutor(connection).migrate(self.migrate_to)

    def tearDown(self):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())
        super().tearDown()

    def test_renomme_le_compte_et_le_retour_arriere_retablit_son_identite(self):
        apps_apres = MigrationExecutor(connection).loader.project_state(
            self.migrate_to
        ).apps
        Utilisateur = apps_apres.get_model("accounts", "Utilisateur")
        compte = Utilisateur.objects.get(pk=self.utilisateur_id)
        self.assertEqual(compte.username, "ged-demo-administrateur")
        self.assertEqual(compte.email, "ged-demo-administrateur@example.test")

        MigrationExecutor(connection).migrate(self.migrate_from)
        apps_retour = MigrationExecutor(connection).loader.project_state(
            self.migrate_from
        ).apps
        UtilisateurRetour = apps_retour.get_model("accounts", "Utilisateur")
        compte_retour = UtilisateurRetour.objects.get(pk=self.utilisateur_id)
        self.assertEqual(compte_retour.username, "ged-demo-superadmin")
        self.assertEqual(compte_retour.email, "ged-demo-superadmin@example.test")

    def test_fusionne_les_references_si_le_compte_administrateur_existe_deja(self):
        MigrationExecutor(connection).migrate(self.migrate_from)
        apps_avant = MigrationExecutor(connection).loader.project_state(
            self.migrate_from
        ).apps
        Utilisateur = apps_avant.get_model("accounts", "Utilisateur")
        Role = apps_avant.get_model("accounts", "Role")
        JournalAudit = apps_avant.get_model("accounts", "JournalAudit")
        Notification = apps_avant.get_model("core", "Notification")
        ancien = Utilisateur.objects.get(pk=self.utilisateur_id)
        nouveau = Utilisateur.objects.create(
            username="ged-demo-administrateur",
            email="ged-demo-administrateur@example.test",
            password="password-hash",
        )
        role_archiviste = Role.objects.get(code="archiviste")
        ancien.roles.add(role_archiviste)
        audit = JournalAudit.objects.create(
            utilisateur=ancien,
            action="connexion",
            entite_cible="CompteDemo",
        )
        notification = Notification.objects.create(
            destinataire=ancien,
            expediteur=ancien,
            canal="interne",
            sujet="Test de migration",
            message="Notification de démonstration.",
        )
        audit_id = audit.pk
        notification_id = notification.pk

        MigrationExecutor(connection).migrate(self.migrate_to)
        apps_apres = MigrationExecutor(connection).loader.project_state(
            self.migrate_to
        ).apps
        UtilisateurApres = apps_apres.get_model("accounts", "Utilisateur")
        RoleApres = apps_apres.get_model("accounts", "Role")
        JournalAuditApres = apps_apres.get_model("accounts", "JournalAudit")
        NotificationApres = apps_apres.get_model("core", "Notification")
        nouveau_apres = UtilisateurApres.objects.get(pk=nouveau.pk)
        self.assertFalse(UtilisateurApres.objects.filter(pk=self.utilisateur_id).exists())
        self.assertTrue(
            nouveau_apres.roles.filter(code="archiviste").exists()
        )
        self.assertEqual(
            JournalAuditApres.objects.get(pk=audit_id).utilisateur_id,
            nouveau.pk,
        )
        self.assertEqual(
            NotificationApres.objects.get(pk=notification_id).destinataire_id,
            nouveau.pk,
        )
        self.assertTrue(RoleApres.objects.filter(code="administrateur").exists())
        with self.assertRaises(IrreversibleError):
            MigrationExecutor(connection).migrate(self.migrate_from)
