# Lot 3 — Demandes de duplicata : flux, règles et validation

Ce document est la référence à jour pour le flux Lot 3. Il rassemble les fonctions
déjà présentes et les contrôles ajoutés pour le parcours d'un duplicata de diplôme,
notamment le contrôle obligatoire de l'archive Lot 2 avant tout paiement.

## Résumé du flux

```text
Ancien étudiant
  crée et soumet la demande avec CNI + déclaration de perte (ou type de pièce + fichier)
    → Scolarité vérifie les pièces et l'existence du document dans les archives validées
      → paiement demandé
        → Ancien étudiant déclare le paiement
          → Financier vérifie le reçu et confirme le paiement
            → Direction accepte la demande puis signe le document généré
              → Scolarité livre le document
                → Ancien étudiant télécharge le PDF et peut vérifier son QR
```

Le statut de la demande suit principalement :

`brouillon → soumise → en_verification → paiement_en_attente → en_validation → acceptee → livree`

Une demande non conforme peut passer à `rejetee`; une demande qui nécessite des
pièces supplémentaires peut passer à `complement_requis`.

## Parcours détaillé

### 1. Compte et dépôt — Ancien étudiant

L'ancien étudiant doit disposer d'un compte authentifié et d'un profil
`AncienEtudiant`. Depuis la modale **Nouvelle demande** de son espace
(`frontend/src/app/features/workflow/demandes.component.ts`), il renseigne
simultanément la demande et ses pièces justificatives en une seule opération via :

- `POST /api/demandes-duplicata/deposer/` (`multipart/form-data`) :
  - pour un `duplicata_diplome` : `type_demande`, `motif`, `fichier_cni` et
    `fichier_declaration_perte` ;
  - pour les autres demandes (`releve_notes`, `attestation_scolarite`,
    `attestation_reussite`, `copie_certifiee`) : `type_demande`, `motif`,
    `type_piece` (`cni`, `recu_paiement`, `declaration_perte`, `autre`) et
    `fichier`.

La validation vérifie la présence, la taille (≤ 50 Mo) et la signature réelle des
fichiers (PDF, TIFF, JPG, PNG). La demande est créée directement à l'état
`soumise` et la Scolarité reçoit immédiatement une notification. (L'ancien
circuit brouillon + `soumettre/` reste également disponible côté API.)

### 2. Contrôle du dossier et de l'original — Scolarité

La Scolarité démarre l'examen avec
`POST /api/demandes-duplicata/{id}/verifier/`, puis vérifie chaque pièce avec
`POST /api/pieces-justificatives/{piece_id}/verifier/`.

**Avant d'autoriser l'espace de paiement**, l'endpoint `verifier/` interroge
automatiquement le système d'archivage (`apps.documents`) pour **tous les types de
demandes** (`duplicata_diplome`, `releve_notes`, `attestation_scolarite`,
`attestation_reussite`, `copie_certifiee`) selon le matricule du demandeur et
enregistre le résultat (`verification_archive`, `date_verification_archive`, audit
et notification). Si besoin, la Scolarité peut rattacher manuellement la référence
archivée :

```http
POST /api/demandes-duplicata/{id}/lier-original/
Content-Type: application/json

{"reference": "DOC-452"}
```

La recherche respecte les documents visibles par le compte de Scolarité. Le document
est admissible s'il a le statut `ARCHIVE` et, s'il appartient à un lot de numérisation,
si ce lot a le statut `VALIDE`. Un document absent, non archivé ou rattaché à un lot
non validé bloque la transmission au service Financier (`400` sur
`demander-paiement/`) et le demandeur est notifié. Cette vérification est aussi
répétée aux étapes ultérieures afin qu'un changement d'état de l'archive bloque la
poursuite du dossier.

La demande ne passe à `paiement_en_attente` avec
`POST /api/demandes-duplicata/{id}/demander-paiement/` que si :

