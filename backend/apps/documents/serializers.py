import re
from datetime import date

from rest_framework import serializers

from apps.accounts.models import Role
from .models import (
    ChampMetadonnee,
    Document,
    Dossier,
    Page,
    TypeDocument,
    VersionDocument,
)


class ChampMetadonneeSerializer(serializers.ModelSerializer):
    class Meta:
        model = ChampMetadonnee
        fields = ("id", "nom", "type_champ", "obligatoire")
        read_only_fields = ("id",)

    def validate_nom(self, value):
        if not re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_]*", value):
            raise serializers.ValidationError(
                "Utilisez une clé commençant par une lettre, sans espace."
            )
        return value


class TypeDocumentListSerializer(serializers.ModelSerializer):
    class Meta:
        model = TypeDocument
        fields = ("id", "code", "libelle", "libelle_ar", "confidentiel")
        read_only_fields = ("id",)


class TypeDocumentSerializer(serializers.ModelSerializer):
    champs = ChampMetadonneeSerializer(many=True, read_only=True)
    roles_autorises = serializers.PrimaryKeyRelatedField(
        many=True, queryset=Role.objects.all(), required=False
    )

    class Meta:
        model = TypeDocument
        fields = (
            "id",
            "code",
            "libelle",
            "libelle_ar",
            "confidentiel",
            "roles_autorises",
            "champs",
        )
        read_only_fields = ("id", "champs")

    def validate_code(self, value):
        if not re.fullmatch(r"[A-Z0-9_]+", value):
            raise serializers.ValidationError(
                "Le code doit contenir uniquement des majuscules, chiffres et underscores."
            )
        return value


class DossierSerializer(serializers.ModelSerializer):
    nb_documents = serializers.SerializerMethodField()

    class Meta:
        model = Dossier
        fields = (
            "id",
            "cote",
            "intitule",
            "type_dossier",
            "matricule",
            "parent",
            "annee_debut",
            "annee_fin",
            "classification",
            "roles_autorises",
            "nb_documents",
        )
        read_only_fields = ("id", "nb_documents")
        extra_kwargs = {
            "roles_autorises": {"required": False},
        }

    def validate_parent(self, parent):
        if parent is None or self.instance is None:
            return parent
        courant = parent
        while courant is not None:
            if courant.pk == self.instance.pk:
                raise serializers.ValidationError(
                    "Un dossier ne peut pas devenir son propre ancêtre."
                )
            courant = courant.parent
        return parent

    def get_nb_documents(self, dossier: Dossier) -> int:
        annotation = getattr(dossier, "nb_documents", None)
        return annotation if annotation is not None else dossier.documents.count()


class VersionDocumentSerializer(serializers.ModelSerializer):
    class Meta:
        model = VersionDocument
        fields = (
            "id",
            "document",
            "numero_version",
            "format",
            "pdf_a",
            "empreinte_sha256",
            "courante",
            "date_creation",
        )
        read_only_fields = fields


class VersionUploadSerializer(serializers.Serializer):
    fichier = serializers.FileField()
    commentaire = serializers.CharField(required=False, allow_blank=True, max_length=500)


class ChangerStatutDocumentSerializer(serializers.Serializer):
    statut = serializers.ChoiceField(choices=Document.Statut.choices)


class RejeterDocumentSerializer(serializers.Serializer):
    motif = serializers.CharField(min_length=3, max_length=1000)


class DesarchiverDocumentSerializer(serializers.Serializer):
    motif = serializers.CharField(min_length=3, max_length=1000)


class VerificationIntegriteSerializer(serializers.Serializer):
    integre = serializers.BooleanField()
    empreinte = serializers.CharField(allow_blank=True)


class PageVersionsSerializer(serializers.Serializer):
    count = serializers.IntegerField()
    next = serializers.CharField(allow_null=True)
    previous = serializers.CharField(allow_null=True)
    results = VersionDocumentSerializer(many=True)


