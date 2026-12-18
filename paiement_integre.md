# Guide d'intégration du paiement en ligne — GED ENG (`paiement_integre.md`)

Ce document présente l'étude comparative des fournisseurs de paiement dans le contexte mauritanien, la justification du choix retenu pour le projet **GED ENG** (École Nationale de Gestion — **Bankily Business API / BPM**), ainsi que le plan d'exécution ordonné et le guide technique complet d'intégration entre **Angular** et **Django REST Framework**.

---

## 🧭 Plan d'implémentation par ordre chronologique (Bankily Business API — BPM)

Suivre ces **12 étapes dans l'ordre exact** pour implémenter et valider le paiement Bankily dans GED ENG :

| Ordre | Étape | Fichiers / Cibles | Détails |
|---|---|---|---|
| **Étape 1** | **Création et configuration du compte marchand Bankily B2B** | Dossier administratif BPM | Déposer le dossier auprès de la Direction Digitale BPM, signer la convention, déclarer les URLs Webhook Sandbox & Production, récupérer `CLIENT_ID`, `CLIENT_SECRET`, `MERCHANT_CODE`, `WEBHOOK_SECRET` *(voir §3)*. |
| **Étape 2** | **Configuration sécurisée des variables d'environnement** | `backend/.env`, `backend/.env.example`, `backend/config/settings/base.py` | Ajouter `PAYMENT_PROVIDER=bankily`, `BANKILY_ENV=sandbox`, `BANKILY_BASE_URL`, `BANKILY_CLIENT_ID`, `BANKILY_CLIENT_SECRET`, `BANKILY_MERCHANT_CODE`, `BANKILY_WEBHOOK_SECRET` *(voir §4)*. |
| **Étape 3** | **Mise en place du tunnel Sandbox HTTPS local** | Poste développeur (`ngrok` / `httpx`) | Installer `httpx` dans `backend/venv` et exposer `http://localhost:8000` en HTTPS pour recevoir les callbacks Bankily *(voir §5)*. |
| **Étape 4** | **Extension du modèle `Paiement` & migration Django** | `backend/apps/workflow/models.py`, `serializers.py` | Ajouter le mode `bankily`, les statuts `annule`/`expire`, et les champs `reference_externe`, `telephone_payeur`, `idempotency_key`, `reponse_fournisseur`, puis exécuter `makemigrations` et `migrate` *(voir §7)*. |
| **Étape 5** | **Création du service adaptateur Bankily** | `backend/apps/workflow/services/bankily_provider.py` | Implémenter l'authentification OAuth2 BPM, l'appel d'initiation de paiement (`POST /payments`), la vérification de statut (`GET /payments/{ref}`) et la vérification de signature HMAC-SHA256 *(voir §6 & §11)*. |
| **Étape 6** | **Implémentation des endpoints REST DRF** | `backend/apps/workflow/views.py`, `urls.py` | Créer `POST /api/paiements/initier-en-ligne/`, `POST /api/paiements/webhook/bankily/` (`AllowAny` + HMAC) et `GET /api/paiements/{id}/statut/` *(voir §8)*. |
| **Étape 7** | **Sécurisation & prévention des doubles paiements** | `backend/apps/workflow/views.py` | Ajouter `@transaction.atomic` + `select_for_update()`, calcul du montant côté serveur, vérification stricte du montant dans le webhook, idempotence et journalisation `JournalAudit` *(voir §11, §12 & §13)*. |
| **Étape 8** | **Notifications serveur automatiques** | `backend/apps/workflow/notifications.py` | Notifier automatiquement l'ancien étudiant, le Financier (`/financier`) et la Scolarité (`/scolarite`) dès réception d'un webhook `SUCCESS` ou `FAILED` *(voir §12)*. |
| **Étape 9** | **Intégration Angular (Service & Formulaires)** | `workflow.models.ts`, `workflow.service.ts`, `demandes.component.ts`, `financier.component.ts` | Ajouter le choix **Bankily (En ligne)** avec saisie du numéro de téléphone payeur, appel à `initierPaiementEnLigne()`, écran d'attente et rafraîchissement du statut *(voir §9)*. |
| **Étape 10** | **Tests automatisés & tests complets en Sandbox** | `backend/apps/workflow/tests.py` | Tester les 5 scénarios obligatoires : succès, échec, signature HMAC invalide (`403`), doublon de webhook (idempotence), montant falsifié (`400`) *(voir §14)*. |
| **Étape 11** | **Passage en Production** | `.env` serveur, Nginx, BPM | Basculer `BANKILY_ENV=production` et les clés Production, activer HTTPS strict, whitelister les IP BPM, tester une transaction réelle de faible montant *(voir §15)*. |
| **Étape 12** | **Maintenance, rapprochement et suivi quotidien** | Espace `/financier`, `JournalAudit` | Rapprocher quotidiennement les paiements `valide` avec le relevé marchand BPM et contrôler les paiements restés `en_attente` > 30 min *(voir §15)*. |

