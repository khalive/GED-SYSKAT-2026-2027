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


class EmplacementPhysiqueSerializer(serializers.ModelSerializer):
    nombre_documents = serializers.IntegerField(read_only=True)

    class Meta:
        model = EmplacementPhysique
        fields = ("id", "salle", "rayon", "boite", "etat", "nombre_documents")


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
            "etabli_par_nom", "lignes",
        )
        read_only_fields = ("date_creation", "statut", "etabli_par")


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
