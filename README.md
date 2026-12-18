# GED ENG

Application de gestion électronique des documents de l'École Nationale de Gestion.
Ce dépôt contient une API Django REST et un client Angular.

## Profils et règles d'accès mis en place

L'authentification est basée sur les rôles (RBAC) : les permissions sont attachées à
des rôles, puis les rôles aux comptes. Les permissions ne sont pas attribuées directement
aux utilisateurs. La migration `accounts.0004_profils_et_permissions_initiaux` crée ou
complète le catalogue des 10 rôles correspondant à `Utilisateur.type_utilisateur` et
les 3 rôles facultatifs. Les comptes existants et les inscriptions obtiennent le rôle
correspondant à leur type; un administrateur peut ensuite attribuer d'autres rôles.
Le Django Admin masque les permissions individuelles et les groupes Django; il affiche
les rôles en lecture seule. Les changements RBAC passent par l'API/écran dédiés.

| Profil | Droits configurés |
| --- | --- |
| Administrateur | Gestion centralisée des comptes, rôles et permissions; accès global au catalogue des permissions et aux entités, y compris les opérations métier sensibles. |
| Auditeur | Consultation et export CSV du journal d'audit; aucune écriture dans les comptes ou le journal. |
| Direction | Validation des demandes et éliminations, signature des documents officiels, tableau de bord. Aucun droit de numérisation. |
| Archiviste | Classement, règles de conservation, emplacements papier et établissement des bordereaux d'élimination. |
| Opérateur de numérisation | Création des lots, import, métadonnées et correction OCR. Aucun droit de suppression ou de contrôle qualité. |
| Contrôleur qualité | Contrôle, validation et rejet des lots; pas de droit de numérisation. |
| Agent de scolarité | Consultation des dossiers étudiants, vérification des duplicata et génération de documents officiels. |
| Agent financier | Vérification des paiements et consultation des documents financiers. |
| Ancien étudiant | Demandes, suivi et téléchargement de ses documents livrés; pas d'accès aux archives générales. |
| Utilisateur externe | Vérification publique d'authenticité par code QR uniquement; aucun accès aux archives. |
| Agent RH (facultatif) | Consultation et gestion des dossiers du personnel. |
| Enseignant (facultatif) | Consultation des procès-verbaux de notes. |
| Visiteur en lecture seule (facultatif) | Consultation des seuls documents publics. |
                                             
Les trois rôles facultatifs ne sont pas ajoutés à `Utilisateur.type_utilisateur` : ils
restent des rôles RBAC, comme prévu par le schéma à 25 tables. Les permissions initiales
sont définies par la migration; l'administration peut les faire évoluer dans l'écran
« Rôles & permissions ». Les rôles système ne peuvent pas être renommés ni supprimés.
Les sections Supervision système, Registre des sauvegardes et Paramètres système sont
accessibles depuis trois liens dédiés de l’espace Administrateur. La migration
`accounts.0012_fusion_roles_administratifs` transfère les comptes, permissions et
restrictions documentaires vers Administrateur; son instantané technique rend le retour
arrière réversible.
La validation des affectations interdit de cumuler les tâches de numérisation et de
contrôle qualité, d'établissement et validation d'élimination, ainsi que l'administration
technique avec la signature et la validation d'élimination.

La portée des droits est affinée par rôle : `TypeDocument.roles_autorises` est utilisé
pour restreindre les types, et `Dossier.roles_autorises` permet les restrictions sur un
dossier et ses parents. Une liste vide n'ajoute pas de restriction à ce niveau. Le helper
`Utilisateur.a_acces_document()` exige aussi la permission métier; les comptes anciens
étudiants et externes ne peuvent pas l'utiliser pour ouvrir les archives. Chaque accès
aux écrans/API sensibles existants, ainsi que l'export et la vérification QR, est tracé.

L'audit est disponible aux profils administrateur et auditeur; l'API est en lecture seule
et l'export CSV respecte les filtres de recherche. La route publique
`GET /api/verification/{code_qr}/` ne retourne que l'état d'authenticité, le numéro
officiel, la date de génération et l'état de signature, sans information sur le demandeur.
Les guards Angular et la navigation masquent également les écrans sans permission, mais
les permissions du backend restent la protection effective.

L'administrateur dispose du catalogue complet des permissions et peut les attribuer aux
rôles et comptes avant leur utilisation. Les utilisateurs `is_staff` sans permission GED
effective ne bénéficient d'aucun accès implicite; seuls les superutilisateurs conservent
le contournement technique réservé par Django. Les contrôles de séparation métier restent
actifs pour les rôles ordinaires.

