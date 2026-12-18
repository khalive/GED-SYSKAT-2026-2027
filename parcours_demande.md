# Parcours complet d'une demande — Exemple concret entre Ancien étudiant, Scolarité, Financier et Direction

Ce document décrit étape par étape le **parcours réel d'une demande de document officiel** (duplicata de diplôme, relevé de notes, attestation) dans le système **GED ENG**, depuis le dépôt par l'ancien étudiant jusqu'à la livraison finale, en précisant à chaque étape : **l'acteur**, **l'espace**, **l'action**, **l'endpoint API**, **le statut**, et **les notifications déclenchées**.

> **Mise à jour Lot 3 :** ce parcours décrit la version antérieure. Pour les règles
> actuelles — notamment l'obligation de retrouver un diplôme dans une archive Lot 2
> validée avant d'ouvrir le paiement — consulter [lo3.md](./lo3.md).

---

## 🎯 Exemple concret : Demande de duplicata de diplôme (`DEM-2026-0001`)

> **Acteurs :**
> - **Ancien étudiant** : `ged-demo-ancien` (Espace `/demandes` et `/profil-etudiant`)
> - **Scolarité** : `ged-demo-scolarite` (Espace `/scolarite` et `/demandes`)
> - **Financier** : `ged-demo-financier` (Espace `/financier` et `/demandes`)
> - **Direction** : `ged-demo-direction` (Espace `/direction` et `/demandes`)

---

## 📋 Vue synthétique du flux nominal

```text
Ancien étudiant (/demandes)
  └─▶ Crée la demande + dépose les pièces + clique sur « Soumettre » [statut: brouillon -> soumise]
        │  🔔 Notification envoyée à : Scolarité
        ▼
Espace Scolarité (/scolarite)
  └─▶ Clique sur « Vérifier » [statut: soumise -> en_verification]
  └─▶ Clique sur « Vérifier pièce » sur chaque pièce (CNI, déclaration de perte...)
  └─▶ Clique sur « Demander paiement » [statut: en_verification -> paiement_en_attente]
        │  🔔 Notifications envoyées à : Ancien étudiant + Financier
        ▼
Ancien étudiant (/demandes)
  └─▶ Déclare son paiement (Montant, Mode, N° Reçu) [Paiement: en_attente]
        │  🔔 Notification envoyée à : Financier
        ▼
Espace Financier (/financier)
  └─▶ Vérifie le reçu et clique sur « Confirmer » [Paiement: en_attente -> valide]
        │  🔔 Notifications envoyées à : Ancien étudiant + Scolarité
  └─▶ (Dans /demandes) Clique sur « Démarrer validation » [statut: paiement_en_attente -> en_validation]
        │  🔔 Notification envoyée à : Direction
        ▼
Espace Direction (/direction)
  └─▶ Consulte la demande et clique sur « Accepter » [statut: en_validation -> acceptee]
        │  🔔 Notifications envoyées à : Ancien étudiant + Scolarité
        ▼
Espace Scolarité (/scolarite)
  └─▶ Génère le document officiel (N° officiel + PDF) -> crée un code QR unique
        │  🔔 Notification envoyée à : Direction
        ▼
Espace Direction (/direction)
  └─▶ Dans « Documents officiels à signer », clique sur « Signer » [signe: false -> true]
        │  🔔 Notifications envoyées à : Scolarité + Ancien étudiant
        ▼
Espace Scolarité (/scolarite)
  └─▶ Clique sur « Livrer » [statut: acceptee -> livree]
        │  🔔 Notification envoyée à : Ancien étudiant
        ▼
Ancien étudiant (/demandes)
  └─▶ Télécharge son document officiel signé et vérifiable par code QR ✅
```

---

## 🔍 Détail étape par étape

