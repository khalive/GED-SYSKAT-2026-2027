import hashlib
import hmac
import json
import urllib.request
import uuid
from decimal import Decimal

from django.conf import settings


def montant_officiel_demande(type_demande: str) -> Decimal:
    tarifs = getattr(settings, "TARIFS_DEMANDE_MRU", {})
    return Decimal(str(tarifs.get(type_demande, "1000.00")))


def generer_signature_bankily(payload_brut: bytes) -> str:
    secret = getattr(settings, "BANKILY_WEBHOOK_SECRET", "")
    return hmac.new(secret.encode("utf-8"), payload_brut, hashlib.sha256).hexdigest()


def verifier_signature_bankily(payload_brut: bytes, signature_recue: str) -> bool:
    if not signature_recue:
        return False
    attendue = generer_signature_bankily(payload_brut)
    return hmac.compare_digest(attendue, signature_recue.strip())


def initier_paiement_bankily(demande, telephone_payeur: str, montant: Decimal) -> dict:
    """Initie une transaction Bankily (mode sandbox_simule ou appel HTTP BPM)."""
    env = getattr(settings, "BANKILY_ENV", "sandbox_simule")
    reference = f"BKL-{demande.numero_demande}-{uuid.uuid4().hex[:8].upper()}"

    if env == "sandbox_simule":
        return {
            "provider": "bankily",
            "mode_execution": "sandbox_simule",
            "reference_externe": reference,
            "merchant_code": getattr(settings, "BANKILY_MERCHANT_CODE", "ENG_MR_SANDBOX"),
            "telephone_payeur": telephone_payeur,
            "montant": str(montant),
            "statut_fournisseur": "PENDING",
            "message": "Transaction Bankily Sandbox initiée. Confirmez via le simulateur ou le webhook.",
        }

    base_url = getattr(settings, "BANKILY_BASE_URL", "").rstrip("/")
    payload = json.dumps(
        {
            "merchant_code": getattr(settings, "BANKILY_MERCHANT_CODE", ""),
            "reference_externe": reference,
            "demande": demande.numero_demande,
            "telephone_payeur": telephone_payeur,
            "montant": str(montant),
            "devise": "MRU",
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        f"{base_url}/payments",
        data=payload,
        headers={
            "Content-Type": "application/json",
            "X-Client-Id": getattr(settings, "BANKILY_CLIENT_ID", ""),
            "X-Client-Secret": getattr(settings, "BANKILY_CLIENT_SECRET", ""),
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8"))
