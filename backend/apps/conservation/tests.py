from django.urls import reverse
from rest_framework.test import APITestCase

from apps.accounts.models import Permission, Role, Utilisateur
from apps.documents.models import Document, TypeDocument

from .models import BordereauElimination, LigneBordereau


class ConservationAPITests(APITestCase):
    def creer_utilisateur(self, username, permissions, role_code):
        utilisateur = Utilisateur.objects.create_user(
            username=username,
            email=f"{username}@example.org",
            password="TestPassword123!",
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
        self.archiviste = self.creer_utilisateur(
            "archiviste-test",
            ("eliminations.etablir", "eliminations.executer"),
            "archiviste",
        )
        self.direction = self.creer_utilisateur(
            "direction-test", ("eliminations.valider",), "direction"
        )
        self.type_document = TypeDocument.objects.create(
            code="TEST", libelle="Document de test"
        )
        self.document = Document.objects.create(
            reference="DOC-ELIM-001",
            titre="Document à éliminer",
            type_document=self.type_document,
            statut=Document.Statut.A_ELIMINER,
            cree_par=self.archiviste,
        )

    def test_creation_bordereau_refuse_document_non_a_eliminer(self):
        self.document.statut = Document.Statut.ARCHIVE
        self.document.save(update_fields=("statut",))
        self.client.force_authenticate(self.archiviste)

        response = self.client.post(
            reverse("bordereau-elimination-list"),
            {
                "numero": "ELIM-TEST-1",
                "lignes": [{"document": self.document.pk}],
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertFalse(BordereauElimination.objects.exists())

    def test_bordereau_separe_etablissement_validation_et_execution(self):
        self.client.force_authenticate(self.archiviste)
        response = self.client.post(
            reverse("bordereau-elimination-list"),
            {
                "numero": "ELIM-TEST-2",
                "lignes": [{"document": self.document.pk}],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        bordereau = BordereauElimination.objects.get(numero="ELIM-TEST-2")
        self.assertEqual(LigneBordereau.objects.filter(bordereau=bordereau).count(), 1)

        self.client.force_authenticate(self.direction)
        response = self.client.post(
            reverse("bordereau-elimination-valider", args=[bordereau.pk]),
            {},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        bordereau.refresh_from_db()
        self.assertEqual(bordereau.statut, BordereauElimination.Statut.VALIDE)

        self.client.force_authenticate(self.archiviste)
        response = self.client.post(
            reverse("bordereau-elimination-executer", args=[bordereau.pk]),
            {},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.document.refresh_from_db()
        self.assertEqual(self.document.statut, Document.Statut.ELIMINE)

    def test_auteur_ne_peut_pas_valider_son_propre_bordereau(self):
        role = Role.objects.create(
            code="direction-secondaire", libelle="Direction secondaire"
        )
        role.permissions.add(Permission.objects.get(code="eliminations.valider"))
        self.archiviste.roles.add(role)
        self.client.force_authenticate(self.archiviste)
        response = self.client.post(
            reverse("bordereau-elimination-list"),
            {
                "numero": "ELIM-TEST-3",
                "lignes": [{"document": self.document.pk}],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        bordereau = BordereauElimination.objects.get(numero="ELIM-TEST-3")

        response = self.client.post(
            reverse("bordereau-elimination-valider", args=[bordereau.pk]),
            {},
            format="json",
        )

        self.assertEqual(response.status_code, 403)