### Étape 1 — Dépôt de la demande (Ancien étudiant)
- **Acteur :** Ancien étudiant (`ged-demo-ancien`)
- **Espace :** **Mes demandes** (`/demandes`)
- **Actions :**
  1. Sélectionne le type `Duplicata de diplôme` et saisit le motif (*« Perte du diplôme original »*) → **Créer la demande** (`POST /api/demandes-duplicata/`).
     - Statut initial : `brouillon`
  2. Dépose les pièces justificatives (`cni`, `declaration_perte`) via `POST /api/pieces-justificatives/deposer/{id}/`.
  3. Clique sur **Soumettre** (`POST /api/demandes-duplicata/{id}/soumettre/`).
- **Résultat :**
  - Statut : `brouillon` → **`soumise`**
  - 🔔 **Notification serveur :** envoyée à tous les comptes **Scolarité** (*« Nouvelle demande soumise »*).

---

### Étape 2 — Vérification des pièces & Appel à paiement (Scolarité)
- **Acteur :** Agent de Scolarité (`ged-demo-scolarite`)
- **Espace :** **Espace Scolarité** (`/scolarite`)
- **Actions :**
  1. Voit la demande dans *« Demandes en attente de traitement »* et clique sur **Vérifier** (`POST /api/demandes-duplicata/{id}/verifier/`).
     - Statut : `soumise` → **`en_verification`**
     - 🔔 **Notification serveur :** envoyée à l'**Ancien étudiant** (*« Vérification en cours »*).
  2. Contrôle chaque pièce jointe et clique sur **Vérifier pièce** (`POST /api/pieces-justificatives/{piece_id}/verifier/`).
     - ⚠️ *Exception gérée :* si l'agent tente de cliquer sur **Demander paiement** avant d'avoir vérifié toutes les pièces, le serveur bloque (`HTTP 400`) : *« Toutes les pièces déposées doivent être vérifiées. »*
     - 🔔 Lorsque toutes les pièces sont vérifiées, la **Scolarité** reçoit une notification de confirmation.
  3. Clique sur **Demander paiement** (`POST /api/demandes-duplicata/{id}/demander-paiement/`).
- **Résultat :**
  - Statut : `en_verification` → **`paiement_en_attente`**
  - 🔔 **Notifications serveur :** envoyées à l'**Ancien étudiant** (*« Paiement requis »*) et au **Financier** (*« Paiement attendu »*).

---

### Étape 3 — Déclaration du paiement (Ancien étudiant)
- **Acteur :** Ancien étudiant (`ged-demo-ancien`)
- **Espace :** **Mes demandes** (`/demandes`)
- **Actions :**
  1. Règle les frais (ex. `2 000 MRU` par `Mobile Money`, reçu `REC-2026-001`).
  2. Soumet le formulaire de paiement (`POST /api/paiements/`).
- **Résultat :**
  - Paiement créé avec statut **`en_attente`**.
  - 🔔 **Notification serveur :** envoyée au **Financier** (*« Paiement soumis : DEM-2026-0001 »*).

---

### Étape 4 — Contrôle et validation du paiement (Financier)
- **Acteur :** Responsable Financier (`ged-demo-financier`)
- **Espace :** **Espace Financier** (`/financier`) puis **Demandes** (`/demandes`)
- **Actions :**
  1. Dans `/financier`, vérifie le numéro de reçu `REC-2026-001` et le montant `2 000 MRU`, puis clique sur **Confirmer** (`POST /api/paiements/{id}/confirmer/`).
     - Paiement : `en_attente` → **`valide`**
     - 🔔 **Notifications serveur :** envoyées à l'**Ancien étudiant** (*« Paiement confirmé »*) et à la **Scolarité** (*« Paiement validé »*).
  2. Dans `/demandes`, clique sur **Démarrer la validation** (`POST /api/demandes-duplicata/{id}/demarrer-validation/`).
     - ⚠️ *Règle métier :* impossible si le paiement n'est pas `valide` ou si une étape de workflow est encore en attente/rejetée.
- **Résultat :**
  - Statut : `paiement_en_attente` → **`en_validation`**
  - 🔔 **Notification serveur :** envoyée à la **Direction** (*« Demande à valider »*).

---

