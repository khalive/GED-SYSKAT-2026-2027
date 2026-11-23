from django.urls import reverse
from rest_framework.test import APITestCase

from apps.accounts.models import AncienEtudiant, Permission, Role, Utilisateur
from apps.workflow.models import DemandeDuplicata

from .models import Notification, Sauvegarde


class CoreAPITests(APITestCase):
    def setUp(self):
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

    def test_lancement_de_sauvegarde_refuse_sans_fournisseur(self):
        self.client.force_authenticate(self.user)

        response = self.client.post(reverse("sauvegarde-lancer"), {}, format="json")

        self.assertEqual(response.status_code, 501)
        self.assertFalse(Sauvegarde.objects.exists())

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
