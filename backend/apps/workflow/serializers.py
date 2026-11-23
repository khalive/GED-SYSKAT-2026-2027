from rest_framework import serializers

from apps.accounts.models import AncienEtudiant

from .models import (
    DemandeDuplicata,
    DocumentGenere,
    EtapeWorkflow,
    Paiement,
    PieceJustificative,
)


class PieceJustificativeSerializer(serializers.ModelSerializer):
    class Meta:
        model = PieceJustificative
        fields = ("id", "demande", "type_piece", "fichier", "verifiee")
        read_only_fields = ("verifiee",)


class PieceJustificativeCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = PieceJustificative
        fields = ("type_piece", "fichier")


class EtapeWorkflowSerializer(serializers.ModelSerializer):
    assignee_username = serializers.CharField(
        source="assignee_a.username", read_only=True, allow_null=True
    )

    class Meta:
        model = EtapeWorkflow
        fields = (
            "id", "demande", "ordre", "role_requis", "statut", "assignee_a",
            "assignee_username", "date_action", "commentaire",
        )
        read_only_fields = ("statut", "assignee_a", "date_action")


class EtapeWorkflowCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = EtapeWorkflow
        fields = ("demande", "ordre", "role_requis")

    def to_representation(self, instance):
        return EtapeWorkflowSerializer(instance, context=self.context).data


class PaiementSerializer(serializers.ModelSerializer):
    demande_numero = serializers.CharField(source="demande.numero_demande", read_only=True)

    class Meta:
        model = Paiement
        fields = (
            "id", "demande", "demande_numero", "montant", "mode", "statut",
            "numero_recu",
        )
        read_only_fields = ("statut",)


class PaiementCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = Paiement
        fields = ("demande", "montant", "mode", "numero_recu")

    def validate_montant(self, montant):
        if montant <= 0:
            raise serializers.ValidationError("Le montant doit être supérieur à zéro.")
        return montant

    def validate_numero_recu(self, numero_recu):
        if not numero_recu.strip():
            raise serializers.ValidationError("La référence du reçu est obligatoire.")
        return numero_recu.strip()

    def to_representation(self, instance):
        return PaiementSerializer(instance, context=self.context).data


class DocumentGenereSerializer(serializers.ModelSerializer):
    demande_numero = serializers.CharField(source="demande.numero_demande", read_only=True)
    fichier = serializers.FileField(read_only=True, use_url=False)

    class Meta:
        model = DocumentGenere
        fields = (
            "id", "demande", "demande_numero", "numero_officiel", "code_qr",
            "fichier", "signe", "signe_par", "date_generation",
        )
        read_only_fields = ("code_qr", "signe", "signe_par", "date_generation")


class DocumentGenereCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = DocumentGenere
        fields = ("demande", "numero_officiel", "fichier")

    def to_representation(self, instance):
        return DocumentGenereSerializer(instance, context=self.context).data


class DemandeDuplicataCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = DemandeDuplicata
        fields = ("type_demande", "motif")

    def create(self, validated_data):
        utilisateur = self.context["request"].user
        try:
            profil = AncienEtudiant.objects.get(utilisateur=utilisateur)
        except AncienEtudiant.DoesNotExist as exc:
            raise serializers.ValidationError(
                {"detail": "Un profil ancien étudiant est requis pour déposer une demande."}
            ) from exc
        return DemandeDuplicata.objects.create(demandeur=profil, **validated_data)

    def to_representation(self, instance):
        return DemandeDuplicataSerializer(instance, context=self.context).data


class DemandeDuplicataSerializer(serializers.ModelSerializer):
    demandeur_username = serializers.CharField(
        source="demandeur.utilisateur.username", read_only=True
    )
    demandeur_matricule = serializers.CharField(
        source="demandeur.matricule", read_only=True
    )
    pieces = PieceJustificativeSerializer(many=True, read_only=True)
    etapes = EtapeWorkflowSerializer(many=True, read_only=True)
    paiement = serializers.SerializerMethodField()
    document_genere = serializers.SerializerMethodField()

    class Meta:
        model = DemandeDuplicata
        fields = (
            "id", "numero_demande", "demandeur", "demandeur_username",
            "demandeur_matricule", "type_demande", "statut", "motif",
            "date_depot", "document_original", "pieces", "etapes", "paiement",
            "document_genere",
        )
        read_only_fields = (
            "numero_demande", "demandeur", "statut", "date_depot", "pieces",
            "etapes", "paiement", "document_genere",
        )

    def get_paiement(self, demande) -> dict | None:
        try:
            paiement = demande.paiement
        except Paiement.DoesNotExist:
            return None
        return PaiementSerializer(paiement, context=self.context).data

    def get_document_genere(self, demande) -> dict | None:
        try:
            document = demande.document_genere
        except DocumentGenere.DoesNotExist:
            return None
        return DocumentGenereSerializer(document, context=self.context).data