- toutes les pièces déposées ont été vérifiées ;
- le document original demandé existe et est toujours admissible dans les archives.

Si l'original est introuvable, la Scolarité peut rejeter la demande pendant
`en_verification` avec `POST /api/demandes-duplicata/{id}/rejeter/` et un motif
obligatoire, par exemple « Document introuvable dans une archive validée ». Le
demandeur est notifié et le dossier passe à `rejetee`. Aucun paiement n'est alors
ouvert. En cas d'indisponibilité de la base d'archives, l'API renvoie `503`
(`archive_indisponible`) et journalise l'incident sans ouvrir le paiement.

### 3. Règlement — Ancien étudiant puis Financier

Pour un duplicata de diplôme, le tarif actuel est de **2 000 MRU**. Le serveur lit le
tarif configuré (`TARIFS_DEMANDE_MRU`) et ne fait pas confiance à un montant envoyé
par le navigateur.

Pour un règlement déclaré manuellement, l'étudiant appelle
`POST /api/paiements/` avec la demande, le mode de paiement et la référence du reçu,
par exemple `REC-5521`. Le paiement est créé en `en_attente` et le Financier est
notifié. L'interface affiche le tarif serveur et ne soumet pas de montant client.

Le Financier contrôle le montant officiel et la référence du reçu puis confirme par
`POST /api/paiements/{id}/confirmer/`. Une personne ne peut pas confirmer son propre
paiement. Après confirmation, le paiement passe à `valide` et l'étudiant ainsi que la
Scolarité sont notifiés. Un paiement validé est nécessaire pour démarrer la validation
de Direction :
`POST /api/demandes-duplicata/{id}/demarrer-validation/`.

Les demandes de paiement ne peuvent pas être dupliquées. Un paiement manuel exige un
reçu non vide et unique. Les paiements Bankily ne peuvent pas être confirmés ou
refusés manuellement par le Financier : ils suivent le retour du fournisseur.

#### Paiement Bankily déjà intégré

Le parcours Bankily existant comprend :

- `POST /api/paiements/initier-en-ligne/` pour initier le paiement au tarif serveur;
- `GET /api/paiements/{id}/statut/` pour consulter son état;
- `POST /api/paiements/webhook/bankily/` pour traiter le retour fournisseur, avec
  vérification HMAC, montant attendu, idempotence, journalisation et notifications;
- `POST /api/paiements/{id}/simuler-sandbox/`, disponible uniquement en mode
  `sandbox_simule`.

La simulation et les tests automatisés ne constituent pas une activation réelle de
Bankily en production : les identifiants, secrets, contrat et paramètres réseau du
fournisseur doivent être fournis et configurés avant un déploiement réel.

### 4. Décision et signature — Direction

Après confirmation du paiement, la demande passe à `en_validation` et la Direction
est notifiée. Elle peut accepter avec
`POST /api/demandes-duplicata/{id}/accepter/`. L'API refuse l'acceptation si le
statut n'est pas `en_validation`, si le paiement n'est pas validé ou si l'original
n'est plus dans une archive admissible.

Après acceptation, la Scolarité génère le document officiel via
`POST /api/documents-generes/` avec le numéro officiel et le fichier PDF. La création
est limitée à une demande acceptée ayant un paiement valide et un original toujours
admissible. Un code QR UUID unique est généré; la Direction reçoit une notification
pour signature.

La Direction signe via `POST /api/documents-generes/{id}/signer/`. L'opération exige
la permission `documents.signer` **et** le rôle `direction`; un compte
`administrateur` technique est explicitement exclu. Elle revalide le statut accepté,
le paiement, l'archive et la présence du fichier. La Scolarité et l'étudiant sont
notifiés après signature.

**Limite importante :** la signature actuellement implémentée est une validation
interne enregistrée (`signe=true`, `signe_par` et audit). Elle n'applique pas de
signature cryptographique au PDF, de certificat PKI ou de signature électronique
légale. Le QR permet de vérifier l'état enregistré et le numéro officiel, pas
l'intégrité cryptographique du contenu PDF.