---

## 1. Étude comparative des fournisseurs de paiement (Contexte mauritanien)

| Critère | **Bankily (BPM)** | **Masrvi (BMCI)** | **Sedad (Al-Wava)** | **GIMTEL (Cartes locales)** | **CinetPay / PayDunya** | **Stripe / PayPal** |
|---|---|---|---|---|---|---|
| **Disponibilité en Mauritanie** | ✅ Totale (leader national) | ✅ Totale | ✅ Totale | ✅ Totale (réseau interbancaire) | ⚠️ Limitée (axée UEMOA / XOF) | ❌ Non supporté pour comptes marchands MRU |
| **Moyens de paiement** | Portefeuille Mobile Money Bankily (compte BPM ou téléphone) | Mobile Money Masrvi + cartes BMCI | Mobile Money Sedad | Cartes bancaires nationales GIMTEL | Mobile Money Afrique de l'Ouest, Visa/MC | Cartes Visa/MC internationales |
| **Intégration technique** | API REST JSON (OAuth2 / Token + Webhook) via convention B2B BPM | API REST marchand via convention BMCI | API REST marchand via contrat Al-Wava | Passerelle monétique bancaire (redirect / 3DS) | API REST + SDK officiels | API REST + SDK officiels |
| **Compatibilité DRF & Angular** | ✅ Excellente (REST/JSON standard) | ✅ Bonne (REST/JSON) | ✅ Bonne (REST/JSON) | ⚠️ Moyenne (intégration XML/ISO ou passerelle banque) | ✅ Bonne | ✅ Excellente (mais inutilisable localement) |
| **Frais de transaction** | ~1 % à 1,5 % (négociable pour établissement public) | ~1 % à 2 % | ~1 % à 2 % | ~1,5 % à 2,5 % | ~2,5 % à 3,5 % + change | ~2,9 % + 0,30 \$ + change |
| **Sécurité** | OAuth2, TLS 1.2+, OTP client, signature HMAC sur callback | TLS, authentification par clé marchand, OTP | TLS, clé API, OTP client | PCI-DSS, 3D-Secure | PCI-DSS, HMAC, TLS | PCI-DSS Level 1, 3DS2 |
| **Environnement de test (Sandbox)** | ✅ Fourni après ouverture du dossier marchand B2B | ✅ Fourni sur convention | ✅ Fourni sur demande | ⚠️ Sur environnement bancaire dédié | ✅ Sandbox public | ✅ Sandbox public |
| **Versement des fonds** | Directement en **MRU** sur le compte BPM de l'école (J+0 / J+1) | Directement en **MRU** sur compte BMCI | Directement en **MRU** sur compte Al-Wava | Compte bancaire domicilié | Virement différé (frais internationaux) | Compte étranger requis |
| **Limites** | Documentation remise uniquement sous convention B2B | Moins répandu que Bankily chez les étudiants | Base utilisateurs plus restreinte | Nécessite une carte bancaire active | Support MRU non natif | Indisponible en Mauritanie |

---

## 2. Recommandation et justification du fournisseur retenu

### Fournisseur recommandé : **Bankily Business API (Banque Populaire de Mauritanie — BPM)**

Pour le projet **GED ENG**, **Bankily (BPM)** constitue le meilleur choix principal, complété par le **paiement manuel vérifié (virement / espèces / reçu Masrvi)** déjà pris en charge dans l'application :

1. **Adoption massive en Mauritanie** : Bankily est le moyen de paiement numérique le plus utilisé par les étudiants, anciens étudiants et administrations en Mauritanie.
2. **Devise nationale (MRU) sans frais de change** : Les frais de duplicata, relevés de notes et attestations sont facturés et encaissés directement en **MRU** sur le compte institutionnel de l'ENG.
3. **Architecture compatible DRF + Angular** : L'API REST JSON de Bankily s'intègre proprement derrière un service Django (`apps/workflow/services/paiement_provider.py`), sans exposer aucune clé au frontend Angular.
4. **Sécurité et traçabilité** : Chaque transaction génère un `transaction_id`, une validation OTP côté client sur son application Bankily, et un callback signé côté serveur, journalisé dans `JournalAudit`.
5. **Résilience** : En conservant les modes `especes` et `virement` en fallback dans `Paiement.Mode`, l'école garantit une continuité de service à 100 %.

