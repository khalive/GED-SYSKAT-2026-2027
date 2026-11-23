from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounts.models import JournalAudit, Permission, Role, Utilisateur
from .models import Classification, Document, TypeDocument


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
