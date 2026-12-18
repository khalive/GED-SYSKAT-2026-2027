from django.db import transaction
from rest_framework import serializers

from apps.documents.models import Document

from .models import (
    BordereauElimination,
    EmplacementPhysique,
    LigneBordereau,
    RegleConservation,
)


class RegleConservationSerializer(serializers.ModelSerializer):
    class Meta:
        model = RegleConservation
        fields = ("id", "type_document", "libelle", "duree_annees", "sort_final")
        extra_kwargs = {"type_document": {"validators": []}}

    def validate_type_document(self, type_document):
        deja_associee = RegleConservation.objects.filter(
            type_document=type_document
        ).exclude(pk=getattr(self.instance, "pk", None))
        if deja_associee.exists():
            raise serializers.ValidationError(
                "Une règle existe déjà pour ce type de document; modifiez la règle existante."
            )
        return type_document


class EmplacementPhysiqueSerializer(serializers.ModelSerializer):
    nombre_documents = serializers.IntegerField(read_only=True)

    class Meta:
        model = EmplacementPhysique
        fields = ("id", "salle", "rayon", "boite", "etat", "nombre_documents")
        validators = []

    def validate(self, attrs):
        salle = attrs.get("salle", getattr(self.instance, "salle", None))
        rayon = attrs.get("rayon", getattr(self.instance, "rayon", None))
        boite = attrs.get("boite", getattr(self.instance, "boite", None))
        doublon = EmplacementPhysique.objects.filter(
            salle=salle, rayon=rayon, boite=boite
        ).exclude(pk=getattr(self.instance, "pk", None))
        if doublon.exists():
            raise serializers.ValidationError(
                "Un emplacement existe déjà pour cette salle, ce rayon et cette boîte."
            )
        return attrs


class LigneBordereauSerializer(serializers.ModelSerializer):
    document_reference = serializers.CharField(source="document.reference", read_only=True)

    class Meta:
        model = LigneBordereau
        fields = ("id", "bordereau", "document", "document_reference", "observation")


class LigneBordereauCreateSerializer(serializers.Serializer):
    document = serializers.PrimaryKeyRelatedField(queryset=Document.objects.all())
    observation = serializers.CharField(max_length=250, allow_blank=True, required=False)


class BordereauSerializer(serializers.ModelSerializer):
    lignes = LigneBordereauSerializer(many=True, read_only=True)
    etabli_par_nom = serializers.CharField(source="etabli_par.username", read_only=True)

    class Meta:
        model = BordereauElimination
        fields = (
            "id", "numero", "date_creation", "statut", "etabli_par",
            "etabli_par_nom", "lignes", "motif_rejet",
        )
        read_only_fields = ("date_creation", "statut", "etabli_par", "motif_rejet")


class BordereauCreateSerializer(serializers.ModelSerializer):
    lignes = LigneBordereauCreateSerializer(many=True, write_only=True)

    class Meta:
        model = BordereauElimination
        fields = ("id", "numero", "lignes")
        read_only_fields = ("id",)

    def validate_lignes(self, lignes):
        if not lignes:
            raise serializers.ValidationError("Ajoutez au moins un document.")

        documents = [ligne["document"] for ligne in lignes]
        if len({document.pk for document in documents}) != len(documents):
            raise serializers.ValidationError("Un document ne peut figurer qu'une fois.")

        for document in documents:
            if document.statut != Document.Statut.A_ELIMINER:
                raise serializers.ValidationError(
                    f"Le document {document.reference} n'est pas marqué « à éliminer »."
                )
            deja_inscrit = LigneBordereau.objects.filter(
                document=document,
            ).exclude(bordereau__statut=BordereauElimination.Statut.REJETE).exists()
            if deja_inscrit:
                raise serializers.ValidationError(
                    f"Le document {document.reference} figure déjà dans un bordereau actif."
                )
        return lignes

    @transaction.atomic
    def create(self, validated_data):
        lignes = validated_data.pop("lignes")
        document_ids = [ligne["document"].pk for ligne in lignes]
        documents_verrouilles = {
            document.pk: document
            for document in Document.objects.select_for_update().filter(
                pk__in=document_ids
            )
        }
        if len(documents_verrouilles) != len(document_ids):
            raise serializers.ValidationError(
                {"lignes": "Un document sélectionné n'existe plus."}
            )
        for document in documents_verrouilles.values():
            if document.statut != Document.Statut.A_ELIMINER:
                raise serializers.ValidationError(
                    {"lignes": f"Le document {document.reference} n'est plus à éliminer."}
                )
            deja_inscrit = LigneBordereau.objects.filter(
                document=document
            ).exclude(bordereau__statut=BordereauElimination.Statut.REJETE).exists()
            if deja_inscrit:
                raise serializers.ValidationError(
                    {"lignes": f"Le document {document.reference} figure déjà dans un bordereau actif."}
                )
        bordereau = BordereauElimination.objects.create(
            etabli_par=self.context["request"].user,
            **validated_data,
        )
        LigneBordereau.objects.bulk_create(
            [
                LigneBordereau(
                    bordereau=bordereau,
                    document=ligne["document"],
                    observation=ligne.get("observation", ""),
                )
                for ligne in lignes
            ]
        )
        return bordereau


class BordereauUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model = BordereauElimination
        fields = ("numero",)


class LigneBordereauUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model = LigneBordereau
        fields = ("observation",)


class RejeterBordereauSerializer(serializers.Serializer):
    motif = serializers.CharField(min_length=3, max_length=1000)
