from django.db import transaction
from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.accounts.models import JournalAudit
from apps.core.notifications import notifier_role, notifier_utilisateur


ACTIONS_NOTIFIABLES = {
    JournalAudit.Action.CREATION,
    JournalAudit.Action.MODIFICATION,
    JournalAudit.Action.SUPPRESSION,
    JournalAudit.Action.VALIDATION,
}


def traiter_evenement_audit(journal_id):
    journal = (
        JournalAudit.objects.select_related("utilisateur")
        .filter(pk=journal_id)
        .first()
    )
    if journal is None:
        return

    details = journal.details or {}
    if journal.action not in ACTIONS_NOTIFIABLES and not (
        journal.action == JournalAudit.Action.CONSULTATION
        and details.get("evenement") == "verification_integrite"
    ):
        return
    acteur = journal.utilisateur
    entite = journal.entite_cible or "Donnée"
    cible = f"{entite} #{journal.id_cible}" if journal.id_cible else entite
    verbe = {
        JournalAudit.Action.CREATION: "créé",
        JournalAudit.Action.MODIFICATION: "modifié",
        JournalAudit.Action.SUPPRESSION: "supprimé",
        JournalAudit.Action.VALIDATION: "validé ou décidé",
        JournalAudit.Action.CONSULTATION: "vérifié",
    }[journal.action]
    contexte = details.get("evenement") or details.get("nouveau_statut")
    suffixe = f" État : {contexte}." if contexte else ""
    notifier_role(
        "administrateur",
        f"Activité système : {cible}",
        f"{acteur.username if acteur else 'Le système'} a {verbe} {cible}.{suffixe}",
        expediteur=acteur,
    )

    if entite == "Utilisateur":
        _notifier_utilisateur_modifie(journal, details, acteur)
    elif entite == "Role":
        _notifier_role_modifie(journal, details, acteur)
    elif entite == "Permission":
        _notifier_utilisateurs_ids(
            details.get("utilisateurs_affectes", []),
            "Catalogue de permissions mis à jour",
            f"Une permission attribuée à votre rôle a été {verbe}.",
            acteur,
        )
    elif entite == "Document":
        _notifier_document(journal, details, acteur)
    elif entite == "LotNumerisation":
        _notifier_lot(journal, details, acteur)
    elif entite == "TacheOCR":
        _notifier_tache_ocr(journal, details, acteur)
    elif entite == "BordereauElimination":
        _notifier_bordereau(journal, details, acteur)
    elif entite == "LigneBordereau":
        _notifier_ligne_bordereau(journal, details, acteur)
    elif entite in {"RegleConservation", "EmplacementPhysique"}:
        _notifier_role_archiviste(journal, entite, acteur)


def _notifier_utilisateur_modifie(journal, details, acteur):
    from apps.accounts.models import Utilisateur

    champs = set(details.get("champs", []))
    droits_modifies = (
        journal.action == JournalAudit.Action.CREATION
        or bool(champs.intersection({"roles", "role_ids", "is_active"}))
    )
    if not droits_modifies:
        return
    utilisateur = Utilisateur.objects.filter(
        pk=journal.id_cible,
        is_active=True,
    ).first()
    if utilisateur is None or (acteur is not None and acteur.pk == utilisateur.pk):
        return
    roles = ", ".join(utilisateur.roles.values_list("libelle", flat=True)) or "aucun"
    notifier_utilisateur(
        utilisateur,
        "Vos accès ont été mis à jour",
        f"Vos rôles d'accès sont maintenant : {roles}.",
        expediteur=acteur,
    )


def _notifier_role_modifie(journal, details, acteur):
    from apps.accounts.models import Role

    champs = set(details.get("champs", []))
    if journal.action == JournalAudit.Action.MODIFICATION and "permissions" not in champs:
        return
    if journal.action == JournalAudit.Action.SUPPRESSION:
        _notifier_utilisateurs_ids(
            details.get("utilisateurs_affectes", []),
            "Un rôle qui vous était attribué a été supprimé",
            "L'administrateur a supprimé un rôle qui vous était attribué. Vos accès ont changé.",
            acteur,
        )
        return
    role = Role.objects.filter(pk=journal.id_cible).first()
    if role is None:
        return
    for utilisateur in role.utilisateurs.filter(is_active=True).distinct():
        notifier_utilisateur(
            utilisateur,
            f"Permissions du rôle « {role.libelle} » modifiées",
            f"Les permissions du rôle « {role.libelle} » ont été mises à jour.",
            expediteur=acteur,
        )


def _notifier_utilisateurs_ids(ids, sujet, message, acteur):
    from apps.accounts.models import Utilisateur

    destinataires = Utilisateur.objects.filter(pk__in=ids, is_active=True)
    if acteur is not None:
        destinataires = destinataires.exclude(pk=acteur.pk)
    for utilisateur in destinataires.distinct():
        notifier_utilisateur(
            utilisateur,
            sujet,
            message,
            expediteur=acteur,
        )


