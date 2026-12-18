# Finalisation de l'intégration Bankily (BPM) — Tâches restantes (`paiement-integre.md`)

Ce document recense **uniquement ce qu'il reste à réaliser** pour finaliser le passage de **Bankily Business API (Banque Populaire de Mauritanie — BPM)** du mode **Sandbox simulé** (déjà opérationnel) vers le **Sandbox réel BPM** puis la **Production**.

---

## 1. État actuel de l'intégration (Déjà opérationnel — Ne pas modifier)

Les éléments suivants sont **déjà implémentés, migrés et testés** (`5/5` tests `apps.workflow` OK, build Angular `0` erreur) :

- **Backend Django** :
  - Paramètres configurés dans `backend/config/settings/base.py` (`PAYMENT_PROVIDER`, `BANKILY_ENV`, `BANKILY_BASE_URL`, `BANKILY_CLIENT_ID`, `BANKILY_CLIENT_SECRET`, `BANKILY_MERCHANT_CODE`, `BANKILY_WEBHOOK_SECRET`, `TARIFS_DEMANDE_MRU`).
  - Modèle `Paiement` étendu (`backend/apps/workflow/models.py` + migration `0003`) avec `mode='bankily'`, `reference_externe`, `telephone_payeur`, `idempotency_key`, `reponse_fournisseur`, statuts `annule`/`expire`.
  - Adaptateur `backend/apps/workflow/services/bankily_provider.py` (calcul serveur du montant, génération/vérification HMAC-SHA256, mode `sandbox_simule` + appel HTTP BPM).
  - Endpoints REST dans `backend/apps/workflow/views.py` :
    - `POST /api/paiements/initier-en-ligne/`
    - `POST /api/paiements/webhook/bankily/` (signature HMAC-SHA256, idempotence, vérification du montant, notifications et audit)
    - `GET /api/paiements/{id}/statut/`
    - `POST /api/paiements/{id}/simuler-sandbox/` (actif uniquement en `sandbox_simule`)
- **Frontend Angular** :
  - Formulaire de paiement Bankily + simulateur Sandbox dans `demandes.component.ts` (`/demandes`).
  - Affichage et suivi des transactions Bankily dans `financier.component.ts` (`/financier`).
  - Traductions FR / AR / EN dans `dictionnaire.ts`.

---

## 2. Liens officiels du fournisseur & Où récupérer les paramètres

Bankily ne propose pas de création de clés API en libre-service public sans dossier commercial : les accès **Bankily Business / API Marchand** sont délivrés par la **Banque Populaire de Mauritanie (BPM)**.

