from dataclasses import dataclass, field
from decimal import Decimal
from typing import Protocol


@dataclass(frozen=True)
class ResultatInitiation:
    """Résultat normalisé d'une initiation de paiement auprès d'un fournisseur."""

    montant: Decimal
    mode: str
    statut: str
    numero_recu: str
    reference_externe: str
    reponse_fournisseur: dict = field(default_factory=dict)


class FournisseurPaiement(Protocol):
    """Contrat unique que tout fournisseur de paiement (mock ou réel) doit respecter."""

    def initier(self, demande, mode: str) -> ResultatInitiation:
        """Calcule le montant officiel et initialise un paiement pour la demande."""
        ...

    def verifier(self, paiement) -> bool:
        """Contrôle la cohérence métier du paiement avant validation finale."""
        ...
