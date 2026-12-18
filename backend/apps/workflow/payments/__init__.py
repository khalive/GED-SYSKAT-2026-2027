from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

from .base import FournisseurPaiement, ResultatInitiation
from .mock import MockPaymentProvider, frais_service_demande

FOURNISSEURS_PAIEMENT = {
    "mock": MockPaymentProvider,
}


def obtenir_fournisseur_paiement() -> FournisseurPaiement:
    """Instancie le fournisseur configuré par PAYMENT_PROVIDER (défaut : mock)."""
    nom = getattr(settings, "PAYMENT_PROVIDER", "mock") or "mock"
    classe = FOURNISSEURS_PAIEMENT.get(nom)
    if classe is None:
        raise ImproperlyConfigured(
            f"Fournisseur de paiement inconnu : {nom}."
        )
    return classe()


__all__ = [
    "FournisseurPaiement",
    "MockPaymentProvider",
    "ResultatInitiation",
    "frais_service_demande",
    "obtenir_fournisseur_paiement",
]
