from rest_framework import serializers

from .models import ControleQualite, LotNumerisation, TacheOCR


class LotNumerisationSerializer(serializers.ModelSerializer):
    operateur_nom = serializers.CharField(source="operateur.username", read_only=True)
    nb_documents_importes = serializers.SerializerMethodField()
    progression = serializers.SerializerMethodField()
    score_ocr_moyen = serializers.SerializerMethodField()
    tous_archives = serializers.SerializerMethodField()

    class Meta:
        model = LotNumerisation
        fields = (
            "id",
            "numero_lot",
            "operateur",
            "operateur_nom",
            "date_debut",
            "nb_documents_prevus",
            "nb_documents_importes",
            "progression",
            "score_ocr_moyen",
            "tous_archives",
            "statut",
        )
        read_only_fields = (
            "id",
            "operateur",
            "operateur_nom",
            "nb_documents_importes",
            "progression",
            "score_ocr_moyen",
            "tous_archives",
            "statut",
        )

    def get_progression(self, lot: LotNumerisation) -> float:
        if not lot.nb_documents_prevus:
            return 0.0
        taux = self.get_nb_documents_importes(lot) / lot.nb_documents_prevus * 100
        return round(min(taux, 100.0), 1)

    def get_nb_documents_importes(self, lot: LotNumerisation) -> int:
        annotation = getattr(lot, "nb_documents_importes_count", None)
        return annotation if annotation is not None else lot.documents.count()

    def get_score_ocr_moyen(self, lot: LotNumerisation) -> float | None:
        scores = list(
            TacheOCR.objects.filter(
                document__lot=lot, confiance__isnull=False
            ).values_list("confiance", flat=True)
        )
        if not scores:
            return None
        return round(sum(float(s) for s in scores) / len(scores), 1)

    def get_tous_archives(self, lot: LotNumerisation) -> bool:
        return lot.documents.exists() and not lot.documents.exclude(statut="archive").exists()


class ChangerStatutLotSerializer(serializers.Serializer):
    statut = serializers.ChoiceField(choices=LotNumerisation.Statut.choices)


class ControleQualiteSerializer(serializers.ModelSerializer):
    controleur_nom = serializers.CharField(source="controleur.username", read_only=True)

    class Meta:
        model = ControleQualite
        fields = (
            "id",
            "lot",
            "controleur",
            "controleur_nom",
            "date_controle",
            "taux_conformite",
            "decision",
            "commentaire",
        )
        read_only_fields = (
            "id",
            "lot",
            "controleur",
            "controleur_nom",
            "date_controle",
        )

    def validate_taux_conformite(self, value):
        if not 0 <= value <= 100:
            raise serializers.ValidationError(
                "Le taux doit être compris entre 0 et 100."
            )
        return value


class PageControlesQualiteSerializer(serializers.Serializer):
    count = serializers.IntegerField()
    next = serializers.CharField(allow_null=True)
    previous = serializers.CharField(allow_null=True)
    results = ControleQualiteSerializer(many=True)


class TacheOCRSerializer(serializers.ModelSerializer):
    document_reference = serializers.CharField(
        source="document.reference", read_only=True
    )
    document_titre = serializers.CharField(
        source="document.titre", read_only=True
    )
    lot = serializers.IntegerField(
        source="document.lot_id", read_only=True, allow_null=True
    )

    class Meta:
        model = TacheOCR
        fields = (
            "id",
            "document",
            "document_reference",
            "document_titre",
            "lot",
            "langue",
            "statut",
            "confiance",
            "debut",
            "fin",
            "erreur",
        )
        read_only_fields = (
            "id",
            "statut",
            "confiance",
            "debut",
            "fin",
            "erreur",
        )
