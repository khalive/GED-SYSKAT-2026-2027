from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounts.models import JournalAudit, Permission, Role, Utilisateur
from apps.conservation.models import EmplacementPhysique, RegleConservation
from apps.documents.models import Document, Dossier, TypeDocument, VersionDocument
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
            "type_document.consulter",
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
                    "type_document.consulter",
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
        type_document = TypeDocument.objects.create(
            code="LOT_CONFORME",
            libelle="Document du lot conforme",
        )
        document = Document.objects.create(
            reference="DOC-LOT-CONFORME",
            titre="Document à contrôler",
            type_document=type_document,
            lot_id=lot_id,
            cree_par=self.operateur,
            statut=Document.Statut.EN_INDEXATION,
        )
        version = VersionDocument.objects.create(
            document=document,
            numero_version=1,
            fichier=SimpleUploadedFile("lot.pdf", b"%PDF-1.4 test"),
            courante=True,
        )
        self.addCleanup(lambda: version.fichier.delete(save=False))
        TacheOCR.objects.create(
            document=document,
            statut=TacheOCR.Statut.TERMINEE,
            progression=100,
            pages_total=1,
            pages_traitees=1,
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
                "taille_echantillon": 1,
                "documents_conformes": 1,
                "decision": "conforme",
                "commentaire": "Échantillon conforme.",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["controleur"], self.controleur.pk)
        self.assertEqual(response.data["taux_conformite"], 100)
        lot = LotNumerisation.objects.get(pk=lot_id)
        self.assertEqual(lot.statut, LotNumerisation.Statut.VALIDE)
        document.refresh_from_db()
        self.assertEqual(document.statut, Document.Statut.VALIDE)
        self.assertTrue(
            JournalAudit.objects.filter(
                action=JournalAudit.Action.VALIDATION,
                entite_cible="LotNumerisation",
                id_cible=lot_id,
            ).exists()
        )
        role_archiviste = Role.objects.get(code="archiviste")
        archiviste = Utilisateur.objects.create_user(
            username="archiviste-integration-lot",
            email="archiviste-integration-lot@example.com",
            password="Test-password-42!",
            type_utilisateur=Utilisateur.TypeUtilisateur.ARCHIVISTE,
        )
        archiviste.roles.add(role_archiviste)
        self.client.force_authenticate(archiviste)
        dossier = Dossier.objects.create(
            cote="DOS-LOT-TEST-001",
            intitule="Dossier du lot",
        )
        emplacement = EmplacementPhysique.objects.create(
            salle="2",
            rayon="A",
            boite="37",
        )
        RegleConservation.objects.create(
            type_document=type_document,
            libelle="Conservation définitive",
            sort_final=RegleConservation.SortFinal.CONSERVER,
        )
        archivage = self.client.post(
            f"/api/lots-numerisation/{lot_id}/archiver/",
            {
                "documents": [
                    {
                        "document": document.pk,
                        "dossier": dossier.pk,
                        "emplacement": emplacement.pk,
                    }
                ]
            },
            format="json",
        )
        self.assertEqual(archivage.status_code, status.HTTP_200_OK)
        document.refresh_from_db()
        self.assertEqual(document.statut, Document.Statut.ARCHIVE)
        self.assertTrue(
            JournalAudit.objects.filter(
                entite_cible="Document",
                id_cible=document.pk,
                details__evenement="archivage",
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

    def test_operateur_ne_voit_et_ne_traite_que_ses_lots(self):
        autre_operateur = Utilisateur.objects.create_user(
            username="autre-operateur",
            email="autre-operateur@example.com",
            password="Test-password-42!",
            type_utilisateur=Utilisateur.TypeUtilisateur.OPERATEUR,
        )
        autre_operateur.roles.add(self.role_operateur)
        lot_propre = LotNumerisation.objects.create(
            numero_lot="LOT-PROPRE",
            operateur=self.operateur,
        )
        lot_autre = LotNumerisation.objects.create(
            numero_lot="LOT-AUTRE",
            operateur=autre_operateur,
        )
        self.client.force_authenticate(self.operateur)

        response = self.client.get("/api/lots-numerisation/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual([lot["id"] for lot in response.data["results"]], [lot_propre.pk])

        response = self.client.get(f"/api/lots-numerisation/{lot_autre.pk}/")
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

        response = self.client.post(
            f"/api/lots-numerisation/{lot_autre.pk}/importer/",
            {},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_import_operateur_exige_un_type_visible_et_trace_le_fichier(self):
        type_par_defaut = TypeDocument.objects.create(
            code="IMPORT_TYPE_DEFAUT",
            libelle="Type par défaut",
        )
        type_choisi = TypeDocument.objects.create(
            code="IMPORT_TYPE_CHOISI",
            libelle="Type choisi",
        )
        role_non_autorise = Role.objects.create(
            code="role_import_restreint",
            libelle="Rôle import restreint",
        )
        type_restreint = TypeDocument.objects.create(
            code="IMPORT_TYPE_RESTREINT",
            libelle="Type restreint",
        )
        type_restreint.roles_autorises.add(role_non_autorise)
        lot = LotNumerisation.objects.create(
            numero_lot="LOT-IMPORT-TYPE",
            operateur=self.operateur,
        )
        self.client.force_authenticate(self.operateur)

        sans_type = self.client.post(
            f"/api/lots-numerisation/{lot.pk}/importer/",
            {"fichiers": SimpleUploadedFile("document.pdf", b"%PDF-1.4\n%%EOF")},
            format="multipart",
        )
        self.assertEqual(sans_type.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("type_document", sans_type.data)

        fichier = SimpleUploadedFile("document.pdf", b"%PDF-1.4\n%%EOF")
        interdit = self.client.post(
            f"/api/lots-numerisation/{lot.pk}/importer/",
            {"type_document": type_restreint.pk, "fichiers": fichier},
            format="multipart",
        )
        self.assertEqual(interdit.status_code, status.HTTP_404_NOT_FOUND)

        fichier = SimpleUploadedFile("document.pdf", b"%PDF-1.4\n%%EOF")
        response = self.client.post(
            f"/api/lots-numerisation/{lot.pk}/importer/",
            {"type_document": type_choisi.pk, "fichiers": fichier},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        document = Document.objects.get(lot=lot)
        self.assertEqual(document.type_document, type_choisi)
        self.assertNotEqual(document.type_document, type_par_defaut)
        self.assertEqual(document.statut, Document.Statut.EN_INDEXATION)
        version = VersionDocument.objects.get(document=document)
        self.addCleanup(lambda: version.fichier.delete(save=False))
        self.assertTrue(
            JournalAudit.objects.filter(
                entite_cible="LotNumerisation",
                id_cible=lot.pk,
                details__evenement="import_documents",
                details__nb_documents=1,
            ).exists()
        )

    def test_decision_reprise_puis_rejet_met_a_jour_documents_et_preserve_historique(self):
        type_document = TypeDocument.objects.create(
            code="LOT_REPRISE_REJET",
            libelle="Document à reprendre",
        )
        lot = LotNumerisation.objects.create(
            numero_lot="LOT-REPRISE-REJET",
            operateur=self.operateur,
            statut=LotNumerisation.Statut.EN_CONTROLE,
        )
        document = Document.objects.create(
            reference="DOC-REPRISE-REJET",
            titre="Document à corriger",
            type_document=type_document,
            lot=lot,
            cree_par=self.operateur,
            statut=Document.Statut.EN_CONTROLE,
        )
        version = VersionDocument.objects.create(
            document=document,
            numero_version=1,
            fichier=SimpleUploadedFile("reprise.pdf", b"%PDF-1.4 test"),
            courante=True,
        )
        self.addCleanup(lambda: version.fichier.delete(save=False))
        TacheOCR.objects.create(
            document=document,
            statut=TacheOCR.Statut.TERMINEE,
            progression=100,
            pages_total=1,
            pages_traitees=1,
        )
        self.client.force_authenticate(self.controleur)

        reprise = self.client.post(
            f"/api/lots-numerisation/{lot.pk}/controles/",
            {
                "taille_echantillon": 1,
                "documents_conformes": 0,
                "decision": "a_reprendre",
                "commentaire": "Corriger les métadonnées.",
            },
            format="json",
        )
        self.assertEqual(reprise.status_code, status.HTTP_201_CREATED)
        lot.refresh_from_db()
        document.refresh_from_db()
        self.assertEqual(lot.statut, LotNumerisation.Statut.A_REPRENDRE)
        self.assertEqual(document.statut, Document.Statut.EN_INDEXATION)

        response = self.client.get(f"/api/lots-numerisation/{lot.pk}/controles/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["count"], 1)

        self.client.force_authenticate(self.operateur)
        response = self.client.post(
            f"/api/lots-numerisation/{lot.pk}/changer-statut/",
            {"statut": LotNumerisation.Statut.EN_CONTROLE},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.client.force_authenticate(self.controleur)
        rejet = self.client.post(
            f"/api/lots-numerisation/{lot.pk}/controles/",
            {
                "taille_echantillon": 1,
                "documents_conformes": 0,
                "decision": "rejete",
                "commentaire": "Document non conforme.",
            },
            format="json",
        )
        self.assertEqual(rejet.status_code, status.HTTP_201_CREATED)
        lot.refresh_from_db()
        document.refresh_from_db()
        self.assertEqual(lot.statut, LotNumerisation.Statut.REJETE)
        self.assertEqual(document.statut, Document.Statut.REJETE)
        self.assertEqual(lot.controles.count(), 2)

    def test_controleur_ne_peut_pas_controler_son_propre_lot(self):
        lot = LotNumerisation.objects.create(
            numero_lot="LOT-CONTROLE-PROPRE",
            operateur=self.controleur,
            statut=LotNumerisation.Statut.EN_CONTROLE,
        )
        self.client.force_authenticate(self.controleur)

        response = self.client.post(
            f"/api/lots-numerisation/{lot.pk}/controles/",
            {
                "taille_echantillon": 1,
                "documents_conformes": 1,
                "decision": "conforme",
                "commentaire": "",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(lot.controles.count(), 0)

    def test_controle_enregistre_un_echantillon_de_50_dont_48_conformes(self):
        type_document = TypeDocument.objects.create(
            code="LOT-ECHANTILLON-500",
            libelle="Documents contrôlés par échantillon",
        )
        lot = LotNumerisation.objects.create(
            numero_lot="LOT-ECHANTILLON-500",
            operateur=self.operateur,
            statut=LotNumerisation.Statut.EN_CONTROLE,
            nb_documents_prevus=500,
        )
        Document.objects.bulk_create(
            [
                Document(
                    reference=f"DOC-ECHANTILLON-{index:03d}",
                    titre=f"Document {index}",
                    type_document=type_document,
                    lot=lot,
                    cree_par=self.operateur,
                    statut=Document.Statut.EN_CONTROLE,
                )
                for index in range(500)
            ]
        )
        self.client.force_authenticate(self.controleur)

        response = self.client.post(
            f"/api/lots-numerisation/{lot.pk}/controles/",
            {
                "taille_echantillon": 50,
                "documents_conformes": 48,
                "decision": "conforme",
                "commentaire": "48 documents conformes sur 50.",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["taille_echantillon"], 50)
        self.assertEqual(response.data["documents_conformes"], 48)
        self.assertEqual(response.data["taux_conformite"], 96)

    def test_soumission_exige_ocr_termine_et_metadonnees_obligatoires(self):
        type_document = TypeDocument.objects.create(
            code="LOT-METADONNEES",
            libelle="Document avec métadonnées obligatoires",
        )
        type_document.champs.create(nom="annee", obligatoire=True)
        lot = LotNumerisation.objects.create(
            numero_lot="LOT-METADONNEES",
            operateur=self.operateur,
            statut=LotNumerisation.Statut.EN_COURS,
        )
        document = Document.objects.create(
            reference="DOC-LOT-METADONNEES",
            titre="Document incomplet",
            type_document=type_document,
            lot=lot,
            cree_par=self.operateur,
            statut=Document.Statut.EN_INDEXATION,
        )
        version = VersionDocument.objects.create(
            document=document,
            numero_version=1,
            fichier=SimpleUploadedFile("metadata.pdf", b"%PDF-1.4 test"),
            courante=True,
        )
        self.addCleanup(lambda: version.fichier.delete(save=False))
        tache = TacheOCR.objects.create(
            document=document,
            statut=TacheOCR.Statut.EN_COURS,
        )
        self.client.force_authenticate(self.operateur)

        incomplet = self.client.post(
            f"/api/lots-numerisation/{lot.pk}/changer-statut/",
            {"statut": LotNumerisation.Statut.EN_CONTROLE},
            format="json",
        )
        self.assertEqual(incomplet.status_code, status.HTTP_400_BAD_REQUEST)

        document.metadonnees = {"annee": 1995}
        document.save(update_fields=["metadonnees"])
        tache.terminer(95, "Texte extrait")
        complet = self.client.post(
            f"/api/lots-numerisation/{lot.pk}/changer-statut/",
            {"statut": LotNumerisation.Statut.EN_CONTROLE},
            format="json",
        )
        self.assertEqual(complet.status_code, status.HTTP_200_OK)

    def test_operateur_ne_peut_pas_soumettre_un_lot_vide(self):
        lot = LotNumerisation.objects.create(
            numero_lot="LOT-SANS-DOCUMENT",
            operateur=self.operateur,
        )
        self.client.force_authenticate(self.operateur)

        response = self.client.post(
            f"/api/lots-numerisation/{lot.pk}/changer-statut/",
            {"statut": LotNumerisation.Statut.EN_CONTROLE},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_archiviste_archive_un_lot_valide_avec_une_trace_par_document(self):
        role_archiviste = Role.objects.get(code="archiviste")
        archiviste = Utilisateur.objects.create_user(
            username="archiviste-lot-test",
            email="archiviste-lot-test@example.com",
            password="Test-password-42!",
            type_utilisateur=Utilisateur.TypeUtilisateur.ARCHIVISTE,
        )
        archiviste.roles.add(role_archiviste)
        lot = LotNumerisation.objects.create(
            numero_lot="LOT-A-ARCHIVER",
            operateur=self.operateur,
            statut=LotNumerisation.Statut.VALIDE,
        )
        type_document = TypeDocument.objects.create(
            code="LOT_ARCHIVISTE",
            libelle="Document à archiver",
        )
        document = Document.objects.create(
            reference="DOC-LOT-ARCHIVISTE",
            titre="Document validé",
            type_document=type_document,
            lot=lot,
            cree_par=self.operateur,
            statut=Document.Statut.VALIDE,
        )
        dossier = Dossier.objects.create(cote="DOS-ARCH-001", intitule="Dossier étudiant")
        emplacement = EmplacementPhysique.objects.create(
            salle="2", rayon="A", boite="37"
        )
        RegleConservation.objects.create(
            type_document=type_document,
            libelle="Conservation définitive",
            sort_final=RegleConservation.SortFinal.CONSERVER,
        )
        payload = {
            "documents": [
                {
                    "document": document.pk,
                    "dossier": dossier.pk,
                    "emplacement": emplacement.pk,
                }
            ]
        }
        self.client.force_authenticate(archiviste)

        response = self.client.post(
            f"/api/lots-numerisation/{lot.pk}/archiver/",
            payload,
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["nb_documents_archives"], 1)
        self.assertTrue(response.data["lot"]["tous_archives"])
        document.refresh_from_db()
        self.assertEqual(document.statut, Document.Statut.ARCHIVE)
        self.assertTrue(
            JournalAudit.objects.filter(
                action=JournalAudit.Action.VALIDATION,
                entite_cible="Document",
                id_cible=document.pk,
                details__evenement="archivage",
                details__lot_id=lot.pk,
            ).exists()
        )
        self.assertTrue(
            JournalAudit.objects.filter(
                action=JournalAudit.Action.VALIDATION,
                entite_cible="LotNumerisation",
                id_cible=lot.pk,
                details__evenement="archivage_lot",
            ).exists()
        )

        response = self.client.post(
            f"/api/lots-numerisation/{lot.pk}/archiver/",
            payload,
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["nb_documents_archives"], 0)
        self.assertEqual(
            JournalAudit.objects.filter(
                entite_cible="Document",
                id_cible=document.pk,
                details__evenement="archivage",
            ).count(),
            1,
        )

    def test_archiviste_ne_peut_pas_archiver_un_lot_vide_ou_non_conforme(self):
        role_archiviste = Role.objects.get(code="archiviste")
        archiviste = Utilisateur.objects.create_user(
            username="archiviste-lot-invalide",
            email="archiviste-lot-invalide@example.com",
            password="Test-password-42!",
            type_utilisateur=Utilisateur.TypeUtilisateur.ARCHIVISTE,
        )
        archiviste.roles.add(role_archiviste)
        lot_vide = LotNumerisation.objects.create(
            numero_lot="LOT-VIDE-ARCHIVISTE",
            operateur=self.operateur,
            statut=LotNumerisation.Statut.VALIDE,
        )
        lot_non_conforme = LotNumerisation.objects.create(
            numero_lot="LOT-NON-CONFORME-ARCHIVISTE",
            operateur=self.operateur,
            statut=LotNumerisation.Statut.VALIDE,
        )
        type_document = TypeDocument.objects.create(
            code="LOT_ARCHIVISTE_NON_CONFORME",
            libelle="Document non conforme à archiver",
        )
        document = Document.objects.create(
            reference="DOC-LOT-NON-CONFORME-ARCHIVISTE",
            titre="Document rejeté",
            type_document=type_document,
            lot=lot_non_conforme,
            cree_par=self.operateur,
            statut=Document.Statut.REJETE,
        )
        self.client.force_authenticate(archiviste)

        vide = self.client.post(
            f"/api/lots-numerisation/{lot_vide.pk}/archiver/",
            {},
            format="json",
        )
        non_conforme = self.client.post(
            f"/api/lots-numerisation/{lot_non_conforme.pk}/archiver/",
            {},
            format="json",
        )

        self.assertEqual(vide.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(non_conforme.status_code, status.HTTP_409_CONFLICT)
        document.refresh_from_db()
        self.assertEqual(document.statut, Document.Statut.REJETE)
