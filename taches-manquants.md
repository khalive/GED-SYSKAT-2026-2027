# Bordereau des fonctionnalités restantes — GED ENG

**Mise à jour : 21 novembre 2026**

<!-- Ce document est un **backlog fonctionnel**, pas un bordereau d’élimination d’archives. -->
Il inventorie les travaux à terminer pour les **14 écrans authentifiés** actuellement
déclarés dans les routes Angular. La fiche d’un document (`/documents/:id`) est incluse
dans l’écran Documents. Les écrans publics d’authentification et les fonctions
transversales sont listés séparément à la fin.

Les éléments « En place » résument l’état constaté dans le code; les cases à cocher
correspondent aux travaux restant à décider, implémenter ou valider.

**Priorités :** P0 = bloque une opération réelle ou la mise en service; P1 = achèvement
fonctionnel; P2 = amélioration d’usage.

## Les 14 interfaces utilisateur

### 1. Accueil — `/accueil`

**En place :** salutation, profil, langue, nombre de rôles et permissions.

- [x] **P1** Ajouter une API de tableau de bord alimentée par les données métier. Le
  droit `tableau_bord.consulter` existe, mais l’accueil n’affiche pas de statistiques .
  opérationnelles.
- [x] **P1** Afficher selon les permissions les indicateurs utiles : documents par
  statut, lots à traiter, demandes en attente, bordereaux à valider et tâches en échec.
- [x] **P1** Ajouter les actions prioritaires et liens rapides filtrés par rôle, sans
  exposer de données que l’utilisateur n’est pas autorisé à consulter.
- [x] **P2** Ajouter une période de référence, l’actualisation, les états vides/erreur
  et une vue adaptée aux petits écrans.

### 2. Mon profil — `/profil`

**En place :** modification du prénom, du nom, du téléphone et de la langue; changement
du mot de passe.

- [x] **P1** Permettre le changement d’adresse e-mail avec confirmation de la nouvelle
  adresse et procédure de retour en arrière en cas d’échec.
- [x] **P2** Afficher les informations de sécurité du compte et proposer la révocation
  des sessions/appareils, si cette fonction est retenue pour le projet.
- [x] **P2** Compléter la validation et les messages d’aide sur les coordonnées, avec
  tests des erreurs de validation du backend.

### 3. Aide — `/aide`

**En place :** guide statique, quelques FAQ et liens internes.

- [ ] **P1** Rédiger les instructions pas-à-pas des parcours réellement disponibles :
  documents, classement, numérisation, demandes, conservation, sauvegardes et comptes.
- [ ] **P1** Remplacer le lien « contact » qui renvoie actuellement au profil par un
  contact réel : formulaire/ticket avec suivi, ou adresse institutionnelle confirmée.
- [ ] **P2** Ajouter la recherche dans l’aide, des FAQ plus complètes et des liens
  contextuels vers les écrans et actions concernés.
- [ ] **P2** Vérifier que les procédures sont maintenues dans les trois langues de
  l’interface et qu’elles reflètent les fonctions réellement disponibles.

### 4. Utilisateurs — `/utilisateurs`
rtre
**En place :** liste paginée avec recherche, création, modification, affectation de
rôles et activation/désactivation.

- [ ] **P1** Ajouter à l’interface les filtres par type, état actif/inactif et rôle;
  l’API de gestion expose déjà plusieurs de ces critères.
- [ ] **P1** Présenter les inscriptions en attente dans une file de vérification avec
  actions explicites d’approbation/refus, motif et notification du demandeur.
- [ ] **P1** Distinguer une inscription à examiner d’un compte simplement désactivé,
  afin d’éviter d’activer un compte sans contrôle des informations requises.
- [ ] **P2** Ajouter, selon les règles de l’école, la réinvitation/réinitialisation
  contrôlée des accès et l’export de la liste filtrée.

### 5. Rôles et permissions — `/roles`

**En place :** création, modification et suppression des rôles et permissions; affectation
des permissions à un rôle.

- [ ] **P1** Ajouter la recherche et le regroupement des permissions par ressource/action
  pour rendre le catalogue exploitable à mesure qu’il grandit.