Les notifications internes sont générées après validation transactionnelle des actions
auditées. Les événements de document et de lot notifient les rôles concernés lors des
transmissions, décisions qualité et archivages; les changements de rôles et permissions
notifient les comptes affectés. Les notifications ne sont pas émises pour une transaction
annulée, et chaque compte ne peut consulter que ses propres notifications.

## Harmonisation des tableaux

Les 15 tableaux actuels suivent une convention commune : en-têtes traduits en français,
arabe et anglais, libellés complets (référence, date de dépôt/création, statut, actions),
`scope="col"` pour l'accessibilité et le style partagé `.data-table`.
L'inventaire inclut les écrans existants de Direction, Scolarité et Financier; aucune
nouvelle fonctionnalité métier du Lot 3 n'est ajoutée par cette harmonisation.

| Espace | Nombre | Données principales |
| --- | ---: | --- |
| Documents | 2 | Documents et types de documents |
| Utilisateurs | 1 | Comptes, profil, état et actions |
| Audit | 1 | Événements, acteur, entité, adresse IP et date |
| Scolarité | 3 | Demandes, documents officiels générés et documents récents |
| Direction | 3 | Demandes à valider, documents à signer et documents récents |
| Financier | 2 | Paiements à vérifier et historique des paiements |
| Ressources humaines | 2 | Dossiers du personnel et documents RH |
| Enseignant | 1 | Documents pédagogiques |

Pour tout nouveau tableau, utiliser la classe `data-table`, des en-têtes explicites et
localisés, un `scope="col"` par colonne et des libellés de date adaptés à la donnée
affichée. Conserver les colonnes propres au métier, mais ne pas utiliser de titre vide,
de symbole seul ou d'abréviation ambiguë.

Validation de ces améliorations :

- `manage.py test apps.accounts apps.core apps.documents apps.digitization apps.workflow` :
  103 tests réussis.
- `npm test -- --watch=false` : 28 tests réussis.
- `npm run build` : réussi; les avertissements de budget Angular et `DatePipe` inutilisé
  restent non bloquants.
- `manage.py makemigrations --check --dry-run` : aucune migration manquante.

## Avancement

| API | État |
| --- | --- |
| Authentification | Implémentée : JWT, profil, changement/réinitialisation de mot de passe, inscription externe contrôlée. |
| Utilisateurs | Implémentée : CRUD administratif sans suppression définitive, recherche, filtres et pagination. |
| Rôles et permissions | Implémentée : gestion administrative des rôles et du catalogue de permissions. |
| Anciens étudiants | Implémentée : demande d'inscription en attente et profil personnel protégé. |
| Journal d'audit | Implémentée : consultation paginée en lecture seule pour administrateur/auditeur et export CSV. |
| Documents et numérisation | API et écrans de gestion des documents, dossiers, types, lots et opérations de numérisation. |
| Demandes et workflow | Dépôt et suivi des demandes, pièces justificatives, étapes, transitions, paiements déclaratifs et génération de documents. |
| Conservation | Règles de conservation, emplacements physiques et bordereaux d'élimination avec validation distincte. |
| Core | Notifications personnelles et registre des sauvegardes. |

