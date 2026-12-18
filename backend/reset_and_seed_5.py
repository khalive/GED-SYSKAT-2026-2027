from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import AncienEtudiant, ChangementEmailEnAttente, JournalAudit, Utilisateur
from apps.conservation.models import (
    BordereauElimination,
    EmplacementPhysique,
    LigneBordereau,
    RegleConservation,
)
from apps.core.models import Notification, Sauvegarde
from apps.digitization.models import ControleQualite, LotNumerisation, TacheOCR
from apps.documents.models import ChampMetadonnee, Document, Dossier, Page, TypeDocument, VersionDocument
from apps.workflow.models import (
    DemandeDuplicata,
    DocumentGenere,
    EtapeWorkflow,
    Paiement,
    PieceJustificative,
)


def run():
    with transaction.atomic():
        # 1. Vider les tables métier et journaux (ordre FK strict), sans toucher aux utilisateurs, rôles, permissions
        DocumentGenere.objects.all().delete()
        EtapeWorkflow.objects.all().delete()
        PieceJustificative.objects.all().delete()
        Paiement.objects.all().delete()
        DemandeDuplicata.objects.all().delete()

        LigneBordereau.objects.all().delete()
        BordereauElimination.objects.all().delete()
        TacheOCR.objects.all().delete()
        ControleQualite.objects.all().delete()
        Page.objects.all().delete()
        VersionDocument.objects.all().delete()
        Document.objects.all().delete()
        LotNumerisation.objects.all().delete()
        Dossier.objects.all().delete()
        ChampMetadonnee.objects.all().delete()
        RegleConservation.objects.all().delete()
        TypeDocument.objects.all().delete()
        EmplacementPhysique.objects.all().delete()

        JournalAudit.objects.all().delete()
        ChangementEmailEnAttente.objects.all().delete()
        Notification.objects.all().delete()
        Sauvegarde.objects.all().delete()

        # Récupération des comptes démo existants
        admin = Utilisateur.objects.filter(username="ged-demo-administrateur").first() or Utilisateur.objects.first()
        direction = Utilisateur.objects.filter(username="ged-demo-direction").first() or admin
        scolarite = Utilisateur.objects.filter(username="ged-demo-scolarite").first() or admin
        financier = Utilisateur.objects.filter(username="ged-demo-financier").first() or admin
        ancien_user = Utilisateur.objects.filter(username="ged-demo-ancien").first() or admin
        profil_ancien = AncienEtudiant.objects.filter(utilisateur=ancien_user).first() or AncienEtudiant.objects.first()

        # 2. Réinsérer 5 lignes propres par table métier
        types_data = [
            ("DIPLOME", "Diplôme officiel", "شهادة رسمية", False),
            ("RELEVE_NOTES", "Relevé de notes", "كشف النقاط", False),
            ("ATTESTATION", "Attestation de scolarité", "شهادة تسجيل", False),
            ("PV_NOTES", "Procès-verbal de délibération", "محضر مداولة", False),
            ("DECISION_DIR", "Décision de la Direction", "قرار الإدارة العليا", False),
        ]
        types = [
            TypeDocument.objects.create(code=c, libelle=fr, libelle_ar=ar, confidentiel=conf)
            for c, fr, ar, conf in types_data
        ]

        dossiers_data = [
            ("DOS-DIR-2026", "Dossier Direction Générale", "administratif", 2026),
            ("DOS-SCO-2026", "Dossier Scolarité & Diplômes", "etudiant", 2026),
            ("DOS-FIN-2026", "Dossier Comptabilité & Paiements", "financier", 2026),
            ("DOS-RH-2026", "Dossier Ressources Humaines", "personnel", 2026),
            ("DOS-PED-2026", "Dossier Procès-verbaux Pédagogiques", "administratif", 2026),
        ]
        dossiers = [
            Dossier.objects.create(cote=c, intitule=i, type_dossier=t, annee_debut=a)
            for c, i, t, a in dossiers_data
        ]

        emplacements = [
            EmplacementPhysique.objects.create(salle="Salle A", rayon=f"R{i}", boite=f"B{i}", etat="bon")
            for i in range(1, 6)
        ]

        for i in range(5):
            RegleConservation.objects.create(
                type_document=types[i],
                libelle=f"Règle {types[i].libelle}",
                duree_annees=10 + i * 5,
                sort_final="conserver" if i < 3 else "verser",
            )

        lots = [
            LotNumerisation.objects.create(
                numero_lot=f"LOT-2026-0{i}",
                operateur=admin,
                nb_documents_prevus=5,
                statut="valide" if i <= 3 else "en_cours",
            )
            for i in range(1, 6)
        ]

        statuts_doc = ["brouillon", "en_controle", "a_valider", "valide", "archive"]
        docs = [
            Document.objects.create(
                reference=f"DOC-2026-00{i+1}",
                titre=f"Document officiel #{i+1} - {types[i].libelle}",
                type_document=types[i],
                dossier=dossiers[i],
                lot=lots[i],
                emplacement=emplacements[i],
                annee_document=2026,
                statut=statuts_doc[i],
                cree_par=admin,
            )
            for i in range(5)
        ]

        if profil_ancien:
            types_dem = ["duplicata_diplome", "releve_notes", "attestation_scolarite", "attestation_reussite", "copie_certifiee"]
            statuts_dem = ["soumise", "en_verification", "paiement_en_attente", "acceptee", "acceptee"]
            demandes = []
            for i in range(5):
                dem = DemandeDuplicata.objects.create(
                    demandeur=profil_ancien,
                    type_demande=types_dem[i],
                    statut=statuts_dem[i],
                    motif=f"Demande de test #{i+1} ({types_dem[i]})",
                    date_depot=timezone.now(),
                    document_original=docs[i],
                )
                demandes.append(dem)
                PieceJustificative.objects.create(
                    demande=dem,
                    type_piece="cni",
                    fichier=SimpleUploadedFile(f"cni_{i+1}.pdf", b"%PDF-1.4\n%", content_type="application/pdf"),
                    verifiee=i >= 2,
                )
                EtapeWorkflow.objects.create(
                    demande=dem,
                    ordre=1,
                    role_requis="direction" if i >= 3 else "scolarite",
                    statut="approuvee" if i >= 3 else "en_attente",
                    assignee_a=direction if i >= 3 else None,
                    date_action=timezone.now() if i >= 3 else None,
                )
                Paiement.objects.create(
                    demande=dem,
                    montant="2000.00" if i == 0 else "1000.00",
                    mode="mobile_money",
                    statut="valide" if i >= 3 else "en_attente",
                    numero_recu=f"REC-2026-00{i+1}",
                )
            # 1 document officiel généré et signé prêt à livrer + vérifiable par QR code
            doc_gen = DocumentGenere.objects.create(
                demande=demandes[4],
                numero_officiel="ENG-OFF-2026-005",
                fichier=SimpleUploadedFile("officiel_005.pdf", b"%PDF-1.4\n%", content_type="application/pdf"),
                signe=True,
                signe_par=direction,
            )
            print("Sample QR code for Scolarite verification:", doc_gen.code_qr)

        for i in range(5):
            BordereauElimination.objects.create(
                numero=f"BORD-2026-00{i+1}",
                etabli_par=admin,
                statut="brouillon" if i < 3 else "valide",
            )

        cibles = [direction, scolarite, financier, ancien_user, admin]
        for i, user in enumerate(cibles):
            if user:
                Notification.objects.create(
                    destinataire=user,
                    canal=Notification.Canal.INTERNE,
                    sujet=f"Notification de bienvenue #{i+1}",
                    message=f"Espace prêt pour les tests du lot {i+1}.",
                    date_envoi=timezone.now(),
                )
                JournalAudit.objects.create(
                    utilisateur=user,
                    action=JournalAudit.Action.CONSULTATION,
                    entite_cible="Systeme",
                    id_cible=i + 1,
                    details={"evenement": "initialisation_donnees_test"},
                )

    print("RESET_AND_SEED_5_OK")
    print("Users:", Utilisateur.objects.count(), "Roles:", Direction_check := Utilisateur.objects.filter(roles__code="direction").count())
    print("Types:", TypeDocument.objects.count(), "Dossiers:", Dossier.objects.count(), "Docs:", Document.objects.count())
    print("Demandes:", DemandeDuplicata.objects.count(), "Paiements:", Paiement.objects.count(), "Notifs:", Notification.objects.count())


run()