def _notifier_document(journal, details, acteur):
    from apps.documents.models import Document

    if journal.action == JournalAudit.Action.SUPPRESSION:
        reference = details.get("reference", journal.id_cible)
        _notifier_utilisateurs_ids(
            [details.get("cree_par_id")],
            f"Document supprimé : {reference}",
            f"Le document « {reference} » a été supprimé.",
            acteur,
        )
        return

    document = Document.objects.select_related("cree_par").filter(
        pk=journal.id_cible
    ).first()
    if document is None:
        return
    evenement = details.get("evenement")
    if evenement == "verification_integrite":
        destinataire = document.cree_par
        if destinataire is None and document.lot_id:
            destinataire = document.lot.operateur
        etat = "intègre" if details.get("integre") else "altéré ou invérifiable"
        notifier_utilisateur(
            destinataire,
            f"Vérification d’intégrité : {document.reference}",
            f"Le fichier du document « {document.reference} » est {etat}.",
            expediteur=acteur,
        )
        return
    if evenement == "desarchivage":
        destinataire = document.cree_par
        if destinataire is None and document.lot_id:
            destinataire = document.lot.operateur
        notifier_utilisateur(
            destinataire,
            f"Document désarchivé : {document.reference}",
            f"Le document « {document.reference} » est revenu à l’état validé. Motif : {details.get('motif', 'non précisé')}",
            expediteur=acteur,
        )
        return
    if evenement == "elimination_executee":
        notifier_utilisateur(
            document.cree_par,
            f"Document éliminé : {document.reference}",
            f"Le document « {document.reference} » a été éliminé dans le bordereau {details.get('bordereau_id')}.",
            expediteur=acteur,
        )
        return
    nouveau_statut = details.get("nouveau_statut")
    if evenement == "rejet_pour_correction":
        notifier_utilisateur(
            document.cree_par,
            f"Document à corriger : {document.reference}",
            f"Le contrôle qualité a demandé une correction : {details.get('motif', 'motif non précisé')}",
            expediteur=acteur,
        )
    elif nouveau_statut == Document.Statut.EN_CONTROLE:
        notifier_role(
            "controleur",
            f"Document à contrôler : {document.reference}",
            f"Le document « {document.titre} » est transmis au contrôle qualité.",
            expediteur=acteur,
            permission_code="document.valider",
        )
    elif nouveau_statut == Document.Statut.VALIDE:
        notifier_role(
            "archiviste",
            f"Document à classer : {document.reference}",
            f"Le document « {document.titre} » est validé et prêt pour le classement.",
            expediteur=acteur,
            permission_code="documents.classer",
        )
    elif nouveau_statut == Document.Statut.ARCHIVE:
        notifier_utilisateur(
            document.cree_par,
            f"Document archivé : {document.reference}",
            f"Le document « {document.titre} » a été archivé.",
            expediteur=acteur,
        )
    elif journal.action == JournalAudit.Action.MODIFICATION:
        notifier_utilisateur(
            document.cree_par,
            f"Document modifié : {document.reference}",
            f"Le document « {document.titre} » a été modifié.",
            expediteur=acteur,
        )


def _notifier_lot(journal, details, acteur):
    from apps.digitization.models import LotNumerisation

    lot = LotNumerisation.objects.select_related("operateur").filter(
        pk=journal.id_cible
    ).first()
    if lot is None:
        return
    if details.get("evenement") == "archivage_lot":
        notifier_utilisateur(
            lot.operateur,
            f"Lot archivé : {lot.numero_lot}",
            f"{details.get('nb_documents_archives', 0)} document(s) du lot ont été archivés.",
            expediteur=acteur,
        )
        return
    if details.get("evenement") == "import_documents":
        notifier_utilisateur(
            lot.operateur,
            f"Documents importés : {lot.numero_lot}",
            f"{details.get('nb_documents', 0)} document(s) ont été ajoutés au lot; leur traitement OCR est en cours.",
            expediteur=acteur,
        )
        return

    nouveau_statut = details.get("nouveau_statut")
    decision = details.get("decision")
    if nouveau_statut == LotNumerisation.Statut.EN_CONTROLE:
        notifier_role(
            "controleur",
            f"Lot à contrôler : {lot.numero_lot}",
            f"Le lot {lot.numero_lot} a été transmis au contrôle qualité.",
            expediteur=acteur,
            permission_code="lots.controle",
        )
    elif decision:
        notifier_utilisateur(
            lot.operateur,
            f"Décision qualité : {lot.numero_lot}",
            f"Le lot {lot.numero_lot} a reçu la décision « {decision} ».",
            expediteur=acteur,
        )
        if decision == "conforme":
            notifier_role(
                "archiviste",
                f"Lot validé à archiver : {lot.numero_lot}",
                f"Le lot {lot.numero_lot} est validé et prêt pour l'archivage.",
                expediteur=acteur,
                permission_code="documents.classer",
            )


