from pathlib import Path

from django.conf import settings
from rest_framework import serializers
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import AncienEtudiant

from .models import (
    DemandeDuplicata,
    DocumentGenere,
    EtapeWorkflow,
    Paiement,
    PieceJustificative,
)
from .services.bankily_provider import montant_officiel_demande


class PieceJustificativeSerializer(serializers.ModelSerializer):
    class Meta:
        model = PieceJustificative
        fields = ("id", "demande", "type_piece", "fichier", "verifiee")
        read_only_fields = ("verifiee",)


class PieceJustificativeCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = PieceJustificative
        fields = ("type_piece", "fichier")

    def validate_fichier(self, fichier):
        _valider_piece_jointe(fichier)
        return fichier


EXTENSIONS_PIECES = {
    ".pdf": (b"%PDF-",),
    ".jpg": (b"\xff\xd8\xff",),
    ".jpeg": (b"\xff\xd8\xff",),
    ".png": (b"\x89PNG\r\n\x1a\n",),
    ".tif": (b"II*\x00", b"MM\x00*"),
    ".tiff": (b"II*\x00", b"MM\x00*"),
}
TAILLE_MAX_PIECE = 50 * 1024 * 1024


def _valider_piece_jointe(fichier):
    if fichier.size > TAILLE_MAX_PIECE:
        raise serializers.ValidationError(
            "La taille maximale autorisée pour une pièce est de 50 Mo."
        )
    signatures = EXTENSIONS_PIECES.get(Path(fichier.name).suffix.lower())
    if signatures is None:
        raise serializers.ValidationError(
            "Formats acceptés : PDF, TIFF, JPG et PNG."
        )
    position = fichier.tell()
    signature = fichier.read(16)
    fichier.seek(position)
    if not any(signature.startswith(valeur) for valeur in signatures):
        raise serializers.ValidationError(
            "Le contenu du fichier ne correspond pas à son extension."
        )
 
class DemandeDuplicataDeposerSerializer(serializers.ModelSerializer):
    motif = serializers.CharField(max_length=1000)
    type_piece = serializers.ChoiceField(
        choices=PieceJustificative.TypePiece.choices, required=False
    )
    fichier = serializers.FileField(required=False, write_only=True)
    fichier_cni = serializers.FileField(required=False, write_only=True)
    fichier_declaration_perte = serializers.FileField(required=False, write_only=True)

    class Meta:
        model = DemandeDuplicata
        fields = (
            "type_demande", "motif", "type_piece", "fichier",
            "fichier_cni", "fichier_declaration_perte",
        )

    def validate(self, attrs):
        duplicata = (
            attrs.get("type_demande")
            == DemandeDuplicata.TypeDemande.DUPLICATA_DIPLOME
        )
        if duplicata:
            if "fichier_cni" not in attrs:
                raise serializers.ValidationError(
                    {"fichier_cni": "La CNI est obligatoire pour un duplicata."}
                )
            if "fichier_declaration_perte" not in attrs:
                raise serializers.ValidationError(
                    {
                        "fichier_declaration_perte":
                            "La déclaration de perte est obligatoire pour un duplicata."
                    }
                )
            attrs["type_piece"] = None
            attrs.pop("fichier", None)
            for champ in ("fichier_cni", "fichier_declaration_perte"):
                _valider_piece_jointe(attrs[champ])
        else:
            if not attrs.get("type_piece"):
                raise serializers.ValidationError(
                    {"type_piece": "Le type de pièce est obligatoire."}
                )
            if "fichier" not in attrs:
                raise serializers.ValidationError(
                    {"fichier": "Une pièce justificative est obligatoire."}
                )
            for champ in ("fichier_cni", "fichier_declaration_perte"):
                if champ in attrs:
                    raise serializers.ValidationError(
                        {champ: "Ces pièces ne sont prévues que pour un duplicata."}
                    )
            _valider_piece_jointe(attrs["fichier"])
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        utilisateur = self.context["request"].user
        try:
            profil = AncienEtudiant.objects.get(utilisateur=utilisateur)
        except AncienEtudiant.DoesNotExist as exc:
            raise serializers.ValidationError(
                {"detail": "Un profil ancien étudiant est requis pour déposer une demande."}
            ) from exc

        fichiers = {
            "type_piece": validated_data.pop("type_piece", None),
            "fichier": validated_data.pop("fichier", None),
            "fichier_cni": validated_data.pop("fichier_cni", None),
            "fichier_declaration_perte": validated_data.pop(
                "fichier_declaration_perte", None
            ),
        }
        demande = DemandeDuplicata.objects.create(demandeur=profil, **validated_data)
        if demande.type_demande == DemandeDuplicata.TypeDemande.DUPLICATA_DIPLOME:
            PieceJustificative.objects.create(
                demande=demande,
                type_piece=PieceJustificative.TypePiece.CNI,
                fichier=fichiers["fichier_cni"],
            )
            PieceJustificative.objects.create(
                demande=demande,
                type_piece=PieceJustificative.TypePiece.DECLARATION_PERTE,
                fichier=fichiers["fichier_declaration_perte"],
            )
        else:
            PieceJustificative.objects.create(
                demande=demande,
                type_piece=fichiers["type_piece"],
                fichier=fichiers["fichier"],
            )
        demande.soumettre()
        return demande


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