- [ ] **P1** Avant d’enregistrer ou supprimer une permission, présenter l’impact sur les
  rôles et utilisateurs concernés et expliquer les conflits refusés par le backend.
- [ ] **P1** Rendre visibles et compréhensibles les règles protégeant les rôles système
  et les rôles incompatibles; vérifier qu’elles sont testées côté API.
- [ ] **P2** Ajouter une comparaison de rôles et, si utile, la duplication contrôlée
  d’un rôle comme point de départ.

### 6. Journal d’audit — `/audit`

**En place :** consultation paginée, recherche, filtre d’action et dates, détails JSON,
export CSV protégé par permission.

- [ ] **P1** Ajouter des filtres dédiés par utilisateur, entité cible et adresse IP,
  plutôt que de dépendre uniquement de la recherche textuelle.
- [ ] **P1** Normaliser l’affichage des détails en changements avant/après lorsque la
  donnée est disponible, avec une présentation lisible des événements importants.
- [ ] **P1** Vérifier par tests que les opérations sensibles de chaque module sont
  journalisées et que l’export CSV respecte exactement les filtres appliqués.
- [ ] **P2** Définir la politique de conservation/archivage du journal et permettre
  l’investigation d’un événement lié à plusieurs opérations.

### 7. Documents et fiche documentaire — `/documents`, `/documents/:id`

**En place :** recherche et filtres, création de fiches et métadonnées, versions de
fichiers, téléchargement/aperçu, intégrité, états et correction OCR par page.

- [ ] **P1** Ajouter dans l’interface la modification des métadonnées d’une fiche et le
  déplacement d’un document déjà créé; l’API possède une opération de modification,
  mais l’écran de détail ne la propose pas.
- [ ] **P1** Permettre l’affectation du document à un lot de numérisation et à un
  emplacement physique. Le modèle/API portent ces relations, mais le formulaire de
  document ne les renseigne pas.
- [ ] **P1** Définir et implémenter le cycle d’archivage/suppression (confirmation,
  droits, traçabilité, récupération éventuelle) sans exposer de suppression irréversible
  par inadvertance.
- [ ] **P1** Vérifier que chaque téléchargement et aperçu de fichier est authentifié,
  autorisé selon le classement/rôle, journalisé et servi depuis un stockage adapté.
- [ ] **P2** Ajouter des opérations en lot et un aperçu clair des transitions de statut
  autorisées avant leur exécution.

### 8. Types de documents — `/documents/types`

**En place :** gestion des types, libellés français/arabe, confidentialité, champs de
métadonnées et caractère obligatoire.

- [ ] **P1** Remplacer la saisie des rôles autorisés sous forme de liste d’identifiants
  par une sélection lisible des rôles disponibles.
- [ ] **P1** Permettre de modifier le nom et le type d’un champ de métadonnée depuis
  l’écran; actuellement l’interface permet surtout de l’ajouter, de changer son
  caractère obligatoire ou de le supprimer.
- [ ] **P1** Prévenir l’administrateur des effets d’une modification/suppression de
  champ sur les documents existants et définir la migration des valeurs concernées.
- [ ] **P2** Ajouter un aperçu du formulaire documentaire généré et un contrôle de
  cohérence des champs avant publication du type.

### 9. Dossiers — `/documents/dossiers`

**En place :** création/modification/suppression, arborescence, consultation des
sous-dossiers et documents associés.

- [ ] **P1** Ajouter à l’éditeur les restrictions d’accès par rôle (`roles_autorises`),
  déjà prises en charge par le modèle/API.
- [ ] **P1** Compléter la navigation dans les arborescences profondes avec fil
  d’Ariane, recherche, pagination et retour au parent.
- [ ] **P1** Permettre de reclasser un document existant depuis la fiche/document ou
  le dossier, avec validation des règles d’accès héritées.
- [ ] **P2** Clarifier l’impact de la suppression d’un dossier contenant des documents
  ou des sous-dossiers et afficher la confirmation avec les éléments concernés.

### 10. Numérisation — `/numerisation`

**En place :** création et suivi de lots, transitions vers le contrôle qualité,
décisions de contrôle, création et relance de tâches OCR.