def _notifier_tache_ocr(journal, details, acteur):
    from apps.digitization.models import TacheOCR

    tache = TacheOCR.objects.select_related(
        "document__cree_par", "document__lot__operateur"
    ).filter(pk=journal.id_cible).first()
    if tache is None:
        return
    destinataire = tache.document.cree_par
    if destinataire is None and tache.document.lot_id:
        destinataire = tache.document.lot.operateur
    evenement = details.get("evenement")
    if evenement == "ocr_en_attente":
        notifier_utilisateur(
            destinataire,
            f"OCR en attente : {tache.document.reference}",
            f"Le traitement OCR du document « {tache.document.reference} » est en attente de démarrage.",
            expediteur=acteur,
        )
    elif evenement == "ocr_demarre":
        notifier_utilisateur(
            destinataire,
            f"OCR démarré : {tache.document.reference}",
            f"Le traitement OCR du document « {tache.document.reference} » a commencé.",
            expediteur=acteur,
        )
    elif evenement == "ocr_termine":
        notifier_utilisateur(
            destinataire,
            f"OCR terminé : {tache.document.reference}",
            f"Le traitement OCR est terminé ({tache.progression} %). Le texte extrait est disponible dans la fiche du document.",
            expediteur=acteur,
        )
    elif evenement == "ocr_echec":
        notifier_utilisateur(
            destinataire,
            f"Échec OCR : {tache.document.reference}",
            f"Le traitement OCR a échoué : {details.get('erreur', tache.erreur)}",
            expediteur=acteur,
        )


def _notifier_bordereau(journal, details, acteur):
    from apps.conservation.models import BordereauElimination

    bordereau = BordereauElimination.objects.select_related("etabli_par").filter(
        pk=journal.id_cible
    ).first()
    evenement = details.get("evenement")
    if evenement == "bordereau_cree":
        notifier_role(
            "direction",
            f"Bordereau à valider : {details.get('numero', journal.id_cible)}",
            "Un nouveau bordereau d’élimination attend une décision de la Direction.",
            expediteur=acteur,
            permission_code="eliminations.valider",
        )
        return
    if evenement == "bordereau_supprime":
        from apps.accounts.models import Utilisateur

        auteur = Utilisateur.objects.filter(
            pk=details.get("etabli_par_id"),
            is_active=True,
        ).first()
        notifier_utilisateur(
            auteur,
            f"Bordereau supprimé : {details.get('numero', journal.id_cible)}",
            f"Le brouillon du bordereau {details.get('numero', journal.id_cible)} a été supprimé.",
            expediteur=acteur,
        )
        return
    if bordereau is None:
        return
    if evenement == "bordereau_modifie":
        notifier_utilisateur(
            bordereau.etabli_par,
            f"Bordereau modifié : {bordereau.numero}",
            f"Le brouillon du bordereau {bordereau.numero} a été modifié.",
            expediteur=acteur,
        )
    elif evenement == "bordereau_valide":
        notifier_utilisateur(
            bordereau.etabli_par,
            f"Bordereau validé : {bordereau.numero}",
            f"Le bordereau {bordereau.numero} est validé et peut être exécuté par l’Archiviste autorisé.",
            expediteur=acteur,
        )
        notifier_role(
            "archiviste",
            f"Élimination à exécuter : {bordereau.numero}",
            f"Le bordereau {bordereau.numero} a été validé.",
            expediteur=acteur,
            permission_code="eliminations.executer",
        )
    elif evenement == "bordereau_rejete":
        notifier_utilisateur(
            bordereau.etabli_par,
            f"Bordereau rejeté : {bordereau.numero}",
            f"Le bordereau {bordereau.numero} a été rejeté. Motif : {details.get('motif', bordereau.motif_rejet)}",
            expediteur=acteur,
        )
    elif evenement == "bordereau_execute":
        notifier_utilisateur(
            bordereau.etabli_par,
            f"Élimination exécutée : {bordereau.numero}",
            f"L’élimination prévue par le bordereau {bordereau.numero} a été exécutée.",
            expediteur=acteur,
        )


def _notifier_ligne_bordereau(journal, details, acteur):
    from apps.conservation.models import BordereauElimination

    bordereau = BordereauElimination.objects.select_related("etabli_par").filter(
        pk=details.get("bordereau_id")
    ).first()
    if bordereau is not None:
        notifier_utilisateur(
            bordereau.etabli_par,
            f"Lignes modifiées : {bordereau.numero}",
            "Les documents du bordereau en brouillon ont été modifiés.",
            expediteur=acteur,
        )


def _notifier_role_archiviste(journal, entite, acteur):
    permission_code = (
        "conservation.gerer"
        if entite == "RegleConservation"
        else "emplacements.gerer"
    )
    notifier_role(
        "archiviste",
        f"Référentiel de conservation modifié : {entite}",
        f"Une ressource « {entite} » a été {journal.action}.",
        expediteur=acteur,
        permission_code=permission_code,
    )


@receiver(post_save, sender=JournalAudit, dispatch_uid="core.audit_notifications")
def programmer_notification_audit(sender, instance, created, **kwargs):
    if not created or (
        instance.action not in ACTIONS_NOTIFIABLES
        and not (
            instance.action == JournalAudit.Action.CONSULTATION
            and (instance.details or {}).get("evenement")
            == "verification_integrite"
        )
    ):
        return
    journal_id = instance.pk
    transaction.on_commit(
        lambda: traiter_evenement_audit(journal_id)
    )
