import uuid
from decimal import Decimal

from django.conf import settings
from django.utils import timezone

from ..models import Paiement
from .base import ResultatInitiation


def frais_service_demande(type_demande: str) -> Decimal:
    """Retourne le tarif officiel serveur depuis FRAIS_SERVICE (ou TARIFS_DEMANDE_MRU)."""
    tarifs = getattr(
        settings,
        "FRAIS_SERVICE",
        getattr(settings, "TARIFS_DEMANDE_MRU", {}),
    )
    return Decimal(str(tarifs.get(type_demande, "1000.00")))


def generer_numero_recu_mock() -> str:
    """Génère un numéro de reçu factice unique au format REC-MOCK-AAAA-XXXXXX."""
    annee = timezone.now().year
    for _ in range(10):
        suffixe = uuid.uuid4().hex[:6].upper()
        candidat = f"REC-MOCK-{annee}-{suffixe}"
        if not Paiement.objects.filter(numero_recu=candidat).exists():
            return candidat
    return f"REC-MOCK-{annee}-{uuid.uuid4().hex[:8].upper()}"


class MockPaymentProvider:
    """Fournisseur de paiement simulé pour démonstration et tests sans prestataire réel."""

    MODES_AUTORISES = (
        Paiement.Mode.MOBILE_MONEY,
        Paiement.Mode.VIREMENT,
        Paiement.Mode.ESPECES,
    )

    def initier(self, demande, mode: str) -> ResultatInitiation:
        if mode not in self.MODES_AUTORISES:
            raise ValueError("Mode de paiement non pris en charge par le fournisseur simulé.")
        montant = frais_service_demande(demande.type_demande)
        recu = generer_numero_recu_mock()
        return ResultatInitiation(
            montant=montant,
            mode=mode,
            statut=Paiement.Statut.EN_ATTENTE,
            numero_recu=recu,
            reference_externe=recu,
            reponse_fournisseur={
                "provider": "mock",
                "mode_execution": "simulation",
                "statut_fournisseur": "EN_ATTENTE",
                "numero_recu": recu,
                "montant": str(montant),
                "horodatage": timezone.now().isoformat(),
            },
        )

    def verifier(self, paiement) -> bool:
        montant_attendu = frais_service_demande(paiement.demande.type_demande)
        return bool(
            paiement.montant is not None
            and paiement.montant > 0
            and paiement.montant == montant_attendu
            and (paiement.numero_recu or "").strip()
        )
