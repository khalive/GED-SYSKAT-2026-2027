from unittest.mock import patch

from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import DatabaseError
from django.urls import reverse
from rest_framework.test import APITestCase

from apps.accounts.models import AncienEtudiant, JournalAudit, Permission, Role, Utilisateur
from apps.core.models import Notification
from apps.digitization.models import LotNumerisation
from apps.documents.models import Document, Dossier, TypeDocument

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
            ("demandes.valider", "documents.signer"),
            "direction",
        )

    def creer_demande(self):
        self.client.force_authenticate(self.etudiant)
        return self.client.post(
            reverse("demande-duplicata-list"),
            {"type_demande": "duplicata_diplome", "motif": "Original perdu"},
            format="json",
        )

    def _rendre_demande_acceptee_et_payee(self, demande):
        type_document = TypeDocument.objects.create(
            code=f"DUPLICATA-TEST-{demande.pk}",
            libelle="Diplôme archivé pour test",
        )
        original = Document.objects.create(
            reference=f"DOC-ORIGINAL-{demande.pk}",
            titre="Diplôme original archivé",
            type_document=type_document,
            statut=Document.Statut.ARCHIVE,
        )
        demande.document_original = original
        demande.statut = DemandeDuplicata.Statut.ACCEPTEE
        demande.save(update_fields=("document_original", "statut"))
        Paiement.objects.create(
            demande=demande,
            montant="2000.00",
            mode=Paiement.Mode.MOBILE_MONEY,
            statut=Paiement.Statut.VALIDE,
            numero_recu=f"REC-TEST-{demande.pk}",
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

    def test_soumission_multipart_cree_demande_et_pieces_en_une_operation(self):
        self.client.force_authenticate(self.etudiant)
        response = self.client.post(
            reverse("demande-duplicata-deposer"),
            {
                "type_demande": "duplicata_diplome",
                "motif": "Original perdu",
                "fichier_cni": SimpleUploadedFile(
                    "cni.pdf", b"%PDF-1.4\nCNI", content_type="application/pdf"
                ),
                "fichier_declaration_perte": SimpleUploadedFile(
                    "perte.pdf", b"%PDF-1.4\nPerte", content_type="application/pdf"
                ),
            },
            format="multipart",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["statut"], DemandeDuplicata.Statut.SOUMISE)
        demande = DemandeDuplicata.objects.get(pk=response.data["id"])
        self.assertEqual(
            set(demande.pieces.values_list("type_piece", flat=True)),
            {"cni", "declaration_perte"},
        )
        self.assertTrue(
            JournalAudit.objects.filter(
                entite_cible="DemandeDuplicata",
                id_cible=demande.pk,
                details__evenement="demande_soumise_avec_pieces",
            ).exists()
        )

    def test_soumission_multipart_refuse_une_piece_invalide_sans_creer_la_demande(self):
        self.client.force_authenticate(self.etudiant)
        response = self.client.post(
            reverse("demande-duplicata-deposer"),
            {
                "type_demande": "duplicata_diplome",
                "motif": "Original perdu",
                "fichier_cni": SimpleUploadedFile(
                    "cni.pdf", b"not a pdf", content_type="application/pdf"
                ),
                "fichier_declaration_perte": SimpleUploadedFile(
                    "perte.pdf", b"%PDF-1.4\nPerte", content_type="application/pdf"
                ),
            },
            format="multipart",
        )

        self.assertEqual(response.status_code, 400)
        self.assertFalse(DemandeDuplicata.objects.exists())

    def test_soumission_duplicata_exige_cni_et_declaration_de_perte(self):
        from django.core.files.uploadedfile import SimpleUploadedFile

        response = self.creer_demande()
        demande_id = response.data["id"]
        url_soumettre = reverse("demande-duplicata-soumettre", args=[demande_id])

        self.client.force_authenticate(self.etudiant)
        refus = self.client.post(url_soumettre, {}, format="json")
        self.assertEqual(refus.status_code, 400)
        self.assertIn("pieces", refus.data)
        self.assertEqual(
            DemandeDuplicata.objects.get(pk=demande_id).statut,
            DemandeDuplicata.Statut.BROUILLON,
        )

        for type_piece in ("cni", "declaration_perte"):
            depot = self.client.post(
                reverse("piece-justificative-deposer", args=[demande_id]),
                {
                    "type_piece": type_piece,
                    "fichier": SimpleUploadedFile(
                        f"{type_piece}.pdf", b"%PDF-1.4\npreuve", content_type="application/pdf"
                    ),
                },
                format="multipart",
            )
            self.assertEqual(depot.status_code, 201)

        soumis = self.client.post(url_soumettre, {}, format="json")
        self.assertEqual(soumis.status_code, 200)
        self.assertEqual(soumis.data["statut"], DemandeDuplicata.Statut.SOUMISE)

    def _preparer_demande_en_verification(self):
        from django.core.files.uploadedfile import SimpleUploadedFile

        response = self.creer_demande()
        demande_id = response.data["id"]
        self.client.force_authenticate(self.etudiant)
        for type_piece in ("cni", "declaration_perte"):
            depot = self.client.post(
                reverse("piece-justificative-deposer", args=[demande_id]),
                {
                    "type_piece": type_piece,
                    "fichier": SimpleUploadedFile(
                        f"{type_piece}-archive.pdf",
                        b"%PDF-1.4\npreuve",
                        content_type="application/pdf",
                    ),
                },
                format="multipart",
            )
            self.assertEqual(depot.status_code, 201)
        self.client.post(
            reverse("demande-duplicata-soumettre", args=[demande_id]), {}, format="json"
        )
        self.client.force_authenticate(self.scolarite)
        self.client.post(
            reverse("demande-duplicata-verifier", args=[demande_id]), {}, format="json"
        )
        for piece in DemandeDuplicata.objects.get(pk=demande_id).pieces.all():
            response = self.client.post(
                reverse("piece-justificative-verifier", args=[piece.pk]), {}, format="json"
            )
            self.assertEqual(response.status_code, 200)
        return DemandeDuplicata.objects.get(pk=demande_id)

    def test_paiement_duplicata_bloque_sans_original_archive_et_accepte_archive_liee(self):
        demande = self._preparer_demande_en_verification()
        type_document = TypeDocument.objects.create(
            code="DIPLOME-WORKFLOW-TEST",
            libelle="Diplôme workflow test",
        )
        non_archive = Document.objects.create(
            reference="DOC-WORKFLOW-NON-ARCHIVE",
            titre="Diplôme non archivé",
            type_document=type_document,
            statut=Document.Statut.VALIDE,
        )
        self.client.force_authenticate(self.scolarite)
        refuser_liaison = self.client.post(
            reverse("demande-duplicata-lier-original", args=[demande.pk]),
            {"reference": non_archive.reference},
            format="json",
        )
        self.assertEqual(refuser_liaison.status_code, 400)
        self.assertIsNone(DemandeDuplicata.objects.get(pk=demande.pk).document_original)

        sans_original = self.client.post(
            reverse("demande-duplicata-demander-paiement", args=[demande.pk]),
            {},
            format="json",
        )
        self.assertEqual(sans_original.status_code, 400)
        self.assertEqual(
            DemandeDuplicata.objects.get(pk=demande.pk).statut,
            DemandeDuplicata.Statut.EN_VERIFICATION,
        )

        lot_en_cours = LotNumerisation.objects.create(
            numero_lot="LOT-WORKFLOW-EN-COURS",
            operateur=self.scolarite,
            statut=LotNumerisation.Statut.EN_COURS,
        )
        archive_lot_non_valide = Document.objects.create(
            reference="DOC-WORKFLOW-LOT-NON-VALIDE",
            titre="Diplôme issu d'un lot non validé",
            type_document=type_document,
            statut=Document.Statut.ARCHIVE,
            lot=lot_en_cours,
        )
        liaison_lot_non_valide = self.client.post(
            reverse("demande-duplicata-lier-original", args=[demande.pk]),
            {"reference": archive_lot_non_valide.reference},
            format="json",
        )
        self.assertEqual(liaison_lot_non_valide.status_code, 400)

        lot_valide = LotNumerisation.objects.create(
            numero_lot="LOT-WORKFLOW-VALIDE",
            operateur=self.scolarite,
            statut=LotNumerisation.Statut.VALIDE,
        )
        archive = Document.objects.create(
            reference="DOC-WORKFLOW-ARCHIVE",
            titre="Diplôme archivé",
            type_document=type_document,
            statut=Document.Statut.ARCHIVE,
            lot=lot_valide,
        )
        liaison = self.client.post(
            reverse("demande-duplicata-lier-original", args=[demande.pk]),
            {"reference": archive.reference},
            format="json",
        )
        self.assertEqual(liaison.status_code, 200)
        self.assertEqual(liaison.data["document_original_reference"], archive.reference)

        paiement_demande = self.client.post(
            reverse("demande-duplicata-demander-paiement", args=[demande.pk]),
            {},
            format="json",
        )
        self.assertEqual(paiement_demande.status_code, 200)
        self.assertEqual(
            paiement_demande.data["statut"],
            DemandeDuplicata.Statut.PAIEMENT_EN_ATTENTE,
        )

    def test_verification_demande_recherche_automatiquement_dans_le_dossier_etudiant(self):
        demande = self._preparer_demande_en_verification()
        dossier = Dossier.objects.create(
            cote="DOS-MAT-TEST",
            intitule="Dossier MAT-TEST",
            type_dossier=Dossier.TypeDossier.ETUDIANT,
            matricule=self.profil.matricule,
        )
        type_document = TypeDocument.objects.create(
            code="DIPLOME-AUTO-TEST",
            libelle="Diplôme",
        )
        original = Document.objects.create(
            reference="DOC-AUTO-ARCHIVE",
            titre="Diplôme archivé",
            type_document=type_document,
            dossier=dossier,
            statut=Document.Statut.ARCHIVE,
        )
        self.client.force_authenticate(self.scolarite)

        response = self.client.post(
            reverse("demande-duplicata-verifier", args=[demande.pk]),
            {},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["verification_archive"], "trouvee")
        self.assertEqual(response.data["document_original"], original.pk)
        self.assertTrue(
            JournalAudit.objects.filter(
                entite_cible="DemandeDuplicata",
                id_cible=demande.pk,
                details__evenement="verification_archive",
                details__resultat="trouvee",
            ).exists()
        )

    def test_verification_archive_absente_bloque_paiement_et_informe_le_demandeur(self):
        demande = self._preparer_demande_en_verification()
        self.client.force_authenticate(self.scolarite)

        response = self.client.post(
            reverse("demande-duplicata-verifier", args=[demande.pk]),
            {},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["verification_archive"], "introuvable")
        self.assertIsNone(response.data["document_original"])
        paiement = self.client.post(
            reverse("demande-duplicata-demander-paiement", args=[demande.pk]),
            {},
            format="json",
        )
        self.assertEqual(paiement.status_code, 400)
        self.assertFalse(Paiement.objects.filter(demande=demande).exists())

    def test_erreur_communication_archive_est_tracee_et_reste_bloquante(self):
        demande = self._preparer_demande_en_verification()
        self.client.force_authenticate(self.scolarite)

        with patch(
            "apps.workflow.views._chercher_original_archive",
            side_effect=DatabaseError("archive inaccessible"),
        ):
            response = self.client.post(
                reverse("demande-duplicata-verifier", args=[demande.pk]),
                {},
                format="json",
            )

        self.assertEqual(response.status_code, 503)
        demande.refresh_from_db()
        self.assertEqual(demande.verification_archive, "erreur")
        self.assertTrue(
            JournalAudit.objects.filter(
                entite_cible="DemandeDuplicata",
                id_cible=demande.pk,
                details__evenement="verification_archive_erreur",
            ).exists()
        )
        self.assertEqual(demande.statut, DemandeDuplicata.Statut.EN_VERIFICATION)

    def test_scolarite_peut_rejeter_duplicata_sans_archive_avec_motif(self):
        demande = self._preparer_demande_en_verification()
        self.client.force_authenticate(self.scolarite)

        response = self.client.post(
            reverse("demande-duplicata-rejeter", args=[demande.pk]),
            {"motif": "Diplôme introuvable dans les archives."},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["statut"], DemandeDuplicata.Statut.REJETEE)
        self.assertIn("Diplôme introuvable", response.data["motif"])

    def test_paiement_manuel_ne_passe_en_validation_quapres_verification(self):
        demande = self._preparer_demande_en_verification()
        demande_id = demande.pk
        self.client.force_authenticate(self.scolarite)
        type_document = TypeDocument.objects.create(
            code="DIPLOME-FINANCE-TEST",
            libelle="Diplôme finance test",
        )
        original = Document.objects.create(
            reference="DOC-FINANCE-TEST",
            titre="Diplôme archivé pour paiement",
            type_document=type_document,
            statut=Document.Statut.ARCHIVE,
        )
        self.client.post(
            reverse("demande-duplicata-lier-original", args=[demande_id]),
            {"reference": original.reference},
            format="json",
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
                "montant": "1.00",
                "mode": "mobile_money",
                "numero_recu": "REC-5521",
            },
            format="json",
        )
        self.assertEqual(paiement.status_code, 201)
        self.assertEqual(paiement.data["montant"], "2000.00")
        self.assertEqual(paiement.data["numero_recu"], "REC-5521")
        self.assertTrue(
            Notification.objects.filter(
                destinataire=self.financier,
                sujet__contains="Paiement soumis",
            ).exists()
        )
        paiement_id = paiement.data["id"]
        self.client.force_authenticate(self.etudiant)
        propre_paiement = self.client.post(
            reverse("paiement-confirmer", args=[paiement_id]), {}, format="json"
        )
        self.assertEqual(propre_paiement.status_code, 403)

        self.client.force_authenticate(self.financier)
        response = self.client.post(
            reverse("paiement-confirmer", args=[paiement_id]), {}, format="json"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(Paiement.objects.get(pk=paiement_id).statut, Paiement.Statut.VALIDE)
        self.assertTrue(
            Notification.objects.filter(
                destinataire=self.etudiant,
                sujet__contains="Paiement confirmé",
            ).exists()
        )
        self.assertTrue(
            Notification.objects.filter(
                destinataire=self.scolarite,
                sujet__contains="Paiement validé",
            ).exists()
        )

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

    def test_flux_duplicata_complet_jusqua_signature_qr_et_telechargement(self):
        from django.core.files.uploadedfile import SimpleUploadedFile

        demande = self._preparer_demande_en_verification()
        type_document = TypeDocument.objects.create(
            code="DIPLOME-FLUX-E2E",
            libelle="Diplôme du flux E2E",
        )
        lot = LotNumerisation.objects.create(
            numero_lot="LOT-FLUX-E2E",
            operateur=self.scolarite,
            statut=LotNumerisation.Statut.VALIDE,
        )
        original = Document.objects.create(
            reference="DOC-452",
            titre="Diplôme de Mohamed, promotion 1995",
            type_document=type_document,
            statut=Document.Statut.ARCHIVE,
            lot=lot,
        )
        self.client.force_authenticate(self.scolarite)
        liaison = self.client.post(
            reverse("demande-duplicata-lier-original", args=[demande.pk]),
            {"reference": "DOC-452"},
            format="json",
        )
        self.assertEqual(liaison.status_code, 200)
        self.assertEqual(liaison.data["document_original_reference"], original.reference)
        paiement_demande = self.client.post(
            reverse("demande-duplicata-demander-paiement", args=[demande.pk]),
            {},
            format="json",
        )
        self.assertEqual(
            paiement_demande.data["statut"],
            DemandeDuplicata.Statut.PAIEMENT_EN_ATTENTE,
        )

        self.client.force_authenticate(self.etudiant)
        paiement = self.client.post(
            reverse("paiement-list"),
            {
                "demande": demande.pk,
                "mode": Paiement.Mode.MOBILE_MONEY,
                "numero_recu": "REC-5521",
            },
            format="json",
        )
        self.assertEqual(paiement.status_code, 201)
        self.assertEqual(paiement.data["montant"], "2000.00")
        self.assertEqual(paiement.data["numero_recu"], "REC-5521")

        self.client.force_authenticate(self.financier)
        paiement_confirme = self.client.post(
            reverse("paiement-confirmer", args=[paiement.data["id"]]),
            {},
            format="json",
        )
        self.assertEqual(paiement_confirme.data["statut"], Paiement.Statut.VALIDE)
        en_validation = self.client.post(
            reverse("demande-duplicata-demarrer-validation", args=[demande.pk]),
            {},
            format="json",
        )
        self.assertEqual(en_validation.data["statut"], DemandeDuplicata.Statut.EN_VALIDATION)

        self.client.force_authenticate(self.direction)
        acceptee = self.client.post(
            reverse("demande-duplicata-accepter", args=[demande.pk]), {}, format="json"
        )
        self.assertEqual(acceptee.data["statut"], DemandeDuplicata.Statut.ACCEPTEE)

        self.client.force_authenticate(self.scolarite)
        genere = self.client.post(
            reverse("document-genere-list"),
            {
                "demande": demande.pk,
                "numero_officiel": "DUP-2026-0087",
                "fichier": SimpleUploadedFile(
                    "duplicata.pdf",
                    b"%PDF-1.4\n%",
                    content_type="application/pdf",
                ),
            },
            format="multipart",
        )
        self.assertEqual(genere.status_code, 201)

        self.client.force_authenticate(self.direction)
        signe = self.client.post(
            reverse("document-genere-signer", args=[genere.data["id"]]),
            {},
            format="json",
        )
        self.assertEqual(signe.status_code, 200)
        self.assertTrue(signe.data["signe"])
        self.assertEqual(signe.data["signe_par"], self.direction.pk)

        self.client.force_authenticate(self.scolarite)
        livree = self.client.post(
            reverse("demande-duplicata-livrer", args=[demande.pk]), {}, format="json"
        )
        self.assertEqual(livree.data["statut"], DemandeDuplicata.Statut.LIVREE)

        self.client.force_authenticate(self.etudiant)
        telechargement = self.client.get(
            reverse("document-genere-telecharger", args=[genere.data["id"]])
        )
        self.assertEqual(telechargement.status_code, 200)
        self.client.force_authenticate(None)
        verification_qr = self.client.get(
            reverse("verification-authenticite", args=[signe.data["code_qr"]])
        )
        self.assertEqual(verification_qr.status_code, 200)
        self.assertTrue(verification_qr.data["authentique"])
        self.assertEqual(verification_qr.data["numero_officiel"], "DUP-2026-0087")

    def test_paiement_bankily_en_attente_ne_peut_pas_etre_confirme_manuellement(self):
        demande = self._preparer_demande_paiement()
        self.client.force_authenticate(self.etudiant)
        init_res = self.client.post(
            reverse("paiement-initier-en-ligne"),
            {"demande": demande.pk, "telephone_payeur": "22334455"},
            format="json",
        )
        self.assertEqual(init_res.status_code, 201)

        self.client.force_authenticate(self.financier)
        response = self.client.post(
            reverse("paiement-confirmer", args=[init_res.data["id"]]),
            {},
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            Paiement.objects.get(pk=init_res.data["id"]).statut,
            Paiement.Statut.EN_ATTENTE,
        )

    def test_direction_ne_peut_pas_accepter_sans_paiement_valide(self):
        response = self.creer_demande()
        demande = DemandeDuplicata.objects.get(pk=response.data["id"])
        demande.statut = DemandeDuplicata.Statut.EN_VALIDATION
        demande.save(update_fields=("statut",))
        self.client.force_authenticate(self.direction)

        accepte = self.client.post(
            reverse("demande-duplicata-accepter", args=[demande.pk]),
            {},
            format="json",
        )

        self.assertEqual(accepte.status_code, 400)
        self.assertEqual(
            DemandeDuplicata.objects.get(pk=demande.pk).statut,
            DemandeDuplicata.Statut.EN_VALIDATION,
        )

    def test_signature_interne_marque_le_document(self):
        from django.core.files.uploadedfile import SimpleUploadedFile

        response = self.creer_demande()
        demande = DemandeDuplicata.objects.get(pk=response.data["id"])
        self._rendre_demande_acceptee_et_payee(demande)
        document = DocumentGenere.objects.create(
            demande=demande,
            numero_officiel="OFF-TEST-001",
            fichier=SimpleUploadedFile("dup.pdf", b"%PDF-1.4\n%", content_type="application/pdf"),
        )
        self.client.force_authenticate(self.direction)

        response = self.client.post(
            reverse("document-genere-signer", args=[document.pk]), {}, format="json"
        )

        self.assertEqual(response.status_code, 200)
        document.refresh_from_db()
        self.assertTrue(document.signe)
        self.assertEqual(document.signe_par, self.direction)
        self.assertTrue(document.verifier_authenticite())

    def test_signature_est_reservee_a_la_direction_meme_si_la_permission_est_attribuee(self):
        from django.core.files.uploadedfile import SimpleUploadedFile

        response = self.creer_demande()
        demande = DemandeDuplicata.objects.get(pk=response.data["id"])
        self._rendre_demande_acceptee_et_payee(demande)
        document = DocumentGenere.objects.create(
            demande=demande,
            numero_officiel="OFF-ROLE-TEST-001",
            fichier=SimpleUploadedFile(
                "off-role.pdf", b"%PDF-1.4\n%", content_type="application/pdf"
            ),
        )
        self.scolarite.roles.first().permissions.add(
            Permission.objects.get(code="documents.signer")
        )
        self.client.force_authenticate(self.scolarite)

        response = self.client.post(
            reverse("document-genere-signer", args=[document.pk]), {}, format="json"
        )

        self.assertEqual(response.status_code, 403)
        document.refresh_from_db()
        self.assertFalse(document.signe)

    def _preparer_demande_paiement(self):
        response = self.creer_demande()
        demande = DemandeDuplicata.objects.get(pk=response.data["id"])
        demande.statut = DemandeDuplicata.Statut.PAIEMENT_EN_ATTENTE
        demande.save(update_fields=("statut",))
        return demande

    def test_bankily_initiation_webhook_succes_et_idempotence(self):
        import json
        from apps.workflow.services.bankily_provider import generer_signature_bankily

        demande = self._preparer_demande_paiement()
        self.client.force_authenticate(self.etudiant)
        init_res = self.client.post(
            reverse("paiement-initier-en-ligne"),
            {"demande": demande.pk, "telephone_payeur": "22334455"},
            format="json",
        )
        self.assertEqual(init_res.status_code, 201)
        ref = init_res.data["reference_externe"]
        self.assertEqual(init_res.data["montant"], "2000.00")

        self.client.force_authenticate(self.financier)
        confirmation_manuel = self.client.post(
            reverse("paiement-confirmer", args=[init_res.data["id"]]),
            {},
            format="json",
        )
        self.assertEqual(confirmation_manuel.status_code, 400)

        payload = json.dumps({
            "reference_externe": ref,
            "statut": "SUCCESS",
            "montant": "2000.00",
            "numero_recu": "BKL-TRX-001",
        }).encode("utf-8")
        sig = generer_signature_bankily(payload)

        self.client.force_authenticate(None)
        wh1 = self.client.post(
            reverse("paiement-webhook-bankily"),
            data=payload,
            content_type="application/json",
            HTTP_X_BANKILY_SIGNATURE=sig,
        )
        self.assertEqual(wh1.status_code, 200)
        self.assertEqual(wh1.data["statut"], "valide")

        wh2 = self.client.post(
            reverse("paiement-webhook-bankily"),
            data=payload,
            content_type="application/json",
            HTTP_X_BANKILY_SIGNATURE=sig,
        )
        self.assertEqual(wh2.status_code, 200)
        self.assertEqual(Paiement.objects.get(reference_externe=ref).statut, Paiement.Statut.VALIDE)

    def test_bankily_webhook_signature_invalide_montant_falsifie_et_echec(self):
        import json
        from apps.workflow.services.bankily_provider import generer_signature_bankily

        demande = self._preparer_demande_paiement()
        self.client.force_authenticate(self.etudiant)
        init_res = self.client.post(
            reverse("paiement-initier-en-ligne"),
            {"demande": demande.pk, "telephone_payeur": "33445566"},
            format="json",
        )
        ref = init_res.data["reference_externe"]

        bad_payload = json.dumps({
            "reference_externe": ref, "statut": "SUCCESS", "montant": "2000.00",
        }).encode("utf-8")
        self.client.force_authenticate(None)
        res_403 = self.client.post(
            reverse("paiement-webhook-bankily"),
            data=bad_payload,
            content_type="application/json",
            HTTP_X_BANKILY_SIGNATURE="fausse_signature",
        )
        self.assertEqual(res_403.status_code, 403)

        tampered = json.dumps({
            "reference_externe": ref, "statut": "SUCCESS", "montant": "10.00",
        }).encode("utf-8")
        res_400 = self.client.post(
            reverse("paiement-webhook-bankily"),
            data=tampered,
            content_type="application/json",
            HTTP_X_BANKILY_SIGNATURE=generer_signature_bankily(tampered),
        )
        self.assertEqual(res_400.status_code, 400)

        failed = json.dumps({
            "reference_externe": ref, "statut": "FAILED", "montant": "2000.00",
        }).encode("utf-8")
        res_fail = self.client.post(
            reverse("paiement-webhook-bankily"),
            data=failed,
            content_type="application/json",
            HTTP_X_BANKILY_SIGNATURE=generer_signature_bankily(failed),
        )
        self.assertEqual(res_fail.status_code, 200)
        self.assertEqual(res_fail.data["statut"], "refuse")

        self.client.force_authenticate(self.etudiant)
        retry_res = self.client.post(
            reverse("paiement-initier-en-ligne"),
            {"demande": demande.pk, "telephone_payeur": "33445566"},
            format="json",
        )
        self.assertEqual(retry_res.status_code, 201)

    def test_circuit_document_direction_signe_scolarite_livre_etudiant_telecharge(self):
        from django.core.files.uploadedfile import SimpleUploadedFile

        p_dl, _ = Permission.objects.get_or_create(
            code="documents_livres.telecharger",
            defaults={"ressource": "documents_livres", "action": "telecharger"},
        )
        self.etudiant.roles.first().permissions.add(p_dl)

        response = self.creer_demande()
        demande = DemandeDuplicata.objects.get(pk=response.data["id"])
        self._rendre_demande_acceptee_et_payee(demande)

        self.client.force_authenticate(self.scolarite)
        gen_res = self.client.post(
            reverse("document-genere-list"),
            {
                "demande": demande.pk,
                "numero_officiel": "ENG-CIRCUIT-001",
                "fichier": SimpleUploadedFile("off.pdf", b"%PDF-1.4\n%", content_type="application/pdf"),
            },
            format="multipart",
        )
        self.assertEqual(gen_res.status_code, 201)
        doc_id = gen_res.data["id"]

        # Direction consulte puis signe
        self.client.force_authenticate(self.direction)
        dl_dir = self.client.get(reverse("document-genere-telecharger", args=[doc_id]))
        self.assertEqual(dl_dir.status_code, 200)
        sign_res = self.client.post(reverse("document-genere-signer", args=[doc_id]), {}, format="json")
        self.assertEqual(sign_res.status_code, 200)

        # Scolarité livre à l'étudiant
        self.client.force_authenticate(self.scolarite)
        liv_res = self.client.post(reverse("demande-duplicata-livrer", args=[demande.pk]), {}, format="json")
        self.assertEqual(liv_res.status_code, 200)

        # Ancien étudiant télécharge le document officiel livré
        self.client.force_authenticate(self.etudiant)
        dl_etu = self.client.get(reverse("document-genere-telecharger", args=[doc_id]))
        self.assertEqual(dl_etu.status_code, 200)
        self.assertEqual(dl_etu["Content-Type"], "application/pdf")
        self.assertIn("attachment", dl_etu["Content-Disposition"])
        contenu_dl = b"".join(dl_etu.streaming_content)
        self.assertTrue(contenu_dl.startswith(b"%PDF-"))
        self.assertIn(b"%%EOF", contenu_dl)

        consultation = self.client.get(
            reverse("document-genere-consulter", args=[doc_id])
        )
        self.assertEqual(consultation.status_code, 200)
        self.assertEqual(consultation["Content-Type"], "application/pdf")
        self.assertIn("inline", consultation["Content-Disposition"])
        contenu_vue = b"".join(consultation.streaming_content)
        self.assertTrue(contenu_vue.startswith(b"%PDF-"))
        self.assertIn(b"%%EOF", contenu_vue)

    def test_verification_archive_prealable_pour_releve_notes(self):
        self.client.force_authenticate(self.etudiant)
        depot = self.client.post(
            reverse("demande-duplicata-deposer"),
            {
                "type_demande": "releve_notes",
                "motif": "Relevé de notes L3",
                "type_piece": "cni",
                "fichier": SimpleUploadedFile("cni.pdf", b"%PDF-1.4\n%"),
            },
            format="multipart",
        )
        self.assertEqual(depot.status_code, 201)
        demande_id = depot.data["id"]

        self.client.force_authenticate(self.scolarite)
        verif_piece = self.client.post(
            reverse("piece-justificative-verifier", args=[depot.data["pieces"][0]["id"]]),
            {},
            format="json",
        )
        self.assertEqual(verif_piece.status_code, 200)

        verif_absente = self.client.post(
            reverse("demande-duplicata-verifier", args=[demande_id]),
            {},
            format="json",
        )
        self.assertEqual(verif_absente.status_code, 200)
        self.assertEqual(verif_absente.data["verification_archive"], "introuvable")

        bloquee = self.client.post(
            reverse("demande-duplicata-demander-paiement", args=[demande_id]),
            {},
            format="json",
        )
        self.assertEqual(bloquee.status_code, 400)

        type_releve = TypeDocument.objects.create(code="RELEVE_NOTES", libelle="Relevé de notes")
        dossier_etudiant = Dossier.objects.create(
            cote="ETU-REL-001",
            intitule="Dossier étudiant",
            type_dossier=Dossier.TypeDossier.ETUDIANT,
            matricule=self.profil.matricule,
        )
        Document.objects.create(
            reference="REL-L3-001",
            titre="Relevé de notes L3",
            type_document=type_releve,
            dossier=dossier_etudiant,
            statut=Document.Statut.ARCHIVE,
        )

        verif_ok = self.client.post(
            reverse("demande-duplicata-verifier", args=[demande_id]),
            {},
            format="json",
        )
        self.assertEqual(verif_ok.status_code, 200)
        self.assertEqual(verif_ok.data["verification_archive"], "trouvee")
        self.assertIsNotNone(verif_ok.data["document_original"])

        paiement_ok = self.client.post(
            reverse("demande-duplicata-demander-paiement", args=[demande_id]),
            {},
            format="json",
        )
        self.assertEqual(paiement_ok.status_code, 200)
        self.assertEqual(paiement_ok.data["statut"], "paiement_en_attente")

    @patch("django.conf.settings.PAYMENT_MOCK_ENABLED", True)
    def test_paiement_simule_parcours_complet_et_audit(self):
        self.client.force_authenticate(self.etudiant)
        demande = DemandeDuplicata.objects.create(
            demandeur=self.profil,
            type_demande=DemandeDuplicata.TypeDemande.DUPLICATA_DIPLOME,
            motif="Test paiement simulé",
            statut=DemandeDuplicata.Statut.PAIEMENT_EN_ATTENTE,
        )

        # Le montant envoyé par le client est ignoré : FRAIS_SERVICE (2000.00) prime
        init_res = self.client.post(
            reverse("demande-paiement", args=[demande.pk]),
            {"mode": "mobile_money", "montant": "1.00"},
            format="json",
        )
        self.assertEqual(init_res.status_code, 201)
        self.assertEqual(init_res.data["montant"], "2000.00")
        self.assertEqual(init_res.data["statut"], "en_attente")
        self.assertTrue(init_res.data["numero_recu"].startswith("REC-MOCK-"))
        paiement_id = init_res.data["id"]

        # Consultation par l'ancien étudiant et par le financier
        self.assertEqual(
            self.client.get(reverse("demande-paiement", args=[demande.pk])).status_code,
            200,
        )

        # Double initiation refusée (409)
        doublon = self.client.post(
            reverse("demande-paiement", args=[demande.pk]),
            {"mode": "mobile_money"},
            format="json",
        )
        self.assertEqual(doublon.status_code, 409)

        # Simulation succès : reste en_attente pour vérification financier
        sim_res = self.client.post(
            reverse("paiement-simuler", args=[paiement_id]),
            {"resultat": "succes"},
            format="json",
        )
        self.assertEqual(sim_res.status_code, 200)
        self.assertEqual(sim_res.data["statut"], "en_attente")

        # Filtres Financier sur GET /api/paiements/
        self.client.force_authenticate(self.financier)
        liste = self.client.get(
            reverse("paiement-list"),
            {"statut": "en_attente", "mode": "mobile_money", "search": init_res.data["numero_recu"]},
        )
        self.assertEqual(liste.status_code, 200)
        self.assertEqual(liste.data["count"], 1)

        # Validation par le financier
        val_res = self.client.post(reverse("paiement-valider", args=[paiement_id]), {}, format="json")
        self.assertEqual(val_res.status_code, 200)
        self.assertEqual(val_res.data["statut"], "valide")

        demande.refresh_from_db()
        self.assertEqual(demande.statut, DemandeDuplicata.Statut.EN_VALIDATION)
        self.assertTrue(
            demande.etapes.filter(role_requis="financier", statut="approuvee").exists()
        )
        self.assertGreaterEqual(
            JournalAudit.objects.filter(entite_cible="Paiement", id_cible=paiement_id).count(),
            3,
        )

    def test_paiement_simule_cas_negatifs_securite_et_refus(self):
        # 1. Mauvaise demande (404) et mauvais statut (409)
        self.client.force_authenticate(self.etudiant)
        self.assertEqual(
            self.client.post(
                reverse("demande-paiement", args=[999999]),
                {"mode": "virement"},
                format="json",
            ).status_code,
            404,
        )
        demande_soumise = DemandeDuplicata.objects.create(
            demandeur=self.profil,
            type_demande=DemandeDuplicata.TypeDemande.DUPLICATA_DIPLOME,
            motif="Mauvais statut",
            statut=DemandeDuplicata.Statut.SOUMISE,
        )
        self.assertEqual(
            self.client.post(
                reverse("demande-paiement", args=[demande_soumise.pk]),
                {"mode": "virement"},
                format="json",
            ).status_code,
            409,
        )

        # 2. Utilisateur non propriétaire (404)
        autre = self.creer_utilisateur(
            "autre-payeur",
            "autre-payeur@example.org",
            "ancien_etudiant",
            ("demandes.creer", "demandes.suivre"),
            "ancien_etudiant-payeur",
        )
        AncienEtudiant.objects.create(
            utilisateur=autre,
            matricule="MAT-PAY-2",
            cni="CNI-PAY-2",
            date_naissance="1997-01-01",
            annee_promotion=2019,
            filiere="Finance",
        )
        demande = DemandeDuplicata.objects.create(
            demandeur=self.profil,
            type_demande=DemandeDuplicata.TypeDemande.DUPLICATA_DIPLOME,
            motif="Paiement refusé",
            statut=DemandeDuplicata.Statut.PAIEMENT_EN_ATTENTE,
        )
        self.client.force_authenticate(autre)
        self.assertEqual(
            self.client.post(
                reverse("demande-paiement", args=[demande.pk]),
                {"mode": "especes"},
                format="json",
            ).status_code,
            404,
        )

        # 3. Initiation puis simulation désactivée (404) et rôle non autorisé (403)
        self.client.force_authenticate(self.etudiant)
        init_res = self.client.post(
            reverse("demande-paiement", args=[demande.pk]),
            {"mode": "especes"},
            format="json",
        )
        self.assertEqual(init_res.status_code, 201)
        paiement_id = init_res.data["id"]

        with patch("django.conf.settings.PAYMENT_MOCK_ENABLED", False):
            self.assertEqual(
                self.client.post(
                    reverse("paiement-simuler", args=[paiement_id]),
                    {"resultat": "succes"},
                    format="json",
                ).status_code,
                404,
            )

        self.assertEqual(
            self.client.post(reverse("paiement-valider", args=[paiement_id]), {}, format="json").status_code,
            403,
        )

        # 4. Refus financier sans motif (400), puis avec motif (200) -> bloque la demande, réessai possible
        self.client.force_authenticate(self.financier)
        self.assertEqual(
            self.client.post(reverse("paiement-refuser", args=[paiement_id]), {}, format="json").status_code,
            400,
        )
        refus = self.client.post(
            reverse("paiement-refuser", args=[paiement_id]),
            {"motif": "Reçu non conforme"},
            format="json",
        )
        self.assertEqual(refus.status_code, 200)
        self.assertEqual(refus.data["statut"], "refuse")

        demande.refresh_from_db()
        self.assertEqual(demande.statut, DemandeDuplicata.Statut.PAIEMENT_EN_ATTENTE)

        # Réessai possible après refus
        self.client.force_authenticate(self.etudiant)
        reessai = self.client.post(
            reverse("demande-paiement", args=[demande.pk]),
            {"mode": "virement"},
            format="json",
        )
        self.assertEqual(reessai.status_code, 201)
        self.assertEqual(reessai.data["statut"], "en_attente")
