# Où se règle quoi

Les paramètres se règlent à quatre niveaux :

- **Mon compte** : ce qui ne concerne que vous, comme votre profil et vos notifications.
- **Modules** : les paramètres d'un module, sous son propre menu, comme les colonnes budgétaires ou les critères d'évaluation du portefeuille.
- **Administration** : ce qui vaut pour toute l'organisation, comme les utilisateurs, les rôles et l'authentification.
- **Installation** : ce qui vaut pour l'installation elle-même, comme l'e-mail et les tâches planifiées. Sur vos propres serveurs, le rôle Administrateur avec accès à toutes les données les règle. Sur le service cloud, c'est l'exploitant du service.

La page [Tous les paramètres](all-settings.md) de l'application mène aux mêmes pages, filtrées selon vos droits. Les tables ci-dessous donnent, pour chaque page, son chemin de menu, les réglages qu'elle porte, le droit qu'il faut pour les modifier et la page de ce manuel qui la décrit.

## Mon compte

| Page | Menu | Réglages | Droit pour les modifier | Manuel |
|---|---|---|---|---|
| **Profil** | Mon compte | Prénom · Nom · Poste · Téléphone professionnel · Téléphone portable · Langue | Toute personne connectée | [Mon compte > Profil](my-account.md#profil) |
| **Sécurité** | Mon compte | Mot de passe actuel · Nouveau mot de passe · Confirmer le nouveau mot de passe · Changer le mot de passe | Un compte avec son propre mot de passe | [Mon compte > Sécurité](my-account.md#securite) |
| **Notifications** | Mon compte | Notifications par e-mail · Notifications des tâches · Notifications du portefeuille · Notifications budgétaires · Alertes d'expiration | Toute personne connectée | [Mon compte > Notifications](my-account.md#notifications) |
| **Apparence** | Mon compte | Clair · Sombre · Système | Toute personne connectée | [Mon compte > Apparence](my-account.md#apparence) |
| **Applications connectées** | Mon compte | Applications connectées · Clés API · Déconnecter · Révoquer | MCP IA : Lecteur | [Applications connectées](connected-apps.md) |
| **Personnaliser l'accueil** |  | Ajouter une tuile · Masquer la tuile · Options de la tuile · Masquer la section | Toute personne connectée | [Mon tableau de bord > Tuiles du tableau de bord](my-dashboard.md#tuiles-du-tableau-de-bord) |

## Modules

| Page | Menu | Réglages | Droit pour les modifier | Manuel |
|---|---|---|---|---|
| **Paramètres** | Gestion budgétaire | Paramètres · Opérations | (Paramètres et opérations du budget : Administrateur ou Budget : Administrateur ou ((Budget : Lecteur ou Paramètres et opérations du budget : Lecteur) et (Sociétés : Administrateur ou Départements : Administrateur))) et l'accès à toutes les données | [Paramètres du budget](budget-operations.md) |
| **Devises** | Gestion budgétaire > Paramètres | Devise de reporting · Devise par défaut · Devises autorisées · Taux de change | Paramètres et opérations du budget : Administrateur et l'accès à toutes les données | [Devises](currencies.md) |
| **Colonnes budgétaires** | Gestion budgétaire > Paramètres | Nom · Affichée · Suit la répartition et les lignes · Par défaut | Paramètres et opérations du budget : Administrateur et l'accès à toutes les données | [Paramètres du budget > Colonnes budgétaires](budget-operations.md#colonnes-budgetaires) |
| **Méthode de ventilation par défaut** | Gestion budgétaire > Paramètres | Méthode par défaut · Périmètre des sociétés · Sociétés · Exercice | Paramètres et opérations du budget : Administrateur et l'accès à toutes les données | [Paramètres du budget > Méthode de ventilation par défaut](budget-operations.md#methode-de-ventilation-par-defaut) |
| **Geler / dégeler les données** | Gestion budgétaire > Paramètres | Colonne · Dégeler les deux · Geler les deux · Gelé | Paramètres et opérations du budget : Administrateur et l'accès à toutes les données | [Paramètres du budget > Geler / dégeler les données](budget-operations.md#geler-degeler-les-donnees) |
| **Copier les colonnes budgétaires** | Gestion budgétaire > Paramètres | Montants · Ventilations · Colonne de destination · Année de destination | Budget : Administrateur et l'accès à toutes les données | [Paramètres du budget > Copier les colonnes budgétaires](budget-operations.md#copier-les-colonnes-budgetaires) |
| **Vider une colonne budgétaire** | Gestion budgétaire > Paramètres | Colonne budgétaire · Année · Vider la colonne | Budget : Administrateur et l'accès à toutes les données | [Paramètres du budget > Vider une colonne budgétaire](budget-operations.md#reinitialiser-une-colonne-budgetaire) |
| **Geler les données de référence** | Gestion budgétaire > Paramètres | Indicateurs des sociétés · Indicateurs des départements · Sociétés · Départements | (Budget : Lecteur ou Paramètres et opérations du budget : Lecteur) et (Paramètres et opérations du budget : Administrateur ou Sociétés : Administrateur ou Départements : Administrateur) et l'accès à toutes les données | [Geler les données de référence et copier les indicateurs annuels > Geler les données de référence](master-data-operations.md#geler-les-donnees-de-reference) |
| **Copier les indicateurs annuels** | Gestion budgétaire > Paramètres | Année source · Année de destination · Indicateurs de la société · Sources de données | (Budget : Lecteur ou Paramètres et opérations du budget : Lecteur) et (Paramètres et opérations du budget : Administrateur ou Sociétés : Administrateur ou Départements : Administrateur) et l'accès à toutes les données | [Geler les données de référence et copier les indicateurs annuels > Copier les indicateurs annuels](master-data-operations.md#copier-les-indicateurs-annuels) |
| **Paramètres des contrats** | Gestion budgétaire > Contrats | Délai de décision avant la date limite de résiliation (jours) · Paramètres · Paramètres des contrats | Contrats : Administrateur et l'accès à toutes les données | [Contrats > Délai de décision](contracts.md#delai-de-decision) |
| **Paramètres de la cartographie SI** | Cartographie SI > Paramètres | Classifications et continuité · Criticité business · Criticité cyber · Confidentialité des données · Vagues de reprise · Fournisseurs cloud · Types d'hébergement · Zones d'administration · Types d'actif · Types de connexion · Domaines · Entités · Types d'adresse IP · Zones réseau · Rôles de serveur · Sous-réseaux · Familles de technologies · Méthodes d'accès · Catégories d'application · Modèles d'intégration · Modes d'authentification d'interface · Catégories de données d'interface · Formats de données d'interface · Protocoles d'interface · Types de déclenchement d'interface · Statuts du cycle de vie · Catégories d'incident | Paramètres de la cartographie SI : Administrateur | [Paramètres de la cartographie SI](it-ops-settings.md) |
| **Netbox** | Cartographie SI > Paramètres | Clusters · Site Netbox · Rôle Netbox · Plateforme Netbox · Synchroniser maintenant | Infrastructure : Administrateur | [Synchronisation Netbox](netbox.md) |
| **Critères d'évaluation** | Portefeuille > Paramètres | Les demandes obligatoires obtiennent automatiquement 100 points · Critères d'évaluation · Ajouter un critère · Pondération · Inversé | Paramètres du portefeuille : Administrateur | [Paramètres du portefeuille > Critères d'évaluation](portfolio-settings.md#criteres-devaluation) |
| **Compétences** | Portefeuille > Paramètres | Ajouter une compétence · Ajouter les valeurs par défaut · Nom de la compétence · Catégorie | Paramètres du portefeuille : Administrateur | [Paramètres du portefeuille > Compétences](portfolio-settings.md#competences) |
| **Modèles de phase** | Portefeuille > Paramètres | Ajouter un modèle · Phases · Nom du modèle · Jalon | Paramètres du portefeuille : Administrateur | [Paramètres du portefeuille > Modèles de phases](portfolio-settings.md#modeles-de-phases) |
| **Classification** | Portefeuille > Paramètres | Sources · Catégories et filières · Types de tâche | Paramètres du portefeuille : Administrateur | [Paramètres du portefeuille > Classification](portfolio-settings.md#classification) |
| **Équipes** | Portefeuille > Paramètres | Ajouter une équipe · Ajouter les valeurs par défaut · Membres · Créer une équipe | Paramètres du portefeuille : Administrateur | [Paramètres du portefeuille > Équipes](portfolio-settings.md#equipes) |
| **Types de contrat** | Portefeuille > Paramètres | Ajouter un type de contrat · Ajouter les valeurs par défaut · Contributeurs · Créer un type de contrat | Paramètres du portefeuille : Administrateur | [Paramètres du portefeuille > Types de contrat](portfolio-settings.md#types-de-contrat) |
| **Contexte partagé** | Agents IA | Profils · Description · Nom · Lignes de contexte | Des agents IA proposés par l'installation et Agents IA : Lecteur et (Agents IA : Administrateur ou Paramètres IA : Administrateur) | [Agents IA : Contexte partagé](agents-shared-context.md) |
| **Paramètres** | Agents IA > Vue d'ensemble | Objectif · Ciblage · Capacités · Sources de connaissances et web · Paramètres d'exploitation · Modèle IA | Des agents IA proposés par l'installation et Agents IA : Lecteur et (Agents IA : Administrateur ou Paramètres IA : Administrateur) | [Agents IA : Vue d'ensemble](agents-overview.md) |
| **Gérer les types** | Base de connaissances | Nom · Description · Ordre · Ne plus proposer · Par défaut | Base de connaissances : Administrateur | [Base de connaissances > Modèles et types de documents](knowledge.md#modeles-et-types-de-documents) |
| **Gérer la bibliothèque** | Base de connaissances | Nom de la bibliothèque · Propriétaire · Accès restreint | Base de connaissances : Lecteur et le droit de gérer la bibliothèque, donné sur chaque bibliothèque | [Base de connaissances > Bibliothèques](knowledge.md#bibliotheques) |

## Administration

| Page | Menu | Réglages | Droit pour les modifier | Manuel |
|---|---|---|---|---|
| **Utilisateurs** | Administration | Inviter · Importer CSV · Désactiver · Type de compte · Accès | Utilisateurs : Administrateur | [Utilisateurs](users.md) |
| **Rôles** | Administration | Nom du rôle · Description · Nouveau rôle · Dupliquer | Utilisateurs : Administrateur | [Rôles](roles.md) |
| **Accès aux données** | Administration | Personne · Nœuds · Rôles · Importer CSV | Utilisateurs : Administrateur et l'accès à toutes les données | [Accès aux données](data-access.md) |
| **Journal d'audit** | Administration | Utilisateur · Action · Table · Avant · Après | Organisation : Lecteur et l'accès à toutes les données | [Journal d'audit](audit-log.md) |
| **Facturation** (cloud seulement) | Administration | Changer de plan · Gérer le paiement · Numéro de TVA · Informations de facturation | Facturation : Lecteur et (le rôle Administrateur ou Facturation : Administrateur) | [Facturation](billing.md) |
| **Authentification** | Administration | Microsoft Entra ID · Identifiant du répertoire (tenant) · Connecter · Tester la connexion · Synchroniser maintenant · Synchronisation quotidienne · Application Microsoft Entra (installation) · ID d'application (client) (installation) | Organisation : Administrateur et Utilisateurs : Administrateur et l'accès à toutes les données | [Authentification](authentication.md) |
| **Personnalisation** | Administration | Couleurs primaires · Couleur primaire mode clair · Couleur primaire mode sombre · Téléverser le logo · Utiliser le nom de l'espace de travail · Utiliser le logo du mode clair | Organisation : Administrateur | [Personnalisation](branding.md) |
| **Données d'exemple** (cloud seulement) | Administration | Charger les données d'exemple · Tout effacer et repartir de zéro · Statut | Le rôle Administrateur | [Données d'exemple](sample-data.md) |
| **Modèles IA** | Administration > Intelligence artificielle | Modèle · Par défaut · Prix entrée / M tokens · Clé API | Paramètres IA : Administrateur | [Modèles IA](ai-models.md) |
| **Kad** | Administration > Intelligence artificielle | Modèle utilisé par Kad · Activer le chat · Activer MCP · Recherche web · Conservation des conversations (jours) · Durée de vie maximale de la clé (jours) · Clé de recherche web (installation) · Longueur maximale d'une réponse de Kad (jetons) (installation) | Paramètres IA : Administrateur | [Paramètres Kad](ai-settings.md) |
| **Utilisation & coûts** | Administration > Intelligence artificielle | Utilisation des tokens · Utilisateurs actifs (30j) · Coût par agent · Agents ce mois-ci | Paramètres IA : Administrateur | [Utilisation & coûts](ai-usage.md) |
| **Intégrations** | Administration > Intégrations | Intégration GLPI · URL GLPI · Jeton d'application · Jeton utilisateur · Supervision: PRTG · Adresse du serveur · Clé API · Inventaire Netbox | Paramètres IA : Administrateur ou Infrastructure : Administrateur | [Intégrations](integrations.md) |

## Installation

| Page | Menu | Réglages | Droit pour les modifier | Manuel |
|---|---|---|---|---|
| **Courriel** | Administration > Installation | Serveur SMTP · Resend · Adresse du serveur · Port · TLS implicite · Nom d'utilisateur · Expéditeur · Clé d'API | Le rôle Administrateur et l'accès à toutes les données | [Courriel](email.md) |
| **Sécurité** | Administration > Installation | Sessions et liens · Inactivité avant déconnexion · Lien de réinitialisation du mot de passe · Lien d'invitation · Conservation · Événements de connexion | Le rôle Administrateur et l'accès à toutes les données | [Sécurité](security.md) |
| **Flux externes** | Administration > Installation | Vulnérabilités (NVD, CISA, EPSS, ENISA) · Liste publiée des CVE (CVE.org) · Catalogue des technologies (endoflife.date) · Clé d'API NVD | Le rôle Administrateur et l'accès à toutes les données | [Flux externes](external-feeds.md) |
| **Tâches planifiées** | Administration > Installation | Planification · Activé · Dernière exécution · Exécuter maintenant | Le rôle Administrateur et l'accès à toutes les données | [Tâches planifiées](scheduled-tasks.md) |
| **Fichier de configuration** | Administration > Installation | Défini dans le fichier · Saisi à l'écran · Valeur par défaut · Filtrer les variables | Le rôle Administrateur et l'accès à toutes les données | [Fichier de configuration](on-premise/configuration-file.md) |

L'hôte de la plateforme du service cloud a ses propres pages, qui servent à l'exploitant du service. Elles ne figurent pas ici.
