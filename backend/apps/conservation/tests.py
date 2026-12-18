from django.urls import reverse
from rest_framework import status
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

    def test_brouillon_de_bordereau_est_modifiable_et_supprimable_avec_ses_lignes(self):
        autre_document = Document.objects.create(
            reference="DOC-ELIM-002",
            titre="Second document à éliminer",
            type_document=self.type_document,
            statut=Document.Statut.A_ELIMINER,
            cree_par=self.archiviste,
        )
        self.client.force_authenticate(self.archiviste)
        cree = self.client.post(
            reverse("bordereau-elimination-list"),
            {
                "numero": "ELIM-CRUD-1",
                "lignes": [{"document": self.document.pk}],
            },
            format="json",
        )
        self.assertEqual(cree.status_code, status.HTTP_201_CREATED)
        bordereau = BordereauElimination.objects.get(numero="ELIM-CRUD-1")

        modifie = self.client.patch(
            reverse("bordereau-elimination-detail", args=[bordereau.pk]),
            {"numero": "ELIM-CRUD-2"},
            format="json",
        )
        self.assertEqual(modifie.status_code, status.HTTP_200_OK)
        bordereau.refresh_from_db()
        self.assertEqual(bordereau.numero, "ELIM-CRUD-2")

        ajoutee = self.client.post(
            reverse("ligne-bordereau-list"),
            {"bordereau": bordereau.pk, "document": autre_document.pk},
            format="json",
        )
        self.assertEqual(ajoutee.status_code, status.HTTP_201_CREATED)
        ligne_id = ajoutee.data["id"]
        modifiee = self.client.patch(
            reverse("ligne-bordereau-detail", args=[ligne_id]),
            {"observation": "Vérifié"},
            format="json",
        )
        self.assertEqual(modifiee.status_code, status.HTTP_200_OK)
        retiree = self.client.delete(
            reverse("ligne-bordereau-detail", args=[ligne_id])
        )
        self.assertEqual(retiree.status_code, status.HTTP_204_NO_CONTENT)

        supprime = self.client.delete(
            reverse("bordereau-elimination-detail", args=[bordereau.pk])
        )
        self.assertEqual(supprime.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(BordereauElimination.objects.filter(pk=bordereau.pk).exists())
        self.document.refresh_from_db()
        self.assertEqual(self.document.statut, Document.Statut.A_ELIMINER)

    def test_direction_peut_rejeter_un_brouillon_avec_motif_audite(self):
        self.client.force_authenticate(self.archiviste)
        cree = self.client.post(
            reverse("bordereau-elimination-list"),
            {
                "numero": "ELIM-REJET-1",
                "lignes": [{"document": self.document.pk}],
            },
            format="json",
        )
        self.assertEqual(cree.status_code, status.HTTP_201_CREATED)
        bordereau = BordereauElimination.objects.get(numero="ELIM-REJET-1")

        self.client.force_authenticate(self.direction)
        rejete = self.client.post(
            reverse("bordereau-elimination-rejeter", args=[bordereau.pk]),
            {"motif": "Pièce justificative manquante"},
            format="json",
        )
        self.assertEqual(rejete.status_code, status.HTTP_200_OK)
        bordereau.refresh_from_db()
        self.assertEqual(bordereau.statut, BordereauElimination.Statut.REJETE)
        self.assertEqual(bordereau.motif_rejet, "Pièce justificative manquante")

    def test_emplacement_crud_et_blocage_suppression_sil_est_utilise(self):
        permission, _ = Permission.objects.get_or_create(
            code="emplacements.gerer",
            defaults={"ressource": "emplacements", "action": "gerer"},
        )
        self.archiviste.roles.get(code="archiviste").permissions.add(permission)
        self.client.force_authenticate(self.archiviste)

        cree = self.client.post(
            reverse("emplacement-list"),
            {"salle": "Salle 2", "rayon": "A", "boite": "37", "etat": "bon"},
            format="json",
        )
        self.assertEqual(cree.status_code, status.HTTP_201_CREATED)
        emplacement_id = cree.data["id"]
        modifie = self.client.patch(
            reverse("emplacement-detail", args=[emplacement_id]),
            {"etat": "moyen"},
            format="json",
        )
        self.assertEqual(modifie.status_code, status.HTTP_200_OK)
        self.document.emplacement_id = emplacement_id
        self.document.save(update_fields=["emplacement"])

        refuse = self.client.delete(
            reverse("emplacement-detail", args=[emplacement_id])
        )
        self.assertEqual(refuse.status_code, status.HTTP_409_CONFLICT)

        self.document.emplacement = None
        self.document.save(update_fields=["emplacement"])
        supprime = self.client.delete(
            reverse("emplacement-detail", args=[emplacement_id])
        )
        self.assertEqual(supprime.status_code, status.HTTP_204_NO_CONTENT)

    def test_regle_un_par_type_est_modifiable_et_autre_type_ne_fait_pas_doublon(self):
        permission, _ = Permission.objects.get_or_create(
            code="conservation.gerer",
            defaults={"ressource": "conservation", "action": "gerer"},
        )
        self.archiviste.roles.get(code="archiviste").permissions.add(permission)
        self.client.force_authenticate(self.archiviste)
        autre_type = TypeDocument.objects.create(
            code="TEST-AUTRE-TYPE",
            libelle="Autre type",
        )
        donnees = {
            "type_document": self.type_document.pk,
            "libelle": "Conservation définitive",
            "duree_annees": None,
            "sort_final": "conserver",
        }

        cree = self.client.post(reverse("regle-conservation-list"), donnees, format="json")
        self.assertEqual(cree.status_code, status.HTTP_201_CREATED)
        doublon = self.client.post(reverse("regle-conservation-list"), donnees, format="json")
        self.assertEqual(doublon.status_code, status.HTTP_400_BAD_REQUEST)
        modifie = self.client.patch(
            reverse("regle-conservation-detail", args=[cree.data["id"]]),
            {"libelle": "Conservation définitive mise à jour"},
            format="json",
        )
        self.assertEqual(modifie.status_code, status.HTTP_200_OK)

        autre_regle = self.client.post(
            reverse("regle-conservation-list"),
            {**donnees, "type_document": autre_type.pk, "libelle": "Conservation 10 ans"},
            format="json",
        )
        self.assertEqual(autre_regle.status_code, status.HTTP_201_CREATED)