- [ ] **P0** Ajouter l’import réel des fichiers/pages dans un lot, associer les fiches
  documentaires au lot et alimenter la progression à partir des importations réelles.
  Le formulaire actuel crée un lot, mais ne permet pas de lui rattacher des documents.
- [ ] **P0** Choisir et intégrer un moteur OCR avec traitement asynchrone, prise en
  charge du français/arabe, écriture des résultats dans les pages, erreurs explicites
  et relance effective. L’API actuelle crée/relance des tâches, mais aucun moteur ne
  les exécute.
- [ ] **P1** Ajouter recherche, filtres, pagination/chargement supplémentaire et suivi
  de la file des lots, contrôles et tâches OCR.
- [ ] **P1** Enrichir le contrôle qualité avec l’accès à l’échantillon de pages/fichiers
  contrôlés et la traçabilité de la décision, plutôt que le seul taux global.
- [ ] **P2** Définir les formats, limites de taille, contrôles antivirus et règles de
  reprise des imports interrompus.

### 11. Demandes et workflow — `/demandes`

**En place :** création/suivi, dépôt et vérification de pièces, étapes, transitions,
déclaration et confirmation manuelles de paiements, génération d’un document.

- [ ] **P1** Ajouter recherche, filtres (statut, type, période), pagination et tri. Le
  composant affiche actuellement la page de résultats chargée sans parcours complet
  des demandes paginées.
- [ ] **P1** Définir les pièces obligatoires par type de demande, les règles de
  validation et les messages qui indiquent clairement les pièces manquantes.
- [ ] **P1** Permettre l’aperçu/téléchargement sécurisé des pièces et documents générés
  pour les demandeurs et agents autorisés; l’interface affiche actuellement les pièces
  et le numéro du document sans parcours complet de téléchargement.
- [ ] **P1** Ajouter l’action de refus de paiement dans l’interface, avec motif et
  notification. Une action API de refus existe, mais elle n’est pas proposée dans
  l’écran.
- [ ] **P0 — fournisseur à choisir** Intégrer un prestataire de paiement si le paiement
  en ligne est requis; aujourd’hui le montant/reçu sont déclarés manuellement et
  vérifiés par un agent financier.
- [ ] **P0 — fournisseur à choisir** Intégrer une signature électronique réelle; le
  endpoint répond actuellement `501` et ne marque aucun document comme signé.
- [ ] **P1 après signature** Ajouter le parcours de livraison et le téléchargement
  personnel du document signé; la livraison ne peut être effective avant signature et
  fichier disponibles.
- [ ] **P1** Déclencher des notifications serveur et e-mails lors des changements
  importants (soumission, pièce à corriger, paiement, décision, livraison), sans
  divulguer de données sensibles dans les notifications.

### 12. Conservation — `/conservation`

**En place :** consultation/création de règles et emplacements, création d’un bordereau,
validation distincte et exécution.

- [ ] **P1** Ajouter la modification et la suppression contrôlées des règles de
  conservation et emplacements; les APIs CRUD existent, mais l’écran permet surtout
  leur création/consultation.
- [ ] **P1** Permettre d’affecter un document à un emplacement et de déplacer son
  original papier avec historique; le lien existe dans le modèle documentaire, mais
  n’est pas géré dans ces écrans.
- [ ] **P1** Appliquer les durées des règles aux documents : calcul des échéances,
  liste des documents arrivés à échéance, alertes et proposition de sort final.
- [ ] **P1** Enrichir les bordereaux : rechercher les documents admissibles par
  référence au lieu de saisir un identifiant numérique, ajouter plusieurs lignes,
  modifier/supprimer un brouillon et filtrer les bordereaux.
- [ ] **P1** Ajouter à l’interface l’action de rejet d’un bordereau (l’API existe),
  avec motif, ainsi que l’impression/export du bordereau et de sa décision.
- [ ] **P1** Confirmer et journaliser l’exécution réelle, l’opérateur, la date et les
  documents concernés; conserver la preuve requise par la procédure de l’école.

### 13. Sauvegardes — `/systeme`