---

## 3. Création et configuration du compte marchand (Bankily B2B)

1. Contacter la **Direction Digitale / B2B de la BPM** avec les pièces de l'établissement (statuts de l'ENG, NIF, RIB BPM, lettre officielle de demande d'accès API).
2. Signer la convention **Bankily Marchand / Agrégateur**.
3. Déclarer les URLs autorisées :
   - **URL Webhook (Sandbox)** : `https://sandbox-api.ged-eng.mr/api/paiements/webhook/bankily/`
   - **URL Webhook (Production)** : `https://api.ged-eng.mr/api/paiements/webhook/bankily/`
4. Récupérer les identifiants fournis par la BPM : `CLIENT_ID`, `CLIENT_SECRET`, `MERCHANT_CODE`, et `WEBHOOK_SECRET`.

---

## 4. Obtention et gestion sécurisée des clés API

**Règle absolue** : Ne jamais commiter les clés dans Git ni les exposer dans Angular (`environment.ts`).

Ajouter les variables dans `backend/.env` (et `.env.example` sans valeurs réelles) :

```env
PAYMENT_PROVIDER=bankily
BANKILY_ENV=sandbox
BANKILY_BASE_URL=https://sandbox.bankily.mr/api/v1
BANKILY_CLIENT_ID=eng_sandbox_client_id
BANKILY_CLIENT_SECRET=eng_sandbox_client_secret_a_changer
BANKILY_MERCHANT_CODE=ENG_MR_001
BANKILY_WEBHOOK_SECRET=whsec_secret_hmac_256
```

Charger ces paramètres dans `backend/config/settings/base.py` :

```python
PAYMENT_PROVIDER = env("PAYMENT_PROVIDER", default="manuel")
BANKILY_BASE_URL = env("BANKILY_BASE_URL", default="")
BANKILY_CLIENT_ID = env("BANKILY_CLIENT_ID", default="")
BANKILY_CLIENT_SECRET = env("BANKILY_CLIENT_SECRET", default="")
BANKILY_MERCHANT_CODE = env("BANKILY_MERCHANT_CODE", default="")
BANKILY_WEBHOOK_SECRET = env("BANKILY_WEBHOOK_SECRET", default="")
```

---

## 5. Configuration de l'environnement Sandbox

En attendant la réception des identifiants Sandbox BPM, créer un mode `sandbox_simule` ou utiliser un mock local Django pour tester le cycle complet de bout en bout :

1. Configurer `BANKILY_ENV=sandbox`.
2. Utiliser `ngrok` ou un tunnel HTTPS local pour recevoir les webhooks en développement :
   ```bash
   ngrok http 8000
   ```
3. Vérifier l'accès sortant depuis le backend Django avec `requests` ou `httpx` (`pip install httpx`).

---

## 6. Architecture de l'intégration (Angular ↔ Django REST Framework ↔ Bankily)

```
┌──────────────┐        1. Initier paiement        ┌────────────────────────┐
│   Angular    │ ───────────────────────────────▶  │  Django REST Framework │
│ (Demandes /  │                                   │  /api/paiements/       │
│  Financier)  │ ◀───────────────────────────────  │  initier/              │
└──────────────┘   2. reference_externe + OTP/URL  └───────────┬────────────┘
                                                               │
                                         3. Appel API OAuth2   │
                                            POST /payments     ▼
                                                   ┌────────────────────────┐
                                                   │   API Bankily (BPM)    │
                                                   └───────────┬────────────┘
                                                               │
┌──────────────┐        5. Polling / Rafraîchir    ┌───────────▼────────────┐
│   Angular    │ ◀───────────────────────────────  │  Webhook HMAC-SHA256   │
│ Statut=valide│                                   │  /webhook/bankily/     │
└──────────────┘                                   └────────────────────────┘
```

---

## 7. Modèles de paiement dans Django (`backend/apps/workflow/models.py`)

Étendre le modèle `Paiement` existant (sans casser la rétrocompatibilité) pour suivre les transactions en ligne :

