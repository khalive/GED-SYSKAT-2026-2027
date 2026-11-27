import hashlib
import io
import json
import os
import tempfile
import zipfile
from pathlib import Path

from django.apps import apps
from django.conf import settings
from django.core import serializers
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.audit import journaliser
from apps.accounts.models import JournalAudit

from .models import Sauvegarde


def dossier_sauvegardes() -> Path:
    """Retourne le répertoire racine des archives de sauvegarde."""
    racine = Path(getattr(settings, "BACKUP_ROOT", Path(settings.BASE_DIR) / "backups"))
    racine.mkdir(parents=True, exist_ok=True)
    return racine


def chemin_archive_sauvegarde(sauvegarde: Sauvegarde) -> Path | None:
    """Résout en toute sécurité le chemin d'archive d'une sauvegarde."""
    if not sauvegarde.emplacement:
        return None
    racine = dossier_sauvegardes().resolve()
    cible = (racine / Path(sauvegarde.emplacement).name).resolve()
    if cible.parent != racine:
        return None
    return cible


def _calculer_sha256(chemin: Path) -> str:
    h = hashlib.sha256()
    with chemin.open("rb") as f:
        for bloc in iter(lambda: f.read(65536), b""):
            h.update(bloc)
    return h.hexdigest()


def creer_sauvegarde(type_sauvegarde: str, utilisateur, request) -> Sauvegarde:
    """Exécute une sauvegarde réelle (base de données, fichiers ou complète) en archive ZIP vérifiée."""
    if type_sauvegarde not in Sauvegarde.TypeSauvegarde.values:
        raise ValidationError({"type": ["Type de sauvegarde invalide."]})

    sauvegarde = Sauvegarde.objects.create(
        type=type_sauvegarde,
        statut=Sauvegarde.Statut.EN_COURS,
        lancee_par=utilisateur,
    )

    horodatage = timezone.now().strftime("%Y%m%d_%H%M%S")
    nom_fichier = f"ged_backup_{sauvegarde.pk}_{type_sauvegarde}_{horodatage}.zip"
    chemin_archive = dossier_sauvegardes() / nom_fichier
    media_root = Path(settings.MEDIA_ROOT)
    nb_fichiers = 0

    try:
        with zipfile.ZipFile(chemin_archive, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            if type_sauvegarde in (
                Sauvegarde.TypeSauvegarde.BASE_DONNEES,
                Sauvegarde.TypeSauvegarde.COMPLETE,
            ):
                exclus = {
                    "contenttypes.contenttype",
                    "auth.permission",
                    "sessions.session",
                    "core.sauvegarde",
                    "accounts.journalaudit",
                }
                objets = []
                for modele in apps.get_models():
                    label = modele._meta.label_lower
                    if label in exclus or modele._meta.proxy:
                        continue
                    objets.extend(modele._default_manager.all())
                contenu_json = serializers.serialize(
                    "json",
                    objets,
                    use_natural_foreign_keys=True,
                    use_natural_primary_keys=True,
                )
                zf.writestr("database.json", contenu_json.encode("utf-8"))

            if (
                type_sauvegarde
                in (Sauvegarde.TypeSauvegarde.FICHIERS, Sauvegarde.TypeSauvegarde.COMPLETE)
                and media_root.exists()
            ):
                for fichier in media_root.rglob("*"):
                    if fichier.is_file():
                        rel = fichier.relative_to(media_root).as_posix()
                        zf.write(fichier, f"media/{rel}")
                        nb_fichiers += 1

            manifest = {
                "id": sauvegarde.pk,
                "type": type_sauvegarde,
                "date": timezone.now().isoformat(),
                "database_included": type_sauvegarde
                in (Sauvegarde.TypeSauvegarde.BASE_DONNEES, Sauvegarde.TypeSauvegarde.COMPLETE),
                "media_included": type_sauvegarde
                in (Sauvegarde.TypeSauvegarde.FICHIERS, Sauvegarde.TypeSauvegarde.COMPLETE),
                "media_files_count": nb_fichiers,
            }
            zf.writestr("manifest.json", json.dumps(manifest, indent=2, ensure_ascii=False))

        with zipfile.ZipFile(chemin_archive, "r") as zf:
            if zf.testzip() is not None:
                raise RuntimeError("Archive ZIP corrompue lors de la vérification.")

        empreinte = _calculer_sha256(chemin_archive)
        sauvegarde.emplacement = nom_fichier
        sauvegarde.statut = Sauvegarde.Statut.TERMINEE
        sauvegarde.verifiee = True
        sauvegarde.save(update_fields=["emplacement", "statut", "verifiee"])

        journaliser(
            request,
            JournalAudit.Action.CREATION,
            utilisateur=utilisateur,
            entite="Sauvegarde",
            id_cible=sauvegarde.pk,
            details={
                "type": type_sauvegarde,
                "fichier": nom_fichier,
                "sha256": empreinte,
                "nb_fichiers_media": nb_fichiers,
            },
        )
        return sauvegarde
    except Exception:
        sauvegarde.statut = Sauvegarde.Statut.ECHEC
        sauvegarde.verifiee = False
        sauvegarde.save(update_fields=["statut", "verifiee"])
        if chemin_archive.exists():
            chemin_archive.unlink(missing_ok=True)
        raise


def restaurer_sauvegarde(sauvegarde: Sauvegarde, request) -> dict:
    """Restaure les données et/ou fichiers depuis une archive de sauvegarde vérifiée."""
    if sauvegarde.statut != Sauvegarde.Statut.TERMINEE:
        raise ValidationError(
            {"detail": "Seule une sauvegarde terminée peut être restaurée."}
        )

    chemin = chemin_archive_sauvegarde(sauvegarde)
    if not chemin or not chemin.exists():
        raise ValidationError(
            {"detail": "Le fichier d'archive de cette sauvegarde est introuvable."}
        )

    media_root = Path(settings.MEDIA_ROOT)
    fichiers_restaures = 0
    bdd_restauree = False

    with zipfile.ZipFile(chemin, "r") as zf:
        if zf.testzip() is not None:
            raise ValidationError({"detail": "Archive corrompue : restauration annulée."})
        noms = set(zf.namelist())
        if "manifest.json" not in noms:
            raise ValidationError({"detail": "Manifeste absent dans l'archive."})

        if sauvegarde.type in (
            Sauvegarde.TypeSauvegarde.FICHIERS,
            Sauvegarde.TypeSauvegarde.COMPLETE,
        ):
            media_root.mkdir(parents=True, exist_ok=True)
            racine_media = media_root.resolve()
            for membre in zf.namelist():
                if not membre.startswith("media/") or membre.endswith("/"):
                    continue
                rel = membre[len("media/") :]
                cible = (racine_media / rel).resolve()
                if not str(cible).startswith(str(racine_media) + os.sep):
                    continue
                cible.parent.mkdir(parents=True, exist_ok=True)
                with zf.open(membre) as src, cible.open("wb") as dst:
                    dst.write(src.read())
                fichiers_restaures += 1

        if (
            sauvegarde.type
            in (Sauvegarde.TypeSauvegarde.BASE_DONNEES, Sauvegarde.TypeSauvegarde.COMPLETE)
            and "database.json" in noms
        ):
            contenu_db = zf.read("database.json").decode("utf-8")
            with transaction.atomic():
                for obj in serializers.deserialize("json", contenu_db, ignorenonexistent=True):
                    obj.save()
            bdd_restauree = True

    journaliser(
        request,
        JournalAudit.Action.VALIDATION,
        utilisateur=getattr(request, "user", None),
        entite="Sauvegarde",
        id_cible=sauvegarde.pk,
        details={
            "evenement": "restauration_sauvegarde",
            "type": sauvegarde.type,
            "bdd_restauree": bdd_restauree,
            "fichiers_restaures": fichiers_restaures,
        },
    )
    return {
        "detail": "Restauration effectuée avec succès.",
        "bdd_restauree": bdd_restauree,
        "fichiers_restaures": fichiers_restaures,
    }
