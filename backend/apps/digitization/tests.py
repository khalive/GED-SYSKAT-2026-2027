from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounts.models import JournalAudit, Permission, Role, Utilisateur
from apps.documents.models import Document, TypeDocument
from .models import LotNumerisation, TacheOCR


class APIWorkflowNumerisationTests(APITestCase):
    def setUp(self):
        codes = (
            "lots.consulter",
            "lots.creer",
            "lots.controle",
            "lots.valider",
            "lots.rejeter",
            "ocr.consulter",
            "ocr.lancer",
            "document.consulter",
        )
        self.permissions = {}
        for code in codes:
            ressource, action = code.rsplit(".", 1)
            self.permissions[code], _ = Permission.objects.get_or_create(
                code=code,
                defaults={"ressource": ressource, "action": action},
            )

        self.role_operateur = Role.objects.create(
            code="role_operateur_numerisation_test",
            libelle="Opérateur numérisation test",
        )
        self.role_operateur.permissions.add(
            *[
                self.permissions[code]
                for code in (
                    "lots.consulter",
                    "lots.creer",
                    "ocr.consulter",
                    "ocr.lancer",
                    "document.consulter",
                )
            ]
        )
        self.role_controleur = Role.objects.create(
            code="role_controleur_numerisation_test",
            libelle="Contrôleur numérisation test",
        )
        self.role_controleur.permissions.add(
            *[
                self.permissions[code]
                for code in (
                    "lots.consulter",
                    "lots.controle",
                    "lots.valider",
                    "lots.rejeter",
                )
            ]
        )
        self.operateur = Utilisateur.objects.create_user(
            username="operateur-numerisation-test",
            email="operateur-numerisation-test@example.com",
            password="Test-password-42!",
            type_utilisateur=Utilisateur.TypeUtilisateur.OPERATEUR,
        )
        self.operateur.roles.add(self.role_operateur)
        self.controleur = Utilisateur.objects.create_user(
            username="controleur-numerisation-test",
            email="controleur-numerisation-test@example.com",
            password="Test-password-42!",
            type_utilisateur=Utilisateur.TypeUtilisateur.CONTROLEUR,
        )
        self.controleur.roles.add(self.role_controleur)

    def test_creation_suivi_et_controle_separe_du_lot(self):
        self.client.force_authenticate(self.operateur)
        response = self.client.post(
            "/api/lots-numerisation/",
            {
                "numero_lot": "LOT-TEST-001",
                "date_debut": "2026-11-17",
                "nb_documents_prevus": 10,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        lot_id = response.data["id"]
        self.assertEqual(response.data["operateur"], self.operateur.pk)
        self.assertEqual(response.data["statut"], LotNumerisation.Statut.CREE)
        self.assertTrue(
            JournalAudit.objects.filter(
                action=JournalAudit.Action.CREATION,
                entite_cible="LotNumerisation",
                id_cible=lot_id,
            ).exists()
        )

        response = self.client.post(
            f"/api/lots-numerisation/{lot_id}/changer-statut/",
            {"statut": LotNumerisation.Statut.EN_COURS},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        response = self.client.post(
            f"/api/lots-numerisation/{lot_id}/changer-statut/",
            {"statut": LotNumerisation.Statut.EN_CONTROLE},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.client.force_authenticate(self.controleur)
        response = self.client.post(
            f"/api/lots-numerisation/{lot_id}/controles/",
            {
                "taux_conformite": 96.5,
                "decision": "conforme",
                "commentaire": "Échantillon conforme.",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["controleur"], self.controleur.pk)
        lot = LotNumerisation.objects.get(pk=lot_id)
        self.assertEqual(lot.statut, LotNumerisation.Statut.VALIDE)
        self.assertTrue(
            JournalAudit.objects.filter(
                action=JournalAudit.Action.VALIDATION,
                entite_cible="LotNumerisation",
                id_cible=lot_id,
            ).exists()
        )

    def test_tache_ocr_demarre_en_attente_et_est_auditee(self):
        type_document = TypeDocument.objects.create(
            code="OCR_TEST",
            libelle="Document OCR test",
        )
        document = Document.objects.create(
            reference="OCR-DOC-001",
            titre="Document à traiter",
            type_document=type_document,
            cree_par=self.operateur,
        )
        self.client.force_authenticate(self.operateur)
        response = self.client.post(
            "/api/taches-ocr/",
            {"document": document.pk, "langue": "ara+fra"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        tache = TacheOCR.objects.get(pk=response.data["id"])
        self.assertEqual(tache.statut, TacheOCR.Statut.EN_ATTENTE)
        self.assertTrue(
            JournalAudit.objects.filter(
                action=JournalAudit.Action.CREATION,
                entite_cible="TacheOCR",
                id_cible=tache.pk,
            ).exists()
        )

    def test_demande_sans_jeton_est_refusee(self):
        response = self.client.get("/api/lots-numerisation/")
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