**En place :** consultation du registre; les demandes de lancement/restauration sont
refusées explicitement tant qu’aucun fournisseur n’est configuré.

- [ ] **P0 — fournisseur à choisir** Intégrer un fournisseur de sauvegarde réel et
  implémenter lancement, vérification, statut, emplacement et résultat; aucune
  sauvegarde fictive ne doit être créée.
- [ ] **P0 — fournisseur à choisir** Implémenter une restauration sécurisée avec
  confirmation, vérification du point de restauration, journalisation, contrôle
  d’intégrité et procédure de retour arrière.
- [ ] **P1** Définir fréquence, conservation, chiffrement, copie hors site, droits
  d’accès et alertes de sauvegarde échouée.
- [ ] **P1** Ajouter recherche/filtres/pagination, actualisation d’état et détails
  exploitables (durée, taille, résultat de vérification, erreurs).
- [ ] **P1** Tester une restauration complète dans un environnement isolé avant toute
  utilisation en production.

### 14. Profil étudiant — `/profil-etudiant`

**En place :** consultation et modification des informations de l’ancien étudiant
(matricule, CNI, date de naissance, promotion, filière).

- [ ] **P1** Soumettre les changements de matricule/CNI/date de naissance à une
  vérification administrative plutôt que de modifier immédiatement ces identifiants
  sensibles.
- [ ] **P1** Afficher un lien vers les demandes de l’étudiant et un état de parcours
  compréhensible (en attente, à compléter, accepté, livré).
- [ ] **P1** Ajouter l’accès aux documents personnels livrés via le parcours de
  téléchargement authentifié, sans exposer les fichiers d’autres demandeurs.
- [ ] **P2** Ajouter un historique des changements du profil et de leur validation.

## Travaux transversaux (hors des 14 écrans)

- [ ] **P0 — fournisseur à choisir** Finaliser les choix et intégrations de paiement,
  signature électronique, sauvegarde/restauration et moteur OCR. Documenter les
  variables de configuration et ne jamais versionner les secrets.
- [ ] **P1** Vérifier l’envoi SMTP Gmail réel de réinitialisation de mot de passe,
  l’arrivée en boîte (et pas seulement l’acceptation SMTP), les erreurs, les rebonds et
  les courriers indésirables.
- [ ] **P1** Émettre les notifications persistantes lors des événements métier. Les
  API de lecture/marquage existent; leur alimentation par les parcours métier reste à
  intégrer. Ajouter aussi pagination/chargement supplémentaire dans la cloche.
- [ ] **P1** Sécuriser le stockage des documents, versions et pièces justificatives :
  stockage privé de production, contrôle d’accès aux téléchargements, limites de
  fichiers, validation de contenu et protection antivirus.
- [ ] **P1** Compléter la matrice RBAC pour chaque rôle et chaque endpoint; vérifier les
  refus 401/403/404, l’isolation des dossiers/documents et l’absence de contournement
  par URL directe.
- [ ] **P1** Ajouter des tests d’intégration de bout en bout pour les parcours
  inscription/activation, demande/pièces/paiement/décision/livraison, numérisation/OCR
  et élimination, avec cas d’échec et rôles opposés.
- [ ] **P1** Valider le déploiement avec PostgreSQL, migrations, stockage média,
  variables d’environnement et journaux; réaliser un essai de reprise après incident.
- [ ] **P2** Parcourir les 14 écrans en français, arabe (RTL) et anglais : libellés,
  formulaires, navigation clavier, petits écrans, états vides, chargement et erreurs.
- [ ] **P2** Ajouter une vérification automatique des clés de traduction manquantes et
  des routes accessibles sans permission.

## Références de l’inventaire

- [Routes Angular et périmètre des écrans](frontend/src/app/app.routes.ts)
- [Routes de documents, types et dossiers](frontend/src/app/features/documents/documents.routes.ts)
- [API documents et fichiers](backend/apps/documents/urls.py)
- [API numérisation et OCR](backend/apps/digitization/urls.py)
- [API workflow et demandes](backend/apps/workflow/urls.py)
- [API conservation](backend/apps/conservation/urls.py)
- [API notifications et sauvegardes](backend/apps/core/urls.py)
