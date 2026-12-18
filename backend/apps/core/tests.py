import tempfile
import uuid

from django.test import override_settings
from django.urls import reverse
from rest_framework.test import APITestCase

from apps.accounts.models import (
    AncienEtudiant,
    JournalAudit,
    Permission,
    Role,
    Utilisateur,
)
from apps.documents.models import Document, TypeDocument
from apps.workflow.models import DemandeDuplicata

from .models import Notification, Sauvegarde


class CoreAPITests(APITestCase):
    def setUp(self):
        self.dossier_sauvegardes = tempfile.TemporaryDirectory()
        self.addCleanup(self.dossier_sauvegardes.cleanup)
        parametres_sauvegardes = override_settings(
            BACKUP_ROOT=self.dossier_sauvegardes.name
        )
        parametres_sauvegardes.enable()
        self.addCleanup(parametres_sauvegardes.disable)
        self.user = Utilisateur.objects.create_user(
            username="core-admin",
            email="core-admin@example.org",
            password="TestPassword123!",
        )
        permission, _ = Permission.objects.get_or_create(
            code="sauvegardes.gerer",
            defaults={"ressource": "sauvegardes", "action": "gerer"},
        )
        role = Role.objects.create(code="core-admin", libelle="Core admin")
        role.permissions.add(permission)
        self.user.roles.add(role)
        self.autre = Utilisateur.objects.create_user(
            username="autre-core-user",
            email="autre-core@example.org",
            password="TestPassword123!",
        )

    def test_notifications_sont_limitees_au_destinataire(self):
        notification = Notification.objects.create(
            destinataire=self.user,
            sujet="Demande reçue",
            message="Votre demande est enregistrée.",
        )
        Notification.objects.create(
            destinataire=self.autre,
            sujet="Privée",
            message="Ne doit pas être visible.",
        )
        self.client.force_authenticate(self.user)

        response = self.client.get(reverse("notification-list"))

        self.assertEqual(response.status_code, 200)
        notifications = (
            response.data["results"]
            if isinstance(response.data, dict) and "results" in response.data
            else response.data
        )
        self.assertEqual(len(notifications), 1)
        self.assertEqual(notifications[0]["id"], notification.pk)

        response = self.client.post(
            reverse("notification-lire", args=[notification.pk]), {}, format="json"
        )
        self.assertEqual(response.status_code, 200)
        notification.refresh_from_db()
        self.assertTrue(notification.lue)

    def test_lancement_telechargement_et_restauration_sauvegarde(self):
        self.client.force_authenticate(self.user)

        response = self.client.post(
            reverse("sauvegarde-lancer"), {"type": "base_donnees"}, format="json"
        )

        self.assertEqual(response.status_code, 201)
        sauvegarde_id = response.data["id"]
        self.assertEqual(response.data["statut"], "terminee")
        self.assertTrue(response.data["verifiee"])
        self.assertTrue(response.data["telechargeable"])
        self.assertTrue(
            JournalAudit.objects.filter(
                utilisateur=self.user,
                action=JournalAudit.Action.CREATION,
                entite_cible="Sauvegarde",
                id_cible=sauvegarde_id,
            ).exists()
        )

        restore = self.client.post(
            reverse("sauvegarde-restaurer", args=[sauvegarde_id]), {}, format="json"
        )
        self.assertEqual(restore.status_code, 200)
        self.assertTrue(restore.data["bdd_restauree"])
        self.assertTrue(
            JournalAudit.objects.filter(
                utilisateur=self.user,
                action=JournalAudit.Action.VALIDATION,
                entite_cible="Sauvegarde",
                id_cible=sauvegarde_id,
                details__evenement="restauration_sauvegarde",
            ).exists()
        )

        dl = self.client.get(reverse("sauvegarde-telecharger", args=[sauvegarde_id]))
        self.assertEqual(dl.status_code, 200)
        contenu = b"".join(dl.streaming_content)
        self.assertGreater(len(contenu), 0)
        self.assertTrue(
            JournalAudit.objects.filter(
                utilisateur=self.user,
                action=JournalAudit.Action.TELECHARGEMENT,
                entite_cible="Sauvegarde",
                id_cible=sauvegarde_id,
            ).exists()
        )

    def test_supervision_et_parametres_systeme_requierent_permissions(self):
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.get(reverse("supervision")).status_code, 403)
        self.assertEqual(self.client.get(reverse("parametres-systeme")).status_code, 403)

        role = Role.objects.get(code="core-admin")
        for code in ("supervision.consulter", "systeme.parametres.gerer"):
            perm, _ = Permission.objects.get_or_create(
                code=code,
                defaults={"ressource": code.rsplit(".", 1)[0], "action": code.rsplit(".", 1)[1]},
            )
            role.permissions.add(perm)

        sup = self.client.get(reverse("supervision"))
        self.assertEqual(sup.status_code, 200)
        self.assertTrue(sup.data["bdd"]["operationnelle"])

        cfg = self.client.patch(
            reverse("parametres-systeme"),
            {
                "nom_plateforme": "GED TEST",
                "retention_sauvegardes_jours": 45,
                "mode_maintenance": True,
            },
            format="json",
        )
        self.assertEqual(cfg.status_code, 200)
        self.assertEqual(cfg.data["nom_plateforme"], "GED TEST")
        self.assertEqual(cfg.data["retention_sauvegardes_jours"], 45)
        self.assertTrue(cfg.data["mode_maintenance"])
        self.assertTrue(
            JournalAudit.objects.filter(
                utilisateur=self.user,
                action=JournalAudit.Action.MODIFICATION,
                entite_cible="ConfigurationSysteme",
                details__champs__contains=["mode_maintenance"],
            ).exists()
        )

    def test_role_administrateur_accede_aux_trois_sections_systeme(self):
        administrateur = Utilisateur.objects.create_user(
            username="administrateur-systeme",
            email="administrateur-systeme@example.org",
            password="TestPassword123!",
            type_utilisateur=Utilisateur.TypeUtilisateur.ADMINISTRATEUR,
        )
        administrateur.roles.add(Role.objects.get(code="administrateur"))
        self.client.force_authenticate(administrateur)

        self.assertEqual(self.client.get(reverse("supervision")).status_code, 200)
        self.assertEqual(
            self.client.get(reverse("sauvegarde-list")).status_code, 200
        )
        self.assertEqual(
            self.client.get(reverse("parametres-systeme")).status_code, 200
        )

        self.client.force_authenticate(self.autre)
        self.assertEqual(self.client.get(reverse("supervision")).status_code, 403)
        self.assertEqual(self.client.get(reverse("sauvegarde-list")).status_code, 403)
        self.assertEqual(
            self.client.get(reverse("parametres-systeme")).status_code, 403
        )

    def test_tableau_bord_refuse_sans_permission(self):
        self.client.force_authenticate(self.user)

        response = self.client.get(reverse("tableau-bord"))

        self.assertEqual(response.status_code, 403)

    def test_tableau_bord_filtre_actions_selon_permissions(self):
        permission, _ = Permission.objects.get_or_create(
            code="tableau_bord.consulter",
            defaults={"ressource": "tableau_bord", "action": "consulter"},
        )
        role = Role.objects.get_or_create(
            code="dashboard-test", defaults={"libelle": "Dashboard test"}
        )[0]
        role.permissions.add(permission)
        self.user.roles.add(role)
        self.client.force_authenticate(self.user)

        response = self.client.get(reverse("tableau-bord"), {"periode": "7"})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["periode"], "7")
        self.assertEqual(response.data["indicateurs"], {})
        routes = {action["route"] for action in response.data["actions"]}
        self.assertNotIn("/documents", routes)
        self.assertNotIn("/numerisation", routes)

    def test_tableau_bord_ne_compte_pas_les_demandes_d_autrui_pour_un_createur(self):
        codes = ("tableau_bord.consulter", "demandes.creer")
        role = Role.objects.create(code="dashboard-demande-test", libelle="Création demande")
        for code in codes:
            permission, _ = Permission.objects.get_or_create(
                code=code,
                defaults={"ressource": code.rsplit(".", 1)[0], "action": code.rsplit(".", 1)[1]},
            )
            role.permissions.add(permission)
        self.user.roles.add(role)

        demandeur = Utilisateur.objects.create_user(
            username="dashboard-student",
            email="dashboard-student@example.org",
            password="TestPassword123!",
            type_utilisateur="ancien_etudiant",
        )
        profil = AncienEtudiant.objects.create(
            utilisateur=demandeur,
            matricule="DASH-MAT-1",
            cni="DASH-CNI-1",
            date_naissance="2000-01-01",
            annee_promotion=2022,
            filiere="Gestion",
        )
        DemandeDuplicata.objects.create(
            demandeur=profil,
            type_demande=DemandeDuplicata.TypeDemande.DUPLICATA_DIPLOME,
            statut=DemandeDuplicata.Statut.SOUMISE,
        )

        self.client.force_authenticate(self.user)
        response = self.client.get(reverse("tableau-bord"), {"periode": "all"})

        self.assertEqual(response.status_code, 200)
        self.assertNotIn("demandes", response.data["indicateurs"])

    def test_lien_roles_requiert_permission_route_et_permission_metier(self):
        codes = ("tableau_bord.consulter", "roles.gerer")
        role = Role.objects.create(code="dashboard-role-test", libelle="Gestion rôles")
        for code in codes:
            permission, _ = Permission.objects.get_or_create(
                code=code,
                defaults={"ressource": code.rsplit(".", 1)[0], "action": code.rsplit(".", 1)[1]},
            )
            role.permissions.add(permission)
        self.user.roles.add(role)
        self.client.force_authenticate(self.user)

        response = self.client.get(reverse("tableau-bord"))

        self.assertEqual(response.status_code, 200)
        routes = {action["route"] for action in response.data["actions"]}
        self.assertNotIn("/roles", routes)

    def test_preferences_son_notification_persistees(self):
        self.client.force_authenticate(self.user)
        url = reverse("notification-preferences")

        initial = self.client.get(url)
        self.assertEqual(initial.status_code, 200)
        self.assertFalse(initial.data["son_actif"])

        maj = self.client.patch(url, {"son_actif": True}, format="json")
        self.assertEqual(maj.status_code, 200)
        self.assertTrue(maj.data["son_actif"])

        relu = self.client.get(url)
        self.assertEqual(relu.status_code, 200)
        self.assertTrue(relu.data["son_actif"])

    def test_statuts_envoye_recu_lu_et_accuse_multi_destinataires(self):
        dest2 = Utilisateur.objects.create_user(
            username="dest2-notif",
            email="dest2-notif@example.org",
            password="TestPassword123!",
        )
        groupe_id = uuid.uuid4()
        n1 = Notification.objects.create(
            destinataire=self.autre,
            expediteur=self.user,
            groupe_id=groupe_id,
            sujet="Note de service",
            message="Merci de consulter le document.",
            type_evenement=Notification.TypeEvenement.MESSAGE,
        )
        n2 = Notification.objects.create(
            destinataire=dest2,
            expediteur=self.user,
            groupe_id=groupe_id,
            sujet="Note de service",
            message="Merci de consulter le document.",
            type_evenement=Notification.TypeEvenement.MESSAGE,
        )

        # 1. Avant livraison : statut = envoye pour les deux destinataires
        self.client.force_authenticate(self.user)
        envoyees = self.client.get(reverse("notification-envoyees"))
        self.assertEqual(envoyees.status_code, 200)
        statuts = {item["destinataire_username"]: item["statut"] for item in envoyees.data["results"]}
        self.assertEqual(statuts, {"autre-core-user": "envoye", "dest2-notif": "envoye"})

        # 2. Livraison chez le premier destinataire : passe à recu (non lu)
        self.client.force_authenticate(self.autre)
        recues = self.client.get(reverse("notification-list"))
        self.assertEqual(recues.status_code, 200)
        self.assertEqual(recues.data["results"][0]["statut"], "recu")
        self.assertFalse(recues.data["results"][0]["lue"])

        # 3. Lecture explicite par le premier destinataire : passe à lu + accusé pour l'expéditeur
        lecture = self.client.post(reverse("notification-lire", args=[n1.pk]), {}, format="json")
        self.assertEqual(lecture.status_code, 200)
        self.assertEqual(lecture.data["statut"], "lu")
        self.assertTrue(lecture.data["lue"])

        self.client.force_authenticate(self.user)
        envoyees_apres = self.client.get(reverse("notification-envoyees"))
        statuts_apres = {
            item["destinataire_username"]: item["statut"]
            for item in envoyees_apres.data["results"]
        }
        self.assertEqual(statuts_apres, {"autre-core-user": "lu", "dest2-notif": "envoye"})

        accuses = Notification.objects.filter(
            destinataire=self.user,
            type_evenement=Notification.TypeEvenement.ACCUSE_LECTURE,
            notification_origine=n1,
        )
        self.assertTrue(accuses.exists())
        self.assertIn("autre-core-user", accuses.first().message)

        n2.refresh_from_db()
        self.assertFalse(n2.lue)
        self.assertIsNone(n2.date_reception)

    def test_action_auditee_notifie_administrateur_apres_commit(self):
        administrateur = Utilisateur.objects.create_user(
            username="notification-admin",
            email="notification-admin@example.org",
            password="TestPassword123!",
        )
        administrateur.roles.add(Role.objects.get(code="administrateur"))

        with self.captureOnCommitCallbacks(execute=True):
            JournalAudit.objects.create(
                utilisateur=self.user,
                action=JournalAudit.Action.CREATION,
                entite_cible="EntiteTest",
                id_cible=10,
                details={"evenement": "creation_test"},
            )

        self.assertTrue(
            Notification.objects.filter(
                destinataire=administrateur,
                sujet="Activité système : EntiteTest #10",
            ).exists()
        )
        self.assertFalse(Notification.objects.filter(destinataire=self.user).exists())

    def test_transmission_document_notifie_controleur_ayant_la_permission(self):
        controleur = Utilisateur.objects.create_user(
            username="notification-controleur",
            email="notification-controleur@example.org",
            password="TestPassword123!",
        )
        role_controleur, _ = Role.objects.get_or_create(
            code="controleur",
            defaults={"libelle": "Contrôleur qualité"},
        )
        permission, _ = Permission.objects.get_or_create(
            code="document.valider",
            defaults={"ressource": "document", "action": "valider"},
        )
        role_controleur.permissions.add(permission)
        controleur.roles.add(role_controleur)
        type_document = TypeDocument.objects.create(
            code="NOTIFICATION_TEST",
            libelle="Document test notification",
        )
        document = Document.objects.create(
            reference="NOTIF-TEST-1",
            titre="Document transmis",
            type_document=type_document,
            statut=Document.Statut.EN_CONTROLE,
            cree_par=self.autre,
        )

        with self.captureOnCommitCallbacks(execute=True):
            JournalAudit.objects.create(
                utilisateur=self.user,
                action=JournalAudit.Action.MODIFICATION,
                entite_cible="Document",
                id_cible=document.pk,
                details={"nouveau_statut": Document.Statut.EN_CONTROLE},
            )

        notification = Notification.objects.get(
            destinataire=controleur,
            sujet=f"Document à contrôler : {document.reference}",
        )
        self.assertEqual(notification.expediteur, self.user)
        self.assertFalse(Notification.objects.filter(destinataire=self.autre).exists())

    def test_changement_des_permissions_d_un_role_notifie_ses_membres(self):
        membre = self.autre
        role, _ = Role.objects.get_or_create(
            code="role-notification-test",
            defaults={"libelle": "Rôle notification"},
        )
        membre.roles.add(role)

        with self.captureOnCommitCallbacks(execute=True):
            JournalAudit.objects.create(
                utilisateur=self.user,
                action=JournalAudit.Action.MODIFICATION,
                entite_cible="Role",
                id_cible=role.pk,
                details={"champs": ["permissions"]},
            )

        notification = Notification.objects.get(
            destinataire=membre,
            sujet=f"Permissions du rôle « {role.libelle} » modifiées",
        )
        self.assertEqual(notification.expediteur, self.user)