| Ressource officielle | URL officielle | Rubrique / Usage |
|---|---|---|
| **Portail Bankily Business** | [https://www.bankilybusiness.mr](https://www.bankilybusiness.mr) | Espace professionnels / commerçants : ouverture et gestion du compte marchand **Bankily Business**. |
| **Site officiel Bankily** | [https://www.bankily.mr](https://www.bankily.mr) | Rubriques *Professionnels / Entreprises* et coordonnées des agences / centres de service agréés. |
| **Site officiel BPM** | [https://www.bpm.mr](https://www.bpm.mr) | Contact **Direction Digitale / B2B** de la Banque Populaire de Mauritanie pour signer la convention API Marchand. |

---

## 3. Paramètres à récupérer auprès de la BPM & Répartition des configurations

### A. Actions à effectuer auprès / sur le portail du fournisseur (BPM / Bankily Business)

1. **Ouvrir le compte marchand Bankily Business** via [bankilybusiness.mr](https://www.bankilybusiness.mr) ou en agence **BPM** (pièces de l'établissement : statuts ENG, NIF, RIB BPM, lettre officielle de demande d'accès API).
2. **Signer la convention API Marchand / Agrégateur** avec la Direction Digitale BPM.
3. **Déclarer nos URLs Webhook** sur la fiche technique / portail marchand BPM :
   - **Webhook Sandbox** : `https://<votre-sous-domaine-sandbox>/api/paiements/webhook/bankily/`
   - **Webhook Production** : `https://api.ged-eng.mr/api/paiements/webhook/bankily/`
4. **Récupérer les 5 paramètres techniques fournis par la BPM** :
   - `BANKILY_BASE_URL` : URL de base de l'API Sandbox (puis Production) fournie dans la documentation BPM.
   - `BANKILY_CLIENT_ID` : identifiant client API.
   - `BANKILY_CLIENT_SECRET` : secret client API.
   - `BANKILY_MERCHANT_CODE` : code marchand attribué à l'ENG.
   - `BANKILY_WEBHOOK_SECRET` : clé secrète partagée pour signer les callbacks (`X-Bankily-Signature`).
   - *(Vérifier également dans la doc BPM remise sous convention : le nom exact de l'en-tête de signature webhook, le flux d'authentification — OAuth2 `Bearer` vs en-têtes `X-Client-Id`/`X-Client-Secret` — et les champs JSON exacts attendus par `POST /payments`.)*

### B. Configurations à effectuer dans notre projet

- **Frontend Angular** : **Aucune clé secrète ni configuration supplémentaire requise.** Le frontend communique uniquement avec notre Backend Django (`/api/paiements/initier-en-ligne/`, `/statut/`).
- **Backend Django (`backend/.env`)** : Renseigner les variables suivantes (sans jamais les commiter dans Git) :

```env
PAYMENT_PROVIDER=bankily
BANKILY_ENV=sandbox
BANKILY_BASE_URL=https://sandbox.bankily.mr/api/v1
BANKILY_CLIENT_ID=<valeur_fournie_par_BPM>
BANKILY_CLIENT_SECRET=<valeur_fournie_par_BPM>
BANKILY_MERCHANT_CODE=<code_marchand_ENG>
BANKILY_WEBHOOK_SECRET=<secret_webhook_fourni_par_BPM>
```

---

## 4. Tâches techniques restantes (Ordre d'exécution)

### Étape 1 — Ajuster l'adaptateur HTTP si le format exact BPM diffère
- Ouvrir `backend/apps/workflow/services/bankily_provider.py` (fonction `initier_paiement_bankily`).
- Vérifier par rapport à la documentation technique BPM reçue :
  1. L'URL exacte d'authentification (si BPM utilise un endpoint `/oauth/token` préalable pour obtenir un `access_token`, ajouter l'appel token avant `POST /payments`).
  2. Les noms exacts des champs JSON (`reference_externe`, `montant`, `telephone_payeur`, `merchant_code`).
  3. Dans `backend/apps/workflow/views.py` (`webhook_bankily`), vérifier que le nom de l'en-tête (`X-Bankily-Signature`) et les clés JSON (`reference_externe`, `statut`, `montant`, `numero_recu`) correspondent exactement au contrat BPM.

### Étape 2 — Exposer le Backend local en HTTPS pour tester le Webhook Sandbox BPM
1. Démarrer le backend Django :
   ```powershell
   backend\venv\Scripts\python.exe backend\manage.py runserver 8000
   ```
2. Lancer un tunnel HTTPS (ex. `ngrok`) vers le port `8000` :
   ```powershell
   ngrok http 8000
   ```
3. Déclarer l'URL `https://<id-ngrok>.ngrok-free.app/api/paiements/webhook/bankily/` comme URL Webhook Sandbox auprès de la BPM, et ajouter `<id-ngrok>.ngrok-free.app` dans `ALLOWED_HOSTS` (`.env`) pendant le test.

### Étape 3 — Vérifier les prérequis & contraintes avant Production
- [ ] `DEBUG=False` en production et `HTTPS` obligatoire (`SECURE_SSL_REDIRECT=True`).
- [ ] `BANKILY_ENV=production` en production (ce qui désactive automatiquement l'endpoint `/simuler-sandbox/`).
- [ ] Vérifier que `TARIFS_DEMANDE_MRU` dans `backend/config/settings/base.py` correspond aux tarifs officiels validés par l'administration de l'ENG.
- [ ] Ajouter les IP des serveurs webhook BPM à la liste blanche pare-feu / Nginx.

### Étape 4 — Tests de validation avant mise en production
1. **Tests automatisés Django** :
   ```powershell
   backend\venv\Scripts\python.exe backend\manage.py test apps.workflow
   ```
2. **Test réel en Sandbox BPM** :
   - Se connecter avec `ged-demo-ancien` sur `/demandes`, saisir un numéro Bankily de test et cliquer sur **Payer via Bankily**.
   - Valider le paiement dans l'environnement Sandbox BPM.
   - Vérifier que le webhook `POST /api/paiements/webhook/bankily/` renvoie `200 OK`, passe le paiement à `valide`, crée les notifications dans `/financier` et `/scolarite`, et autorise `Démarrer validation`.
3. **Test réel en Production (faible montant)** :
   - Basculer les clés Production dans `backend/.env` (`BANKILY_ENV=production`).
   - Effectuer une transaction test de faible montant (ex. `10 MRU`), vérifier son encaissement sur le compte BPM de l'école et sa présence dans `/financier`.
