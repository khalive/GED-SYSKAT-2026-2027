from django.urls import reverse
from rest_framework.test import APITestCase

from apps.accounts.models import AncienEtudiant, Permission, Role, Utilisateur

from .models import DemandeDuplicata, DocumentGenere, Paiement


class WorkflowAPITests(APITestCase):
    def creer_utilisateur(self, username, email, type_utilisateur, permissions, role_code):
        utilisateur = Utilisateur.objects.create_user(
            username=username,
            email=email,
            password="TestPassword123!",
            type_utilisateur=type_utilisateur,
        )
        role, _ = Role.objects.get_or_create(
            code=role_code, defaults={"libelle": role_code}
        )
        for code in permissions:
            ressource, action = code.rsplit(".", 1)
            permission, _ = Permission.objects.get_or_create(
                code=code,
                defaults={"ressource": ressource, "action": action},
            )
            role.permissions.add(permission)
        utilisateur.roles.add(role)
        return utilisateur

    def setUp(self):
        self.etudiant = self.creer_utilisateur(
            "etudiant-test",
            "etudiant@example.org",
            "ancien_etudiant",
            ("demandes.creer", "demandes.suivre"),
            "ancien_etudiant",
        )
        self.profil = AncienEtudiant.objects.create(
            utilisateur=self.etudiant,
            matricule="MAT-TEST",
            cni="CNI-TEST",
            date_naissance="2000-01-01",
            annee_promotion=2022,
            filiere="Gestion",
        )
        self.scolarite = self.creer_utilisateur(
            "scolarite-test",
            "scolarite@example.org",
            "scolarite",
            ("duplicata.verifier", "documents.generer"),
            "scolarite",
        )
        self.financier = self.creer_utilisateur(
            "financier-test",
            "financier@example.org",
            "financier",
            ("paiements.verifier",),
            "financier",
        )
        self.direction = self.creer_utilisateur(
            "direction-test",
            "direction@example.org",
            "direction",
            ("demandes.valider",),
            "direction",
        )

    def creer_demande(self):
        self.client.force_authenticate(self.etudiant)
        return self.client.post(
            reverse("demande-duplicata-list"),
            {"type_demande": "duplicata_diplome", "motif": "Original perdu"},
            format="json",
        )

    def test_etudiant_ne_voit_que_ses_demandes(self):
        response = self.creer_demande()
        self.assertEqual(response.status_code, 201)
        numero = response.data["numero_demande"]

        autre = self.creer_utilisateur(
            "autre-etudiant",
            "autre@example.org",
            "ancien_etudiant",
            ("demandes.creer", "demandes.suivre"),
            "ancien_etudiant-secondaire",
        )
        profil_autre = AncienEtudiant.objects.create(
            utilisateur=autre,
            matricule="MAT-AUTRE",
            cni="CNI-AUTRE",
            date_naissance="2001-02-02",
            annee_promotion=2023,
            filiere="Droit",
        )
        DemandeDuplicata.objects.create(
            demandeur=profil_autre,
            type_demande="duplicata_diplome",
        )

        self.client.force_authenticate(self.etudiant)
        response = self.client.get(reverse("demande-duplicata-list"))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(response.data["results"][0]["numero_demande"], numero)

    def test_paiement_manuel_ne_passe_en_validation_quapres_verification(self):
        response = self.creer_demande()
        demande_id = response.data["id"]
        self.client.force_authenticate(self.etudiant)
        self.client.post(
            reverse("demande-duplicata-soumettre", args=[demande_id]), {}, format="json"
        )
        self.client.force_authenticate(self.scolarite)
        self.client.post(
            reverse("demande-duplicata-verifier", args=[demande_id]), {}, format="json"
        )
        self.client.post(
            reverse("demande-duplicata-demander-paiement", args=[demande_id]),
            {},
            format="json",
        )
        self.client.force_authenticate(self.etudiant)
        paiement = self.client.post(
            reverse("paiement-list"),
            {
                "demande": demande_id,
                "montant": "100.00",
                "mode": "virement",
                "numero_recu": "RECU-001",
            },
            format="json",
        )
        self.assertEqual(paiement.status_code, 201)
        paiement_id = paiement.data["id"]
        self.client.force_authenticate(self.financier)
        response = self.client.post(
            reverse("paiement-confirmer", args=[paiement_id]), {}, format="json"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(Paiement.objects.get(pk=paiement_id).statut, Paiement.Statut.VALIDE)

        response = self.client.post(
            reverse("demande-duplicata-demarrer-validation", args=[demande_id]),
            {},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.client.force_authenticate(self.direction)
        response = self.client.post(
            reverse("demande-duplicata-accepter", args=[demande_id]), {}, format="json"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            DemandeDuplicata.objects.get(pk=demande_id).statut,
            DemandeDuplicata.Statut.ACCEPTEE,
        )

    def test_signature_non_configuree_ne_marque_pas_le_document(self):
        response = self.creer_demande()
        demande = DemandeDuplicata.objects.get(pk=response.data["id"])
        demande.statut = DemandeDuplicata.Statut.ACCEPTEE
        demande.save(update_fields=("statut",))
        document = DocumentGenere.objects.create(
            demande=demande,
            numero_officiel="OFF-TEST-001",
        )
        self.client.force_authenticate(self.direction)

        response = self.client.post(
            reverse("document-genere-signer", args=[document.pk]), {}, format="json"
        )

        self.assertEqual(response.status_code, 501)
        document.refresh_from_db()
        self.assertFalse(document.signe)