```python
class Paiement(models.Model):
    class Mode(models.TextChoices):
        ESPECES = "especes", "Espèces"
        VIREMENT = "virement", "Virement"
        MOBILE_MONEY = "mobile_money", "Mobile money"
        BANKILY = "bankily", "Bankily (En ligne)"

    class Statut(models.TextChoices):
        EN_ATTENTE = "en_attente", "En attente"
        VALIDE = "valide", "Validé"
        REFUSE = "refuse", "Refusé"
        ANNULE = "annule", "Annulé"
        EXPIRE = "expire", "Expiré"

    demande = models.OneToOneField(
        DemandeDuplicata, on_delete=models.CASCADE, related_name="paiement"
    )
    montant = models.DecimalField(max_digits=10, decimal_places=2)
    mode = models.CharField(max_length=15, choices=Mode.choices)
    statut = models.CharField(
        max_length=15, choices=Statut.choices, default=Statut.EN_ATTENTE, db_index=True
    )
    numero_recu = models.CharField(max_length=50, blank=True)
    reference_externe = models.CharField(max_length=100, unique=True, null=True, blank=True)
    telephone_payeur = models.CharField(max_length=20, blank=True)
    idempotency_key = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    reponse_fournisseur = models.JSONField(default=dict, blank=True)
    date_creation = models.DateTimeField(auto_now_add=True)
    date_mise_a_jour = models.DateTimeField(auto_now=True)
```

Commandes à exécuter après modification :

```bash
backend\venv\Scripts\python.exe backend\manage.py makemigrations workflow
backend\venv\Scripts\python.exe backend\manage.py migrate
```

---

## 8. Endpoints REST nécessaires (`backend/apps/workflow/views.py`)

1. **`POST /api/paiements/initier-en-ligne/`** (Authentifié, permission `demandes.creer`)
   - Requête JSON :
     ```json
     {
       "demande": 42,
       "telephone_payeur": "22001122",
       "mode": "bankily"
     }
     ```
   - Réponse JSON (`201 Created`) :
     ```json
     {
       "id": 15,
       "demande": 42,
       "demande_numero": "DEM-2026-0042",
       "montant": "2000.00",
       "mode": "bankily",
       "statut": "en_attente",
       "reference_externe": "BKL-20261129-984312",
       "message": "Veuillez confirmer le paiement dans votre application Bankily."
     }
     ```

2. **`POST /api/paiements/webhook/bankily/`** (`AllowAny`, authentifié par signature HMAC-SHA256)
   - Requête JSON reçue de Bankily :
     ```json
     {
       "reference_externe": "BKL-20261129-984312",
       "statut": "SUCCESS",
       "montant": "2000.00",
       "numero_recu": "TRX-8842190",
       "horodatage": "2026-11-29T11:45:00Z"
     }
     ```
   - Réponse JSON (`200 OK`) :
     ```json
     { "recu": true, "statut": "valide" }
     ```

3. **`GET /api/paiements/{id}/statut/`** (Permet à Angular de rafraîchir le statut en temps réel).

---

## 9. Communication entre Angular et le Backend

Dans `frontend/src/app/features/workflow/workflow.service.ts` :

```typescript
initierPaiementEnLigne(demandeId: number, telephonePayeur: string): Observable<PaiementInitie> {
  return this.http.post<PaiementInitie>(`${this.base}/paiements/initier-en-ligne/`, {
    demande: demandeId,
    telephone_payeur: telephonePayeur,
    mode: 'bankily',
  });
}

verifierStatutPaiement(paiementId: number): Observable<Paiement> {
  return this.http.get<Paiement>(`${this.base}/paiements/${paiementId}/`);
}
```

Le composant Angular affiche ensuite un écran d'attente avec un bouton **« Vérifier le statut du paiement »** (ou un polling `interval(4000)` limité à 2 minutes).

---

## 10. Gestion des transactions et des statuts de paiement

| Statut fournisseur | Statut GED (`Paiement.statut`) | Impact sur `DemandeDuplicata` |
|---|---|---|
| `PENDING` / `INITIATED` | `en_attente` | Reste en `paiement_en_attente` |
| `SUCCESS` / `PAID` | `valide` | Débloque l'action `demarrer-validation` |
| `FAILED` | `refuse` | Permet une nouvelle tentative ou paiement manuel |
| `CANCELLED` | `annule` | Permet une nouvelle tentative |
| `EXPIRED` | `expire` | Permet une nouvelle tentative |