### Étape 5 — Décision finale (Direction)
- **Acteur :** Direction (`ged-demo-direction`)
- **Espace :** **Espace Direction** (`/direction`)
- **Actions :**
  1. Voit la demande `en_validation` dans le tableau de bord `/direction`.
  2. Clique directement sur **Accepter** (`POST /api/demandes-duplicata/{id}/accepter/`).
- **Résultat :**
  - Statut : `en_validation` → **`acceptee`**
  - 🔔 **Notifications serveur :** envoyées à l'**Ancien étudiant** (*« Demande acceptée »*) et à la **Scolarité** (*« Document à générer »*).

---

### Étape 6 — Génération du document officiel (Scolarité)
- **Acteur :** Agent de Scolarité (`ged-demo-scolarite`)
- **Espace :** **Espace Scolarité** (`/scolarite`, section *« Génération des documents officiels »*)
- **Actions :**
  1. Sélectionne la demande acceptée `DEM-2026-0001`.
  2. Saisit le numéro officiel (ex. `ENG-OFF-2026-001`) et joint le PDF officiel (`POST /api/documents-generes/`).
- **Résultat :**
  - `DocumentGenere` créé avec un **`code_qr` (UUID)** unique, `signe = False`.
  - 🔔 **Notification serveur :** envoyée à la **Direction** (*« Document à signer »*).

---

### Étape 7 — Signature officielle interne (Direction)
- **Acteur :** Direction (`ged-demo-direction`)
- **Espace :** **Espace Direction** (`/direction`, section *« Documents officiels à signer »*)
- **Actions :**
  1. Clique sur **Signer** (`POST /api/documents-generes/{doc_id}/signer/`).
- **Résultat :**
  - `DocumentGenere.signe = True`, `signe_par = ged-demo-direction`, journalisé dans `JournalAudit`.
  - 🔔 **Notifications serveur :** envoyées à la **Scolarité** (*« Document signé, prêt à livrer »*) et à l'**Ancien étudiant**.

---

### Étape 8 — Livraison & Clôture (Scolarité → Ancien étudiant)
- **Acteur :** Agent de Scolarité (`ged-demo-scolarite`)
- **Espace :** **Espace Scolarité** (`/scolarite`)
- **Actions :**
  1. Sur la ligne de `ENG-OFF-2026-001`, clique sur **Livrer** (`POST /api/demandes-duplicata/{id}/livrer/`).
     - ⚠️ *Exception gérée :* la livraison est refusée (`HTTP 400`) tant que `document.signe` est `False`.
- **Résultat :**
  - Statut final : `acceptee` → **`livree`** 🎉
  - 🔔 **Notification serveur :** envoyée à l'**Ancien étudiant** (*« Document officiel disponible au téléchargement »*).
  - L'**Ancien étudiant** peut télécharger son document officiel (`GET /api/documents-generes/{id}/telecharger/`).
  - Toute personne/organisme peut vérifier l'authenticité du document via son **Code QR** (`GET /api/verification/<code_qr>/`).

---

## 🔄 Parcours alternatifs (Exceptions & Retours)

| Cas | Espace déclencheur | Action | Effet |
|---|---|---|---|
| **Pièce manquante ou illisible** | Scolarité (`/scolarite`) ou Direction (`/direction`) | **Complément** (`demander-complement` + motif) | Statut → **`complement_requis`**. L'étudiant reçoit une notification, ajoute une nouvelle pièce et clique sur **Soumettre** (`soumettre` → **`soumise`**). |
| **Paiement invalide / faux reçu** | Financier (`/financier`) | **Refuser** (`POST /api/paiements/{id}/refuser/`) | Paiement → **`refuse`**. L'étudiant est notifié et la validation reste bloquée. |
| **Demande non conforme** | Direction (`/direction`) | **Rejeter** (`rejeter` + motif obligatoire) | Statut → **`rejetee`**. L'étudiant et la Scolarité sont notifiés ; le dossier est clôturé. |
| **Étapes multi-rôles** | Direction (`/demandes`) | **Ajouter une étape** (`scolarite`, `financier`, `direction`) | Chaque espace assigné reçoit une notification et doit approuver son étape avant `demarrer-validation`. |