### 5. Livraison et téléchargement — Scolarité puis Ancien étudiant

La Scolarité livre avec `POST /api/demandes-duplicata/{id}/livrer/`. La demande doit
être acceptée; le document généré doit être signé et disposer d'un fichier; le paiement
et l'archive doivent toujours être valides. La demande passe alors à `livree` et
l'étudiant reçoit une notification.

L'étudiant peut télécharger le document livré avec
`GET /api/documents-generes/{document_id}/telecharger/` ou le consulter en aperçu
avec `GET /api/documents-generes/{document_id}/consulter/`. Le backend
(`DocumentGenereViewSet._reponse_pdf` et `backend/apps/workflow/services/pdf_officiel.py`)
vérifie l'intégrité du flux PDF (`%PDF-` et `%%EOF`) et génère automatiquement un
PDF 1.4 officiel complet si le fichier stocké est un gabarit incomplet, évitant
l'erreur « Échec de chargement du document PDF. ». Le code QR peut être vérifié
publiquement avec `GET /api/verification/{code_qr}/`; la réponse ne divulgue pas
l'identité ni les données personnelles du demandeur.

## Rôles, permissions et notifications

| Acteur | Permissions principales | Actions |
|---|---|---|
| Ancien étudiant | `demandes.creer`, `demandes.suivre`, `documents_livres.telecharger` | Créer, joindre des pièces, soumettre, déclarer un paiement et télécharger un document livré |
| Scolarité | `duplicata.verifier`, `documents.generer` | Vérifier les pièces, retrouver/rattacher l'original, demander paiement, rejeter avec motif, générer et livrer |
| Financier | `paiements.verifier` | Contrôler et confirmer/refuser les paiements manuels; démarrer la validation après règlement |
| Direction | `demandes.valider`, `documents.signer` | Accepter/rejeter et signer les documents générés |

Les événements métier créent des notifications applicatives pour les acteurs
concernés : soumission, vérification, pièces complètes, paiement demandé, paiement
soumis/confirmé/refusé, demande à valider, acceptation, document à signer, signature
et livraison. Les opérations sensibles sont également journalisées. Ces notifications
sont celles du système; ce document ne garantit pas un envoi par courriel ou SMS.

## Vérifications et tests

Les scénarios backend couvrent notamment les pièces obligatoires, l'archive Lot 2
valide/invalide, le blocage avant paiement (pour duplicata et autres types de demandes),
le tarif officiel, les permissions de paiement, les notifications, l'acceptation sans
paiement, l'exclusion des non-Directions à la signature, Bankily et le parcours complet
jusqu'au QR et au téléchargement PDF valide.

Résultats vérifiés dans cette implémentation :

- `python backend\manage.py test apps.workflow --noinput` : **19 tests réussis**.
- `npm --prefix frontend test -- --watch=false` : **14 fichiers, 39 tests réussis**.
- `npm --prefix frontend run build` : **réussi**.

Le build signale des avertissements existants de budget de bundle/styles et un
`DatePipe` inutilisé dans l'espace Financier; ils n'empêchent pas la compilation.

## Fichiers principaux

- API, transitions et règles serveur : `backend/apps/workflow/views.py`
- Génération/validation PDF officiel : `backend/apps/workflow/services/pdf_officiel.py`
- Modèles de demandes, paiements et documents générés : `backend/apps/workflow/models.py`
- Sérialisation et validation des paiements : `backend/apps/workflow/serializers.py`
- Tests d'API et de flux complet : `backend/apps/workflow/tests.py`
- Écrans Ancien étudiant / Scolarité / Financier / Direction :
  `frontend/src/app/features/workflow/`,
  `frontend/src/app/features/scolarite/`,
  `frontend/src/app/features/financier/`,
  `frontend/src/app/features/direction/`
- Parcours historique : [`parcours_demande.md`](./parcours_demande.md)
