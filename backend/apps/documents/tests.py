from django.urls import reverse
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounts.models import JournalAudit, Permission, Role, Utilisateur
from apps.digitization.models import LotNumerisation
from .models import (
    ChampMetadonnee,
    Classification,
    Document,
    Page,
    TypeDocument,
    VersionDocument,
)


class APITypeDocumentTests(APITestCase):
    def setUp(self):
        self.permission_consulter, _ = Permission.objects.get_or_create(
            code="type_document.consulter",
            defaults={"ressource": "type_document", "action": "consulter"},
        )
        self.permission_gerer, _ = Permission.objects.get_or_create(
            code="type_document.gerer",
            defaults={"ressource": "type_document", "action": "gerer"},
        )
        self.permission_document, _ = Permission.objects.get_or_create(
            code="document.consulter",
            defaults={"ressource": "document", "action": "consulter"},
        )
        self.permission_creer, _ = Permission.objects.get_or_create(
            code="document.creer",
            defaults={"ressource": "document", "action": "creer"},
        )
        self.permission_modifier, _ = Permission.objects.get_or_create(
            code="document.modifier",
            defaults={"ressource": "document", "action": "modifier"},
        )
        self.permission_valider, _ = Permission.objects.get_or_create(
            code="document.valider",
            defaults={"ressource": "document", "action": "valider"},
        )
        self.role = Role.objects.create(code="role_documents_test", libelle="Test documents")
        self.role.permissions.add(
            self.permission_consulter,
            self.permission_gerer,
            self.permission_document,
            self.permission_creer,
            self.permission_modifier,
            self.permission_valider,
        )
        self.user = Utilisateur.objects.create_user(
            username="operateur-test",
            email="operateur-test@example.com",
            password="Test-password-42!",
            type_utilisateur=Utilisateur.TypeUtilisateur.OPERATEUR,
        )
        self.user.roles.add(self.role)
        self.client.force_authenticate(self.user)

    def creer_type(self, code="DIPLOME", roles=None):
        type_document = TypeDocument.objects.create(
            code=code,
            libelle="Diplôme",
            confidentiel=False,
        )
        if roles is not None:
            type_document.roles_autorises.set(roles)
        return type_document

    def test_api_exige_authentification_et_permission(self):
        self.client.force_authenticate(user=None)
        response = self.client.get("/api/types-documents/")
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

        sans_droit = Utilisateur.objects.create_user(
            username="sans-droit",
            email="sans-droit@example.com",
            password="Test-password-42!",
        )
        self.client.force_authenticate(sans_droit)
        response = self.client.get("/api/types-documents/")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_creation_audit_et_code_unique(self):
        response = self.client.post(
            "/api/types-documents/",
            {"code": "DIPLOME", "libelle": "Diplôme", "libelle_ar": "", "confidentiel": False},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertTrue(
            JournalAudit.objects.filter(
                action=JournalAudit.Action.CREATION,
                entite_cible="TypeDocument",
                id_cible=response.data["id"],
            ).exists()
        )

        response = self.client.post(
            "/api/types-documents/",
            {"code": "DIPLOME", "libelle": "Autre diplôme"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        response = self.client.post(
            "/api/types-documents/",
            {"code": "diplome invalide", "libelle": "Invalide"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_type_confidentiel_est_masque_aux_roles_non_privilegies(self):
        TypeDocument.objects.create(
            code="TYPE_CONFIDENTIEL",
            libelle="Type confidentiel",
            confidentiel=True,
        )

        response = self.client.get("/api/types-documents/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        codes = {type_document["code"] for type_document in response.data["results"]}
        self.assertNotIn("TYPE_CONFIDENTIEL", codes)

    def test_metadonnees_obligatoires_et_types_sont_valides(self):
        type_document = self.creer_type()
        response = self.client.post(
            f"/api/types-documents/{type_document.pk}/champs/",
            {"nom": "mention", "type_champ": "texte", "obligatoire": True},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        base = {
            "reference": "DOC-001",
            "titre": "Diplôme de test",
            "type_document": type_document.pk,
            "metadonnees": {},
        }
        response = self.client.post("/api/documents/", base, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(
            response.data["metadonnees"]["mention"][0],
            "Ce champ est obligatoire.",
        )

        base["reference"] = "DOC-INCONNU"
        base["metadonnees"] = {"mention": "Licence", "inconnu": "valeur"}
        response = self.client.post("/api/documents/", base, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        base["metadonnees"] = {"mention": 2026}
        response = self.client.post("/api/documents/", base, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        base["reference"] = "DOC-002"
        base["metadonnees"] = {"mention": "Licence"}
        response = self.client.post("/api/documents/", base, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["cree_par"], self.user.pk)
        self.assertTrue(
            JournalAudit.objects.filter(
                action=JournalAudit.Action.CREATION,
                entite_cible="Document",
                id_cible=response.data["id"],
            ).exists()
        )

    def test_modification_preserve_les_anciennes_metadonnees_du_type(self):
        type_document = self.creer_type()
        champ = ChampMetadonnee.objects.create(
            type_document=type_document,
            nom="mention",
            type_champ="texte",
        )
        document = Document.objects.create(
            reference="DOC-ANCIENNE-METADONNEE",
            titre="Document avec un ancien champ",
            type_document=type_document,
            metadonnees={"mention": "Licence"},
            cree_par=self.user,
        )
        champ.delete()

        response = self.client.patch(
            f"/api/documents/{document.pk}/",
            {"metadonnees": {"mention": "Licence modifiée"}},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        document.refresh_from_db()
        self.assertEqual(document.metadonnees, {"mention": "Licence modifiée"})

    def test_createur_peut_lire_les_types_visibles_sans_pouvoir_les_modifier(self):
        type_document = self.creer_type()
        role_autorise = Role.objects.create(
            code="role_type_restreint_test",
            libelle="Rôle autorisé au type restreint",
        )
        type_restreint = self.creer_type("TYPE_RESTREINT")
        type_restreint.roles_autorises.set([role_autorise])

        role_createur = Role.objects.create(
            code="role_creation_document_seule_test",
            libelle="Création de documents seulement",
        )
        role_createur.permissions.add(self.permission_creer)
        createur = Utilisateur.objects.create_user(
            username="createur-sans-lecture-types",
            email="createur-sans-lecture-types@example.com",
            password="Test-password-42!",
            type_utilisateur=Utilisateur.TypeUtilisateur.OPERATEUR,
        )
        createur.roles.add(role_createur)
        self.client.force_authenticate(createur)

        response = self.client.get("/api/types-documents/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            [resultat["id"] for resultat in response.data["results"]],
            [type_document.pk],
        )

        response = self.client.get(f"/api/types-documents/{type_document.pk}/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["id"], type_document.pk)

        response = self.client.patch(
            f"/api/types-documents/{type_document.pk}/",
            {"libelle": "Modification interdite"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        response = self.client.post(
            "/api/documents/",
            {
                "reference": "DOC-CREATEUR-SEUL",
                "titre": "Fiche créée",
                "type_document": type_document.pk,
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertTrue(
            Document.objects.filter(
                pk=response.data["id"],
                reference="DOC-CREATEUR-SEUL",
                type_document=type_document,
            ).exists()
        )

    def test_creation_document_valide_champs_obligatoires_annee_et_reference_unique(self):
        type_document = self.creer_type()
        base = {"type_document": type_document.pk}

        response = self.client.post(
            "/api/documents/",
            {**base, "reference": "", "titre": ""},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("reference", response.data)
        self.assertIn("titre", response.data)

        response = self.client.post(
            "/api/documents/",
            {
                **base,
                "reference": "DOC-ANNEE-INVALIDE",
                "titre": "Année invalide",
                "annee_document": -1,
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("annee_document", response.data)

        response = self.client.post(
            "/api/documents/",
            {
                **base,
                "reference": "DOC-REFERENCE-UNIQUE",
                "titre": "Première fiche",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertTrue(
            Document.objects.filter(
                pk=response.data["id"],
                reference="DOC-REFERENCE-UNIQUE",
            ).exists()
        )

        response = self.client.post(
            "/api/documents/",
            {
                **base,
                "reference": "DOC-REFERENCE-UNIQUE",
                "titre": "Référence en doublon",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("reference", response.data)

    def test_type_utilise_est_protege_et_document_non_visible_masque(self):
        type_document = self.creer_type()
        Document.objects.create(
            reference="DOC-PROTEGE",
            titre="Document protégé",
            type_document=type_document,
            cree_par=self.user,
        )
        response = self.client.delete(f"/api/types-documents/{type_document.pk}/")
        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)

        role_autre = Role.objects.create(code="role_cache_test", libelle="Rôle caché")
        type_cache = self.creer_type("CACHE", roles=[role_autre])
        document_cache = Document.objects.create(
            reference="DOC-CACHE",
            titre="Document caché",
            type_document=type_cache,
            cree_par=self.user,
        )
        response = self.client.get(f"/api/documents/{document_cache.pk}/")
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_filtrage_par_classification(self):
        type_document = self.creer_type(roles=[self.role])
        Document.objects.create(
            reference="DOC-INTERNE",
            titre="Visible",
            type_document=type_document,
            classification=Classification.INTERNE,
            cree_par=self.user,
        )
        Document.objects.create(
            reference="DOC-CONF",
            titre="Confidentiel",
            type_document=type_document,
            classification=Classification.CONFIDENTIEL,
            cree_par=self.user,
        )
        response = self.client.get("/api/documents/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        references = {document["reference"] for document in response.data["results"]}
        self.assertEqual(references, {"DOC-INTERNE"})


class APIOperateurDocumentsTests(APITestCase):
    def setUp(self):
        codes = (
            "document.consulter",
            "document.creer",
            "document.modifier",
            "type_document.consulter",
            "dossier.consulter",
            "ocr.corriger",
        )
        permissions = {}
        for code in codes:
            ressource, action = code.rsplit(".", 1)
            permissions[code], _ = Permission.objects.get_or_create(
                code=code,
                defaults={"ressource": ressource, "action": action},
            )
        role = Role.objects.create(
            code="role_operateur_documents_test",
            libelle="Opérateur documents test",
        )
        role.permissions.add(*permissions.values())
        self.operateur = Utilisateur.objects.create_user(
            username="operateur-documents-test",
            email="operateur-documents-test@example.com",
            password="Test-password-42!",
            type_utilisateur=Utilisateur.TypeUtilisateur.OPERATEUR,
        )
        self.operateur.roles.add(role)
        self.type_document = TypeDocument.objects.create(
            code="DOC_TEST_OPERATEUR",
            libelle="Type opérateur test",
        )
        self.client.force_authenticate(self.operateur)

    def creer_document(self, reference, statut):
        return Document.objects.create(
            reference=reference,
            titre="Document opérateur",
            type_document=self.type_document,
            statut=statut,
            cree_par=self.operateur,
        )

    def test_operateur_soumet_une_fiche_seulement_apres_avoir_televerse_un_fichier(self):
        response = self.client.post(
            "/api/documents/",
            {
                "reference": "DOC-OPERATEUR-SOUMISSION",
                "titre": "Fiche à indexer",
                "type_document": self.type_document.pk,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        document_id = response.data["id"]

        response = self.client.post(
            f"/api/documents/{document_id}/changer-statut/",
            {"statut": Document.Statut.EN_INDEXATION},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(
            JournalAudit.objects.filter(
                action=JournalAudit.Action.MODIFICATION,
                entite_cible="Document",
                id_cible=document_id,
                details__nouveau_statut=Document.Statut.EN_INDEXATION,
            ).exists()
        )

        response = self.client.post(
            f"/api/documents/{document_id}/changer-statut/",
            {"statut": Document.Statut.EN_CONTROLE},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(
            Document.objects.get(pk=document_id).statut,
            Document.Statut.EN_INDEXATION,
        )

    def test_operateur_ne_peut_plus_modifier_une_fiche_transmise_au_controle(self):
        document = self.creer_document("DOC-OPERATEUR-LOCK", Document.Statut.EN_CONTROLE)

        response = self.client.patch(
            f"/api/documents/{document.pk}/",
            {"titre": "Modification après transmission"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)

        response = self.client.post(
            f"/api/documents/{document.pk}/versions/",
            {"commentaire": "Version après transmission"},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)

    def test_operateur_ne_peut_pas_valider_archiver_ou_corriger_une_fiche_transmise(self):
        document = self.creer_document("DOC-OPERATEUR-ROLE", Document.Statut.EN_CONTROLE)

        response = self.client.post(
            f"/api/documents/{document.pk}/changer-statut/",
            {"statut": Document.Statut.VALIDE},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        version = VersionDocument.objects.create(
            document=document,
            numero_version=1,
            fichier=SimpleUploadedFile("source.pdf", b"%PDF-1.4 source"),
            courante=True,
        )
        self.addCleanup(lambda: version.fichier.delete(save=False))
        page = Page.objects.create(version=version, numero=1, texte_ocr="Texte initial")
        response = self.client.patch(
            f"/api/pages/{page.pk}/",
            {"texte_ocr": "Texte modifié après transmission"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)


class APIAdministrateurWorkflowTests(APITestCase):
    def setUp(self):
        self.permission_consulter, _ = Permission.objects.get_or_create(
            code="document.consulter",
            defaults={"ressource": "document", "action": "consulter"},
        )
        self.permission_modifier, _ = Permission.objects.get_or_create(
            code="document.modifier",
            defaults={"ressource": "document", "action": "modifier"},
        )
        self.role_administrateur = Role.objects.get(code="administrateur")
        self.role_administrateur.permissions.add(
            self.permission_consulter,
            self.permission_modifier,
        )
        self.administrateur = Utilisateur.objects.create_user(
            username="administrateur-workflow-test",
            email="administrateur-workflow-test@example.com",
            password="Test-password-42!",
            type_utilisateur=Utilisateur.TypeUtilisateur.ADMINISTRATEUR,
            is_superuser=True,
        )
        self.administrateur.roles.add(self.role_administrateur)
        self.type_document = TypeDocument.objects.create(
            code="DOC_TEST_ADMIN",
            libelle="Type administrateur test",
        )
        self.document = Document.objects.create(
            reference="DOC-ADMIN-WORKFLOW",
            titre="Document test",
            type_document=self.type_document,
            cree_par=self.administrateur,
        )
        self.client.force_authenticate(self.administrateur)

    def test_administrateur_ne_peut_pas_changer_le_statut_ni_verifier_integrite(self):
        changement_statut = self.client.post(
            f"/api/documents/{self.document.pk}/changer-statut/",
            {"statut": Document.Statut.EN_INDEXATION},
            format="json",
        )
        verification_integrite = self.client.get(
            f"/api/documents/{self.document.pk}/verifier-integrite/"
        )

        self.assertEqual(changement_statut.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(
            verification_integrite.status_code,
            status.HTTP_403_FORBIDDEN,
        )

    def test_administrateur_n_a_pas_les_droits_operationnels_des_quatre_entites(self):
        permissions = set(
            self.role_administrateur.permissions.values_list("code", flat=True)
        )
        prefixes_operationnels = (
            "demandes.",
            "lots.",
            "dossier.",
            "dossiers_etudiants.",
            "conservation.",
            "emplacements.",
            "eliminations.",
        )

        self.assertTrue(
            all(
                not any(code.startswith(prefix) for code in permissions)
                for prefix in prefixes_operationnels
            )
        )
        self.assertTrue(self.role_administrateur.permissions.filter(code="roles.gerer").exists())


class APIControleurQualiteDocumentsTests(APITestCase):
    def setUp(self):
        codes = ("document.consulter", "document.valider", "type_document.consulter")
        permissions = {}
        for code in codes:
            ressource, action = code.rsplit(".", 1)
            permissions[code], _ = Permission.objects.get_or_create(
                code=code,
                defaults={"ressource": ressource, "action": action},
            )
        self.role = Role.objects.create(
            code="role_controleur_documents_test",
            libelle="Contrôleur documents test",
        )
        self.role.permissions.add(*permissions.values())
        self.controleur = Utilisateur.objects.create_user(
            username="controleur-documents-test",
            email="controleur-documents-test@example.com",
            password="Test-password-42!",
            type_utilisateur=Utilisateur.TypeUtilisateur.CONTROLEUR,
        )
        self.controleur.roles.add(self.role)
        self.operateur = Utilisateur.objects.create_user(
            username="operateur-createur-test",
            email="operateur-createur-test@example.com",
            password="Test-password-42!",
            type_utilisateur=Utilisateur.TypeUtilisateur.OPERATEUR,
        )
        self.type_document = TypeDocument.objects.create(
            code="DOC_TEST_CONTROLEUR",
            libelle="Type contrôleur test",
        )
        self.client.force_authenticate(self.controleur)

    def creer_document(self, reference, statut, lot=None, createur=None):
        return Document.objects.create(
            reference=reference,
            titre="Document contrôlé",
            type_document=self.type_document,
            statut=statut,
            lot=lot,
            cree_par=createur or self.operateur,
        )

    def test_controleur_renvoie_une_fiche_sans_lot_avec_motif_audite(self):
        document = self.creer_document(
            "DOC-CONTROLE-REJET",
            Document.Statut.EN_CONTROLE,
        )

        response = self.client.post(
            f"/api/documents/{document.pk}/rejeter/",
            {"motif": "Métadonnées incomplètes."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["statut"], Document.Statut.EN_INDEXATION)
        self.assertTrue(
            JournalAudit.objects.filter(
                action=JournalAudit.Action.VALIDATION,
                entite_cible="Document",
                id_cible=document.pk,
                details__evenement="rejet_pour_correction",
                details__motif="Métadonnées incomplètes.",
            ).exists()
        )

    def test_controleur_ne_peut_pas_valider_son_propre_document(self):
        document = self.creer_document(
            "DOC-CONTROLE-PROPRE",
            Document.Statut.EN_CONTROLE,
            createur=self.controleur,
        )
        response = self.client.post(
            f"/api/documents/{document.pk}/rejeter/",
            {"motif": "Correction requise."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_controleur_ne_peut_pas_archiver_ni_decider_hors_du_workflow_de_lot(self):
        document_valide = self.creer_document(
            "DOC-CONTROLE-ARCHIVE",
            Document.Statut.VALIDE,
        )
        response = self.client.post(
            f"/api/documents/{document_valide.pk}/changer-statut/",
            {"statut": Document.Statut.ARCHIVE},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)


        lot = LotNumerisation.objects.create(
            numero_lot="LOT-CONTROLE-DIRECT",
            operateur=self.operateur,
            statut=LotNumerisation.Statut.EN_CONTROLE,
        )
        document_lot = self.creer_document(
            "DOC-CONTROLE-LOT",
            Document.Statut.EN_CONTROLE,
            lot=lot,
        )
        response = self.client.post(
            f"/api/documents/{document_lot.pk}/changer-statut/",
            {"statut": Document.Statut.VALIDE},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        response = self.client.post(
            f"/api/documents/{document_lot.pk}/rejeter/",
            {"motif": "Décision via le lot obligatoire."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        archiviste = Role.objects.get(code="archiviste")
        self.assertFalse(
            archiviste.permissions.filter(code="document.valider").exists()
        )
        self.assertFalse(
            archiviste.permissions.filter(
                code__in=("document.creer", "document.modifier")
            ).exists()
        )
        self.assertTrue(
            archiviste.permissions.filter(code="documents.classer").exists()
        )

    def test_role_archiviste_archive_les_fiches_validees_sans_gerer_leur_indexation(self):
        role_archiviste = Role.objects.get(code="archiviste")
        archiviste = Utilisateur.objects.create_user(
            username="archiviste-documents-test",
            email="archiviste-documents-test@example.com",
            password="Test-password-42!",
            type_utilisateur=Utilisateur.TypeUtilisateur.ARCHIVISTE,
        )
        archiviste.roles.add(role_archiviste)
        document = self.creer_document(
            "DOC-ARCHIVISTE-STANDALONE",
            Document.Statut.VALIDE,
        )
        self.client.force_authenticate(archiviste)

        self.assertFalse(archiviste.a_permission("document.creer"))
        self.assertFalse(archiviste.a_permission("document.modifier"))
        self.assertFalse(archiviste.a_permission("document.valider"))
        self.assertTrue(archiviste.a_permission("documents.classer"))
        creation = self.client.post(
            "/api/documents/",
            {
                "reference": "DOC-ARCHIVISTE-INTERDIT",
                "titre": "Création interdite",
                "type_document": self.type_document.pk,
            },
            format="json",
        )
        self.assertEqual(creation.status_code, status.HTTP_403_FORBIDDEN)
        modification = self.client.patch(
            f"/api/documents/{document.pk}/",
            {"titre": "Modification interdite"},
            format="json",
        )
        self.assertEqual(modification.status_code, status.HTTP_403_FORBIDDEN)

        archivage = self.client.post(
            f"/api/documents/{document.pk}/changer-statut/",
            {"statut": Document.Statut.ARCHIVE},
            format="json",
        )

        self.assertEqual(archivage.status_code, status.HTTP_200_OK)
        document.refresh_from_db()
        self.assertEqual(document.statut, Document.Statut.ARCHIVE)
        self.assertTrue(
            JournalAudit.objects.filter(
                action=JournalAudit.Action.VALIDATION,
                entite_cible="Document",
                id_cible=document.pk,
                details__ancien_statut=Document.Statut.VALIDE,
                details__nouveau_statut=Document.Statut.ARCHIVE,
            ).exists()
        )
        consultation = self.client.get(f"/api/documents/{document.pk}/")
        self.assertEqual(consultation.status_code, status.HTTP_200_OK)

    def test_role_controleur_officiel_peut_rejeter_une_fiche_isolee(self):
        role_controleur = Role.objects.get(code="controleur")
        self.assertTrue(
            role_controleur.permissions.filter(code="document.valider").exists()
        )
        self.controleur.roles.add(role_controleur)
        document = self.creer_document(
            "DOC-CONTROLEUR-OFFICIEL",
            Document.Statut.EN_CONTROLE,
        )

        response = self.client.post(
            f"/api/documents/{document.pk}/rejeter/",
            {"motif": "Métadonnées à corriger."},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["statut"], Document.Statut.EN_INDEXATION)


class APIDesarchivageTests(APITestCase):
    def setUp(self):
        codes = ("document.consulter", "documents.classer")
        role = Role.objects.create(
            code="archiviste_desarchivage_test",
            libelle="Archiviste",
        )
        for code in codes:
            ressource, action = code.rsplit(".", 1)
            permission, _ = Permission.objects.get_or_create(
                code=code,
                defaults={"ressource": ressource, "action": action},
            )
            role.permissions.add(permission)
        self.archiviste = Utilisateur.objects.create_user(
            username="archiviste-desarchivage-test",
            email="archiviste-desarchivage-test@example.com",
            password="Test-password-42!",
            type_utilisateur=Utilisateur.TypeUtilisateur.ARCHIVISTE,
        )
        self.archiviste.roles.add(role)
        type_document = TypeDocument.objects.create(
            code="DOC_DESARCHIVAGE_TEST",
            libelle="Document désarchivable",
        )
        self.document = Document.objects.create(
            reference="DOC-DESARCHIVAGE-001",
            titre="Document archivé",
            type_document=type_document,
            statut=Document.Statut.ARCHIVE,
        )
        self.client.force_authenticate(self.archiviste)

    def test_archiviste_desarchive_avec_motif_et_trace_audit(self):
        response = self.client.post(
            f"/api/documents/{self.document.pk}/desarchiver/",
            {"motif": "Correction du classement physique"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.document.refresh_from_db()
        self.assertEqual(self.document.statut, Document.Statut.VALIDE)
        self.assertTrue(
            JournalAudit.objects.filter(
                entite_cible="Document",
                id_cible=self.document.pk,
                details__evenement="desarchivage",
                details__motif="Correction du classement physique",
            ).exists()
        )

    def test_desarchivage_refuse_sans_motif(self):
        response = self.client.post(
            f"/api/documents/{self.document.pk}/desarchiver/",
            {"motif": ""},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.document.refresh_from_db()
        self.assertEqual(self.document.statut, Document.Statut.ARCHIVE)