class DocumentListSerializer(serializers.ModelSerializer):
    type_document_libelle = serializers.CharField(
        source="type_document.libelle", read_only=True
    )
    dossier_cote = serializers.CharField(
        source="dossier.cote", read_only=True, allow_null=True
    )

    class Meta:
        model = Document
        fields = (
            "id",
            "reference",
            "titre",
            "titre_ar",
            "type_document",
            "type_document_libelle",
            "lot",
            "dossier",
            "dossier_cote",
            "emplacement",
            "langue",
            "annee_document",
            "statut",
            "classification",
            "date_creation",
        )
        read_only_fields = fields


class DocumentSerializer(serializers.ModelSerializer):
    version_courante = VersionDocumentSerializer(read_only=True)
    nb_pages = serializers.SerializerMethodField()

    class Meta:
        model = Document
        fields = (
            "id",
            "reference",
            "titre",
            "titre_ar",
            "type_document",
            "dossier",
            "lot",
            "emplacement",
            "langue",
            "annee_document",
            "statut",
            "classification",
            "metadonnees",
            "empreinte_sha256",
            "cree_par",
            "date_creation",
            "version_courante",
            "nb_pages",
        )
        read_only_fields = (
            "id",
            "statut",
            "empreinte_sha256",
            "cree_par",
            "date_creation",
            "version_courante",
            "nb_pages",
        )

    def get_nb_pages(self, document: Document) -> int:
        return Page.objects.filter(version__document=document).count()

    def validate_metadonnees(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("Les métadonnées doivent être un objet JSON.")
        return value

    def validate(self, attrs):
        type_document = attrs.get(
            "type_document",
            self.instance.type_document if self.instance is not None else None,
        )
        metadata = attrs.get(
            "metadonnees",
            self.instance.metadonnees if self.instance is not None else {},
        )
        champs = list(type_document.champs.all())
        noms = {champ.nom for champ in champs}
        erreurs = {}
        for champ in champs:
            valeur = metadata.get(champ.nom)
            if champ.obligatoire and (
                champ.nom not in metadata or valeur is None or valeur == ""
            ):
                erreurs[champ.nom] = ["Ce champ est obligatoire."]
                continue
            if champ.nom in metadata and not valeur_correspond_type(
                valeur, champ.type_champ
            ):
                erreurs[champ.nom] = ["La valeur ne correspond pas au type du champ."]
        metadonnees_initiales = (
            self.instance.metadonnees
            if self.instance is not None
            and type_document.pk == self.instance.type_document_id
            else {}
        )
        inconnues = set(metadata) - noms - set(metadonnees_initiales)
        if inconnues:
            erreurs["non_reconnues"] = [
                f"Champ(s) non reconnu(s) : {', '.join(sorted(inconnues))}."
            ]
        if erreurs:
            raise serializers.ValidationError({"metadonnees": erreurs})
        return attrs


def valeur_correspond_type(valeur, type_champ):
    if type_champ == ChampMetadonnee.TypeChamp.TEXTE:
        return isinstance(valeur, str)
    if type_champ == ChampMetadonnee.TypeChamp.NOMBRE:
        return isinstance(valeur, (int, float)) and not isinstance(valeur, bool)
    if type_champ == ChampMetadonnee.TypeChamp.BOOLEEN:
        return isinstance(valeur, bool)
    if type_champ == ChampMetadonnee.TypeChamp.DATE:
        if not isinstance(valeur, str):
            return False
        try:
            date.fromisoformat(valeur)
        except ValueError:
            return False
        return True
    return False


class PageSerializer(serializers.ModelSerializer):
    class Meta:
        model = Page
        fields = ("id", "version", "numero", "texte_ocr", "confiance_ocr", "rotation")
        read_only_fields = ("id", "version", "numero", "confiance_ocr")

    def validate_rotation(self, value):
        if value not in (0, 90, 180, 270):
            raise serializers.ValidationError("La rotation doit être 0, 90, 180 ou 270.")
        return value


class PagePagesSerializer(serializers.Serializer):
    count = serializers.IntegerField()
    next = serializers.CharField(allow_null=True)
    previous = serializers.CharField(allow_null=True)
    results = PageSerializer(many=True)