Les écrans métier sont accessibles selon les permissions des utilisateurs. Les paiements
restent déclaratifs (aucun prestataire de paiement n'est configuré). La signature
électronique et les opérations réelles de sauvegarde/restauration retournent explicitement
`501 Not Implemented` tant qu'un fournisseur n'a pas été choisi; aucune opération fictive
n'est enregistrée.

## Architecture

- `backend/apps/accounts/` : modèle de compte, rôles, permissions, audit et endpoints
  d'authentification, de gestion des comptes, des anciens étudiants et de l'audit.
- `backend/config/` : configuration Django, base de données, middleware et routes.
- `frontend/src/app/core/` : services HTTP, modèles, interceptor, guards et layout.
- `frontend/src/app/features/auth/` : écrans de connexion, inscription et réinitialisation.
- `frontend/src/app/features/profil/` : consultation et modification du compte personnel.

- `backend/apps/{core,documents,digitization,conservation,workflow}/` : APIs métier,
  permissions et validations associées.
- `frontend/src/app/features/{documents,conservation,workflow,core}/` : écrans métier
  reliés aux APIs.

## Dépendances déclarées

- Backend : Django 5.2.19, Django REST Framework 3.18.3, SimpleJWT 5.5.1,
  drf-spectacular 0.30.0 et django-filter 26.2 (`backend/requirements/base.txt`).
- Frontend : Angular 21.2, TypeScript 5.9, RxJS 7.8 et Vitest 4
  (`frontend/package.json` et `frontend/package-lock.json`).

## Configuration et lancement

### Comptes de démonstration

Sur une base PostgreSQL locale/de développement uniquement, avec `DEBUG=True`, appliquer
les migrations puis lancer depuis `backend` :

```powershell
python manage.py migrate
python manage.py seed_demo_users --confirm
```

La commande crée 13 comptes actifs (les 10 types principaux et 3 rôles facultatifs),
avec des rôles dédiés et un profil étudiant de démonstration. Elle affiche les 13
identifiants et génère un mot de passe aléatoire commun; ce mot de passe n'est pas
conservé dans le dépôt. Une nouvelle exécution réinitialise ces comptes et génère un
nouveau mot de passe. Ne jamais utiliser ces comptes sur une base de production.

### Backend

1. Depuis `backend`, créer un environnement virtuel et installer les dépendances :

   ```powershell
   python -m venv venv
   .\venv\Scripts\Activate.ps1
   pip install -r requirements\base.txt
   Copy-Item .env.example .env
   ```

2. Renseigner dans `.env` la clé Django, les paramètres PostgreSQL et les hôtes autorisés.
   Le backend est configuré pour PostgreSQL.
3. L'exemple `.env.example` active Gmail SMTP (`smtp.gmail.com`, port `587`, TLS).
   Dans `.env`, remplacer `EMAIL_HOST_USER` et `DEFAULT_FROM_EMAIL` par l'adresse
   Gmail d'envoi et `EMAIL_HOST_PASSWORD` par son mot de passe d'application Google
   (validation en deux étapes requise; ne pas utiliser le mot de passe habituel du
   compte). Pour afficher les e-mails dans le terminal en développement, remplacer
   `EMAIL_BACKEND` par `django.core.mail.backends.console.EmailBackend`. Un changement
   de `.env` exige le redémarrage du backend. Le fichier `.env` contient des secrets :
   ne pas le versionner.

   Après configuration, ce test envoie un courriel à l'adresse SMTP configurée et
   retourne `1` si le serveur accepte le message :

   ```powershell
   python manage.py shell -c "from django.conf import settings; from django.core.mail import send_mail; print(send_mail('Test GED ENG', 'Test de configuration SMTP.', settings.DEFAULT_FROM_EMAIL, [settings.EMAIL_HOST_USER]))"
   ```

   `1` confirme l'acceptation par SMTP, pas la livraison en boîte de réception.
   Vérifier aussi les courriers indésirables et les journaux Django. La demande de
   réinitialisation retourne volontairement la même réponse même si l'envoi échoue,
   afin de ne pas révéler si une adresse possède un compte; les erreurs SMTP sont
   consignées côté serveur.
4. Appliquer les migrations et démarrer :

   ```powershell
   python manage.py migrate
   python manage.py runserver
   ```

### Frontend

Depuis `frontend` :

```powershell
npm ci
npm start
```

Le serveur Angular écoute sur `http://localhost:4200` et utilise `proxy.conf.json`
pour transmettre `/api` à Django sur `http://127.0.0.1:8000`.

## API Authentification

Les routes sont préfixées par `/api`. Les routes protégées exigent un jeton d'accès
JWT dans l'en-tête `Authorization: Bearer <access>`.

| Méthode | Endpoint | Accès | Résultat |
| --- | --- | --- | --- |
| POST | `/api/auth/register/` | Public | 202 ; crée un compte externe inactif, à valider par l'administration |
| POST | `/api/auth/login/` | Public | Jetons `access` et `refresh`, profil utilisateur |
| POST | `/api/auth/refresh/` | Public avec refresh valide | Nouveau jeton d'accès |
| POST | `/api/auth/logout/` | Authentifié | 204 ; invalide uniquement le refresh appartenant à ce compte |
| GET | `/api/auth/me/` | Authentifié | Profil, rôles, permissions et profil étudiant éventuel |
| PATCH | `/api/auth/me/` | Authentifié | Modifie prénom, nom, téléphone ou langue (`fr`/`ar`/`en`) |
| POST | `/api/auth/change-password/` | Authentifié | 204 ; vérifie l'ancien et valide le nouveau mot de passe |
| POST | `/api/auth/password-reset/` | Public | Réponse générique 200 ; envoie un lien si le compte actif existe |
| POST | `/api/auth/password-reset/confirm/` | Public | 204 si le lien est valide ; 400 pour lien invalide/expiré ou mot de passe rejeté |

L'inscription reçoit `username`, `email`, `first_name`, `last_name` et `password`.
Elle attribue le rôle de base « Utilisateur externe », sans permission d'accès aux archives,
et ne crée pas de session ; un administrateur doit activer
le compte via Django Admin avant sa première connexion. Les inscriptions sont limitées
à 5 par heure et par adresse IP. L'inscription n'envoie pas de courriel de vérification.

La demande de réinitialisation reçoit `{ "email": "..." }`. La confirmation reçoit
`{ "uid": "...", "token": "...", "nouveau_mot_de_passe": "..." }`. Les réponses de
demande restent identiques pour les adresses inconnues afin de limiter l'énumération.
La demande est limitée à 5 par heure et par adresse IP ; la connexion à 20 par minute.

L'authentification s'appuie sur SimpleJWT : jeton d'accès de 30 minutes et refresh d'un
jour. Le lien de réinitialisation utilise le générateur signé de Django et expire après
`PASSWORD_RESET_TIMEOUT` (valeur par défaut : 3600 secondes). Il devient inutilisable
après changement de mot de passe ; les refresh tokens du compte sont révoqués lors d'une
réinitialisation ou d'un changement de mot de passe.
La durée n'est pas prolongée implicitement.

## API Utilisateurs

Toutes les routes ci-dessous exigent la permission `utilisateurs.gerer`; les
superutilisateurs restent compatibles.
La liste est paginée (20 résultats par défaut) et accepte `search`, `type_utilisateur`,
`is_active` et les paramètres d'ordre exposés par l'API.

| Méthode | Endpoint | Résultat |
| --- | --- | --- |
| GET | `/api/utilisateurs/` | Liste filtrable et paginée |
| POST | `/api/utilisateurs/` | Crée un compte ; inactif par défaut et sans privilège administrateur |
| GET | `/api/utilisateurs/{id}/` | Consulte un compte et, pour un alumni, son parcours déclaré |
| PATCH / PUT | `/api/utilisateurs/{id}/` | Modifie un compte, ses rôles ou son état actif |
| DELETE | `/api/utilisateurs/{id}/` | Désactive le compte sans effacer son historique |
| GET | `/api/utilisateurs/roles/` | Rôles disponibles pour l'affectation |

La suppression est réversible : `DELETE` désactive le compte et conserve son historique.
Un administrateur peut le réactiver avec `PATCH`; l'auto-désactivation est interdite.
Le mot de passe peut être défini à la création ou remplacé par un administrateur ; il
n'est jamais renvoyé dans les réponses.

## API Rôles et permissions

La gestion des rôles et permissions exige les permissions GED correspondantes
(`roles.gerer` et `permissions.gerer`). Les superutilisateurs restent compatibles;
`is_staff` seul n'accorde pas de permission métier.
Les listes sont paginées (100 résultats par défaut, `page_size` plafonné à 200),
recherchables et triables. Un rôle retourne ses permissions associées et accepte
`permission_ids` en écriture.

| Méthode | Endpoint | Résultat |
| --- | --- | --- |
| GET / POST | `/api/roles/` | Liste des rôles / crée un rôle |
| GET / PATCH / PUT / DELETE | `/api/roles/{id}/` | Consulte, modifie ou supprime un rôle |
| GET / POST | `/api/permissions/` | Liste du catalogue / crée une permission |
| GET / PATCH / PUT / DELETE | `/api/permissions/{id}/` | Consulte, modifie ou supprime une permission |

Les créations, modifications et suppressions sont inscrites au journal d'audit.

## API Anciens étudiants

| Méthode | Endpoint | Accès et résultat |
| --- | --- | --- |
| POST | `/api/anciens-etudiants/inscription/` | Public, limité en débit ; crée un compte inactif et son profil étudiant |
| GET | `/api/anciens-etudiants/me/` | Authentifié ; consulte son propre profil étudiant |
| PATCH | `/api/anciens-etudiants/me/` | Authentifié ; met à jour son propre profil étudiant |

La demande exige les informations de compte et de parcours (matricule, CNI, date de
naissance, année de promotion et filière). Elle ne crée pas de session ; l'activation
reste réservée à l'administration. Un utilisateur sans profil étudiant ne peut pas
consulter ou modifier ce dernier.

## API Journal d'audit

| Méthode | Endpoint | Accès et résultat |
| --- | --- | --- |
| GET | `/api/journal-audit/` | Administrateur ou auditeur ; liste paginée, triable et filtrable |
| GET | `/api/journal-audit/{id}/` | Administrateur ou auditeur ; détail en lecture seule |
| GET | `/api/journal-audit/export/` | Administrateur ou auditeur avec `audit.exporter` ; export CSV filtré |

Filtres disponibles : `action`, `entite_cible`, `utilisateur`, `depuis`, `jusqua`.
La recherche textuelle porte sur l'identifiant utilisateur, l'entité et l'adresse IP.
Les opérations de création, modification et suppression ne sont pas exposées.

## Vérification publique

| Méthode | Endpoint | Accès et résultat |
| --- | --- | --- |
| GET | `/api/verification/{code_qr}/` | Public ; vérifie le document officiel sans révéler l'identité ni les archives |

## OpenAPI / Swagger

Une fois le backend démarré :

- Schéma OpenAPI : `http://localhost:8000/api/schema/`
- Swagger UI : `http://localhost:8000/api/docs/`

Les opérations d'authentification sont regroupées sous le tag « Authentification ».
Les API de gestion, d'anciens étudiants et d'audit ont leurs tags OpenAPI dédiés.

## Interface

Le frontend comprend les écrans de connexion, inscription, réinitialisation et profil,
les interfaces d'administration, les documents et la numérisation, les demandes et leur
workflow, la conservation et le registre des sauvegardes. La cloche affiche les
notifications de session et les notifications personnelles du serveur. L'interface est
disponible en français, arabe et anglais.

## Vérification

- `manage.py check` : réussi.
- `manage.py makemigrations --check --dry-run` : aucune migration manquante.
- Tests Django ciblés (`conservation`, `workflow`, `core`) sur SQLite de test : 8 réussis.
- `npm test -- --watch=false` : 12 tests frontend réussis.
- `npm run build` : réussi; Angular signale des avertissements de budget SCSS sur certains écrans.

Le SMTP Gmail réel, les prestataires externes et le parcours navigateur complet ne sont pas
validés. La configuration Gmail est documentée plus haut; aucun secret n'est inclus dans
le dépôt. Les tests doivent être lancés sur une base de test, jamais contre la production.

## Lot 2 — Gestion opérationnelle des documents et archivage

L'implémentation suit l'ordre Opérateur → Contrôleur qualité → Archiviste. Les trois
espaces sont implémentés et validés, avec un test d'intégration de bout en bout.

| Espace | Responsabilités et permissions |
| --- | --- |
| Opérateur (`ged-demo-operateur`, rôle `operateur`) | Créer et indexer les documents, gérer les métadonnées et versions pendant l'indexation, importer dans ses propres lots avec un type de document visible, et corriger l'OCR. Pas de validation, d'archivage, de suppression ou de téléchargement de version. |
| Contrôleur qualité (`ged-demo-controleur`, rôle `controleur`) | Consulter les documents et lots soumis, valider ou rejeter les fiches hors lot avec un motif, contrôler les lots, demander une reprise ou rejeter; pas de création, de modification d'indexation ni d'archivage. |
| Archiviste (`ged-demo-archiviste`, rôle `archiviste`) | Consulter les documents validés/archivés, télécharger les versions nécessaires au classement, archiver les fiches validées hors lot ou les lots validés, gérer les dossiers de classement, les règles de conservation, les emplacements et les bordereaux d'élimination. Pas de création ou modification d'indexation, de validation qualité ni de gestion des types de documents. |

L'API interdit à l'Opérateur de modifier une fiche, une version ou l'OCR après sa
transmission au contrôle. La transmission d'une fiche exige une version de fichier; les
décisions et changements de statut sont journalisés. L'espace de numérisation ne liste
et ne permet de traiter que les lots dont l'utilisateur est l'opérateur. Le type choisi
à l'import est vérifié côté serveur contre les types autorisés au rôle.

Le Contrôleur qualité ne peut pas contrôler un lot qu'il a lui-même créé. Les décisions
sur les lots synchronisent le statut de leurs documents et conservent l'historique des
contrôles, y compris après une demande de reprise. La permission `document.valider` est
réservée au contrôle qualité; l'archivage direct ou par lot exige `documents.classer`.
L'Archiviste ne voit que les documents validés et leur historique d'archivage/conservation.
L'archivage d'un lot est refusé si le lot est vide ou si un document n'est pas validé;
chaque document archivé et le lot lui-même sont inscrits au journal d'audit.

Validation de la phase Opérateur :

- `manage.py test apps.documents apps.digitization` : 16 tests réussis.
- `npm test -- --watch=false` : 28 tests réussis.
- `npm run build` : réussi; seuls les avertissements de budget Angular et l'import
  `DatePipe` inutilisé préexistants sont signalés.

Validation de la phase Contrôleur qualité :

- `manage.py test apps.documents apps.digitization apps.accounts` : 78 tests réussis.
- `npm test -- --watch=false` : 28 tests réussis.
- `npm run build` : réussi; avertissements Angular préexistants de budgets et de
  `DatePipe` inutilisé.
- `manage.py makemigrations --check --dry-run` : aucune migration manquante.

Validation de la phase Archiviste et intégration du Lot 2 :

- `manage.py test apps.documents apps.digitization apps.accounts` : 82 tests réussis,
  dont le parcours Opérateur → Contrôleur qualité → Archiviste et les refus d'accès.
- `npm test -- --watch=false` : 28 tests réussis.
- `npm run build` : réussi; seuls les avertissements Angular préexistants de budgets
  et de `DatePipe` inutilisé sont signalés.
- `manage.py makemigrations --check --dry-run` : aucune migration manquante.

## Améliorations récentes des interfaces et intégration paiement

- **Navigation & Layout commun** :
  - Ajout d'un fil d'Ariane dynamique (`BreadcrumbComponent` dans `frontend/src/app/shared/breadcrumb/breadcrumb.component.ts`) intégré dans `ShellComponent`.
  - Amélioration de la responsivité du footer sur desktop, tablette et mobile (`shell.component.scss`).
- **Espace Administrateur (`/systeme`)** :
  - Accès direct aux sections Sauvegardes, Supervision et Paramètres système, avec affichage contrôlé par permissions.
- **Auditeur (`/audit`)** et **Tableau de bord (`/accueil`)** :
  - Correction de la responsivité des menus déroulants *Type d'action* (`audit.component.scss`) et *Période de référence* (`accueil.component.scss`).
- **Espace Direction (`/direction`) & Workflow (`/demandes`)** :
  - Contraste amélioré en mode sombre sur les cartes *Actions rapides* (texte noir sur fond blanc).
  - Harmonisation des libellés de statut des documents via `StatutDocumentPipe` (suppression des underscores `_`, ex. `en_controle` → `En contrôle`).
  - Limitation des rôles autorisés dans le workflow des demandes (`scolarite`, `financier`, `direction`) côté Backend (`EtapeWorkflowCreateSerializer`) et Frontend (`DemandesComponent`).
  - Centrage du bouton *Ajouter une étape* et notification ciblée selon l'espace concerné par l'étape ajoutée.
- **Espace Scolarité (`/scolarite`)** :
  - Contraste amélioré dans *Actions rapides* et *Génération des documents officiels* (texte noir sur fond blanc).
  - Implémentation complète de la génération de documents officiels (attestations, duplicata, relevés de notes), de la délivrance (`livrer`) et de la vérification d'authenticité par QR code (`/api/verification/<code_qr>/`).
- **Paiement en ligne** :
  - Étude comparative des fournisseurs mauritaniens et guide complet d'intégration Bankily (BPM) documentés dans [`paiement_integre.md`](./paiement_integre.md).

## Remplacer le paiement simulé (mock) par un fournisseur réel

L'architecture de paiement repose sur le contrat `FournisseurPaiement` (`backend/apps/workflow/payments/base.py`) et l'implémentation par défaut `MockPaymentProvider` (`backend/apps/workflow/payments/mock.py`).

Pour brancher un fournisseur réel sans modifier les vues ni le frontend :
1. Créer une nouvelle classe dans `backend/apps/workflow/payments/` implémentant `initier(demande, mode) -> ResultatInitiation` et `verifier(paiement) -> bool`.
2. Enregistrer cette classe dans le dictionnaire `FOURNISSEURS_PAIEMENT` de `backend/apps/workflow/payments/__init__.py` (ex. `"mon_fournisseur": MonFournisseurProvider`).
3. Dans `.env`, définir `PAYMENT_PROVIDER=mon_fournisseur` et `PAYMENT_MOCK_ENABLED=False` (désactive automatiquement les endpoints de simulation en `404`).