ROLES_WORKFLOW_AUTORISES = ("scolarite", "financier", "direction")


class EtapeWorkflowCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = EtapeWorkflow
        fields = ("demande", "ordre", "role_requis")

    def validate_role_requis(self, value):
        if value not in ROLES_WORKFLOW_AUTORISES:
            raise serializers.ValidationError(
                "Ce rôle n'est pas autorisé dans le processus de traitement des demandes."
            )
        return value

    def to_representation(self, instance):
        return EtapeWorkflowSerializer(instance, context=self.context).data


class PaiementSerializer(serializers.ModelSerializer):
    demande_numero = serializers.CharField(source="demande.numero_demande", read_only=True)
    mode_simulation = serializers.SerializerMethodField()
    motif_refus = serializers.SerializerMethodField()

    class Meta:
        model = Paiement
        fields = (
            "id", "demande", "demande_numero", "montant", "mode", "statut",
            "numero_recu", "reference_externe", "telephone_payeur",
            "mode_simulation", "motif_refus",
            "date_creation", "date_mise_a_jour",
        )
        read_only_fields = ("statut", "reference_externe", "date_creation", "date_mise_a_jour")

    def get_mode_simulation(self, _obj) -> bool:
        return bool(getattr(settings, "PAYMENT_MOCK_ENABLED", False))

    def get_motif_refus(self, obj) -> str:
        return str((obj.reponse_fournisseur or {}).get("motif_refus", ""))


class PaiementInitiationSerializer(serializers.Serializer):
    mode = serializers.ChoiceField(
        choices=(
            (Paiement.Mode.MOBILE_MONEY, "Mobile money"),
            (Paiement.Mode.VIREMENT, "Virement"),
            (Paiement.Mode.ESPECES, "Espèces"),
        )
    )


class PaiementSimulationSerializer(serializers.Serializer):
    resultat = serializers.ChoiceField(
        choices=(("succes", "Succès"), ("echec", "Échec"))
    )


class PaiementRefusSerializer(serializers.Serializer):
    motif = serializers.CharField(max_length=500, allow_blank=False, trim_whitespace=True)


class PaiementBankilyInitSerializer(serializers.Serializer):
    demande = serializers.IntegerField(min_value=1)
    telephone_payeur = serializers.RegexField(
        regex=r"^(\+?222)?[234]\d{7}$",
        error_messages={
            "invalid": "Saisissez un numéro mauritanien valide (8 chiffres commençant par 2, 3 ou 4)."
        },
    )


class PaiementCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = Paiement
        fields = ("demande", "montant", "mode", "numero_recu")
        read_only_fields = ("montant",)

    def create(self, validated_data):
        validated_data["montant"] = montant_officiel_demande(
            validated_data["demande"].type_demande
        )
        return super().create(validated_data)

    def validate_mode(self, mode):
        if mode == Paiement.Mode.BANKILY:
            raise serializers.ValidationError(
                "Utilisez l'initiation Bankily pour les paiements en ligne."
            )
        return mode

    def validate_numero_recu(self, numero_recu):
        numero_recu = numero_recu.strip()
        if not numero_recu:
            raise serializers.ValidationError("La référence du reçu est obligatoire.")
        if Paiement.objects.filter(numero_recu__iexact=numero_recu).exists():
            raise serializers.ValidationError(
                "Ce numéro de reçu est déjà associé à un paiement."
            )
        return numero_recu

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

    def validate_fichier(self, fichier):
        if fichier.size > TAILLE_MAX_PIECE:
            raise serializers.ValidationError(
                "La taille maximale autorisée est de 50 Mo."
            )
        position = fichier.tell()
        signature = fichier.read(5)
        fichier.seek(position)
        if not fichier.name.lower().endswith(".pdf") or signature != b"%PDF-":
            raise serializers.ValidationError(
                "Le document officiel doit être un fichier PDF valide."
            )
        return fichier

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
    document_original_reference = serializers.CharField(
        source="document_original.reference", read_only=True, allow_null=True
    )
    tarif_mru = serializers.SerializerMethodField()
    pieces = PieceJustificativeSerializer(many=True, read_only=True)
    etapes = EtapeWorkflowSerializer(many=True, read_only=True)
    paiement = serializers.SerializerMethodField()
    document_genere = serializers.SerializerMethodField()

    class Meta:
        model = DemandeDuplicata
        fields = (
            "id", "numero_demande", "demandeur", "demandeur_username",
            "demandeur_matricule", "type_demande", "statut", "motif",
            "date_depot", "document_original", "document_original_reference",
            "verification_archive", "date_verification_archive", "tarif_mru",
            "pieces", "etapes", "paiement", "document_genere",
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

    def get_tarif_mru(self, demande) -> str:
        return str(montant_officiel_demande(demande.type_demande))