---

## 11. Configuration des Webhooks et vérification des notifications reçues

Exemple de vérification HMAC-SHA256 côté Django (`AllowAny` + `transaction.atomic`) :

```python
import hashlib
import hmac

def verifier_signature_bankily(payload_brut: bytes, signature_recue: str, secret: str) -> bool:
    attendue = hmac.new(
        secret.encode("utf-8"),
        payload_brut,
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(attendue, signature_recue or "")
```

- Rejeter avec `403 Forbidden` toute requête dont l'en-tête `X-Bankily-Signature` est invalide.
- Vérifier que le `montant` reçu correspond exactement à `paiement.montant` (protection contre la manipulation de montant).
- Journaliser chaque webhook dans `JournalAudit`.

---

## 12. Gestion des paiements réussis, échoués, annulés ou en attente

- **Réussi (`valide`)** : Enregistrer `numero_recu`, marquer `statut = 'valide'`, envoyer une notification à l'étudiant et au Financier/Scolarité.
- **Échoué (`refuse`) / Annulé (`annule`) / Expiré (`expire`)** : Enregistrer le motif dans `reponse_fournisseur`, afficher un message explicite dans Angular et permettre la réinitialisation du paiement (en remplaçant `OneToOneField` par `ForeignKey` ou en autorisant la réutilisation si non `valide`).
- **En attente (`en_attente`)** : Prévoir une tâche planifiée Django (cron / Celery) interrogeant `GET /payments/{reference_externe}` après 15 minutes si le webhook n'est pas arrivé.

---

## 13. Sécurisation des transactions et prévention des doubles paiements

1. **Idempotence** : Utiliser `select_for_update()` dans `@transaction.atomic` lors de l'initiation et du traitement du webhook.
2. **Interdiction de double paiement** :
   - Avant d'initier un paiement, vérifier qu'il n'existe pas déjà un `Paiement` avec `statut='valide'` ou `statut='en_attente'` actif pour cette `demande`.
   - Dans le webhook, si `paiement.statut == 'valide'`, retourner `200 OK` immédiatement sans réexécuter la logique métier (idempotence des webhooks).
3. **Calcul du montant côté serveur** : Ne jamais faire confiance au `montant` envoyé par le navigateur Angular ; le backend doit lire le tarif officiel selon `demande.type_demande`.

---

## 14. Tests complets dans l'environnement Sandbox

Avant toute mise en production, valider les 5 scénarios suivants via `manage.py test` et Postman/cURL en Sandbox :

1. **Paiement réussi** : initiation → webhook `SUCCESS` valide → `statut == 'valide'` → transition `demarrer-validation` acceptée.
2. **Paiement échoué** : webhook `FAILED` → `statut == 'refuse'` → nouvelle tentative possible.
3. **Signature webhook invalide** : rejet `403 Forbidden` + trace dans `JournalAudit`.
4. **Doublon de webhook** : envoi 2 fois du même `SUCCESS` → un seul enregistrement validé, réponse `200 OK`.
5. **Montant falsifié** : webhook avec montant différent de la demande → rejet `400 Bad Request` + alerte audit.

---

## 15. Passage de l'environnement Sandbox à la production & Maintenance

### Checklist de mise en production
- [ ] Remplacer `BANKILY_BASE_URL`, `CLIENT_ID`, `CLIENT_SECRET`, `WEBHOOK_SECRET` par les valeurs **Production** dans le gestionnaire de secrets / `.env` serveur.
- [ ] Passer `BANKILY_ENV=production` et activer HTTPS strict (`SECURE_SSL_REDIRECT=True`).
- [ ] Whitelister les adresses IP des serveurs webhook BPM dans le pare-feu / Nginx.
- [ ] Tester une transaction réelle de faible montant (ex. 10 MRU) et vérifier la réception sur le compte BPM.

### Procédure de maintenance et suivi
- **Rapprochement quotidien** : Comparer la liste des paiements `valide` dans l'espace **Financier** (`/financier`) avec le relevé marchand BPM.
- **Surveillance des paiements bloqués** : Filtrer chaque matin les paiements `en_attente` de plus de 30 minutes et lancer une vérification manuelle de statut auprès de l'API Bankily.
- **Audit** : Conserver les logs d'audit (`JournalAudit`) et archiver les `reponse_fournisseur` pour toute réclamation étudiante.

