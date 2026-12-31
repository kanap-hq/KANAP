# Où se règle quoi

Les paramètres se règlent à quatre niveaux :

- **Mon compte** : ce qui ne concerne que vous, comme votre profil et vos notifications.
- **Modules** : les paramètres d'un module, sous son propre menu, comme les colonnes budgétaires ou les critères d'évaluation du portefeuille.
- **Administration** : ce qui vaut pour toute l'organisation, comme les utilisateurs, les rôles et l'authentification.
- **Installation** : ce qui vaut pour l'installation elle-même, comme l'e-mail et les tâches planifiées. Sur vos propres serveurs, le rôle Administrateur avec accès à toutes les données les règle. Sur le service cloud, c'est l'exploitant du service.

La page [Tous les paramètres](all-settings.md) de l'application mène aux mêmes pages, filtrées selon vos droits. Les tables ci-dessous donnent, pour chaque page, son chemin de menu, les paramètres qu'elle porte, le droit qu'il faut pour les modifier et la page de ce manuel qui la décrit.

## Mon compte

| Page | Paramètres | Droit pour les modifier | Manuel |
|---|---|---|---|
| Mon compte > **Profil** | Prénom · Nom · Poste · Téléphone professionnel · Téléphone mobile · Langue | Toute personne connectée | [Mon compte > Profil](my-account.md#profil) |
| Mon compte > **Sécurité** | Mot de passe actuel · Nouveau mot de passe · Confirmer le nouveau mot de passe · Changer le mot de passe | Un compte avec son propre mot de passe | [Mon compte > Sécurité](my-account.md#securite) |
| Mon compte > **Notifications** | Notifications par e-mail · Notifications des tâches · Notifications du portefeuille · Notifications budgétaires · Alertes d'expiration | Toute personne connectée | [Mon compte > Notifications](my-account.md#notifications) |
| Mon compte > **Apparence** | Clair · Sombre · Système | Toute personne connectée | [Mon compte > Apparence](my-account.md#apparence) |
| Mon compte > **Applications connectées** | Applications connectées · Clés API · Déconnecter · Révoquer | MCP IA : Lecteur | [Applications connectées](connected-apps.md) |
| Mon compte > **Personnaliser l'accueil** | Ajouter une tuile · Masquer la tuile · Options de la tuile · Masquer la section | Toute personne connectée | [Mon tableau de bord > Tuiles du tableau de bord](my-dashboard.md#tuiles-du-tableau-de-bord) |

## Modules

| Page | Paramètres | Droit pour les modifier | Manuel |
|---|---|---|---|
| Budget > **Paramètres** | Paramètres · Opérations | (Paramètres et opérations du budget : Administrateur ou Budget : Administrateur ou ((Budget : Lecteur ou Paramètres et opérations du budget : Lecteur) et (Sociétés : Administrateur ou Départements : Administrateur))) et l'accès à toutes les données | [Paramètres du budget](budget-operations.md) |
| Budget > Paramètres > **Devises** | Devise de reporting · Devise par défaut · Devises autorisées · Taux de change | Paramètres et opérations du budget : Administrateur et l'accès à toutes les données | [Devises](currencies.md) |
| Budget > Paramètres > **Colonnes budgétaires** | Nom · Affichée · Suit la répartition et les lignes · Par défaut | Paramètres et opérations du budget : Administrateur et l'accès à toutes les données | [Paramètres du budget > Colonnes budgétaires](budget-operations.md#colonnes-budgetaires) |
| Budget > Paramètres > **Méthode de ventilation par défaut** | Méthode par défaut · Périmètre des sociétés · Sociétés · Exercice | Paramètres et opérations du budget : Administrateur et l'accès à toutes les données | [Paramètres du budget > Méthode de ventilation par défaut](budget-operations.md#methode-de-ventilation-par-defaut) |
| Budget > Paramètres > **Geler / dégeler les données** | Colonne · Dégeler les deux · Geler les deux · Gelé | Paramètres et opérations du budget : Administrateur et l'accès à toutes les données | [Paramètres du budget > Geler / dégeler les données](budget-operations.md#geler-degeler-les-donnees) |
| Budget > Paramètres > **Copier les colonnes budgétaires** | Montants · Ventilations · Colonne de destination · Année de destination | Budget : Administrateur et l'accès à toutes les données | [Paramètres du budget > Copier les colonnes budgétaires](budget-operations.md#copier-les-colonnes-budgetaires) |
| Budget > Paramètres > **Vider une colonne budgétaire** | Colonne budgétaire · Année · Vider la colonne | Budget : Administrateur et l'accès à toutes les données | [Paramètres du budget > Vider une colonne budgétaire](budget-operations.md#reinitialiser-une-colonne-budgetaire) |
| Budget > Paramètres > **Geler le référentiel** | Indicateurs des sociétés · Indicateurs des départements · Sociétés · Départements | (Budget : Lecteur ou Paramètres et opérations du budget : Lecteur) et (Paramètres et opérations du budget : Administrateur ou Sociétés : Administrateur ou Départements : Administrateur) et l'accès à toutes les données | [Geler le référentiel et copier les indicateurs annuels > Geler le référentiel](master-data-operations.md#geler-le-referentiel) |
| Budget > Paramètres > **Copier les indicateurs annuels** | Année source · Année de destination · Indicateurs de la société · Sources de données | (Budget : Lecteur ou Paramètres et opérations du budget : Lecteur) et (Paramètres et opérations du budget : Administrateur ou Sociétés : Administrateur ou Départements : Administrateur) et l'accès à toutes les données | [Geler le référentiel et copier les indicateurs annuels > Copier les indicateurs annuels](master-data-operations.md#copier-les-indicateurs-annuels) |
| Budget > Contrats > **Paramètres des contrats** | Délai de décision avant la date limite de résiliation (jours) · Paramètres · Paramètres des contrats | Contrats : Administrateur et l'accès à toutes les données | [Contrats > Délai de décision](contracts.md#delai-de-decision) |
| Cartographie > Paramètres > **Paramètres de la cartographie** | Classifications et continuité · Criticité business · Criticité cyber · Confidentialité des données · Vagues de reprise · Fournisseurs cloud · Types d'hébergement · Zones d'administration · Types d'actif · Types de connexion · Domaines · Entités · Types d'adresse IP · Zones réseau · Rôles de serveur · Sous-réseaux · Familles de technologies · Méthodes d'accès · Catégories d'application · Modèles d'intégration · Modes d'authentification d'interface · Types d'interface · Catégories de données d'interface · Formats de données d'interface · Protocoles d'interface · Types de déclenchement d'interface · Statuts du cycle de vie · Catégories d'incident | Paramètres de la cartographie : Administrateur | [Paramètres de la cartographie](it-ops-settings.md) |
| Cartographie > Paramètres > **Vulnérabilités** | Systèmes d'exploitation · Recenser les utilitaires lus dans l'inventaire · Inclure les utilitaires dans les alertes de vulnérabilité · Notifications par e-mail · Sévérité · Vulnérabilités à confirmer · Prévenir quand personne n'est responsable · Kad vérifie chaque import | Paramètres de la cartographie : Administrateur | [Paramètres de la cartographie](it-ops-settings.md) |
| Cartographie > Paramètres > **Netbox** | Clusters · Site Netbox · Rôle Netbox · Plateforme Netbox · Synchroniser maintenant | Infrastructure : Administrateur | [Synchronisation Netbox](netbox.md) |
| Cartographie > Paramètres > **GLPI** | Lieu dans GLPI · Site · Lieux de GLPI | Infrastructure : Administrateur | [Import de l'inventaire](inventory-import.md) |
| Portefeuille > Paramètres > **Critères d'évaluation** | Les demandes obligatoires obtiennent automatiquement 100 points · Critères d'évaluation · Ajouter un critère · Pondération · Inversé | Paramètres du portefeuille : Administrateur | [Paramètres du portefeuille > Critères d'évaluation](portfolio-settings.md#criteres-devaluation) |
| Portefeuille > Paramètres > **Compétences** | Ajouter une compétence · Ajouter les valeurs par défaut · Nom de la compétence · Catégorie | Paramètres du portefeuille : Administrateur | [Paramètres du portefeuille > Compétences](portfolio-settings.md#competences) |
| Portefeuille > Paramètres > **Modèles de phase** | Ajouter un modèle · Phases · Nom du modèle · Jalon | Paramètres du portefeuille : Administrateur | [Paramètres du portefeuille > Modèles de phases](portfolio-settings.md#modeles-de-phases) |
| Portefeuille > Paramètres > **Classification** | Sources · Catégories et filières · Types de tâche | Paramètres du portefeuille : Administrateur | [Paramètres du portefeuille > Classification](portfolio-settings.md#classification) |
| Portefeuille > Paramètres > **Équipes** | Ajouter une équipe · Ajouter les valeurs par défaut · Membres · Créer une équipe | Paramètres du portefeuille : Administrateur | [Paramètres du portefeuille > Équipes](portfolio-settings.md#equipes) |
| Portefeuille > Paramètres > **Types de contrat** | Ajouter un type de contrat · Ajouter les valeurs par défaut · Contributeurs · Créer un type de contrat · Coût journalier | Paramètres du portefeuille : Administrateur ou (Paramètres du portefeuille : Lecteur et Coûts du portefeuille : Administrateur) | [Paramètres du portefeuille > Types de contrat](portfolio-settings.md#types-de-contrat) |
| Agents IA > **Contexte partagé** | Profils · Description · Nom · Lignes de contexte | Des agents IA proposés par l'installation et Agents IA : Lecteur et (Agents IA : Administrateur ou Paramètres IA : Administrateur) | [Agents IA : Contexte partagé](agents-shared-context.md) |
| Agents IA > Vue d'ensemble > **Paramètres des agents IA** | Objectif · Ciblage · Capacités · Sources de connaissances et web · Paramètres d'exploitation · Modèle IA | Des agents IA proposés par l'installation et Agents IA : Lecteur et (Agents IA : Administrateur ou Paramètres IA : Administrateur) | [Agents IA : Vue d'ensemble](agents-overview.md) |
| Connaissances > **Gérer les types** | Nom · Description · Ordre · Ne plus proposer · Par défaut | Connaissances : Administrateur | [Connaissances > Modèles et types de documents](knowledge.md#modeles-et-types-de-documents) |
| Connaissances > **Gérer la bibliothèque** | Nom de la bibliothèque · Propriétaire · Mode d'accès | Connaissances : Lecteur et le droit de gérer la bibliothèque, donné sur chaque bibliothèque | [Connaissances > Bibliothèques](knowledge.md#bibliotheques) |

## Administration

| Page | Paramètres | Droit pour les modifier | Manuel |
|---|---|---|---|
| Administration > **Utilisateurs** | Inviter · Importer CSV · Désactiver · Type de compte · Accès | Utilisateurs : Administrateur | [Utilisateurs](users.md) |
| Administration > **Rôles** | Nom du rôle · Description · Nouveau rôle · Dupliquer | Utilisateurs : Administrateur | [Rôles](roles.md) |
| Administration > **Accès aux données** | Personne · Nœuds · Rôles · Importer CSV | Utilisateurs : Administrateur et l'accès à toutes les données | [Accès aux données](data-access.md) |
| Administration > **Journal d'audit** | Utilisateur · Action · Table · Avant · Après | Organisation : Lecteur et l'accès à toutes les données | [Journal d'audit](audit-log.md) |
| Administration > **Facturation** (cloud seulement) | Changer de plan · Gérer le paiement · Numéro de TVA · Informations de facturation | Facturation : Lecteur et (le rôle Administrateur ou Facturation : Administrateur) | [Facturation](billing.md) |
| Administration > **Authentification** | Microsoft Entra ID · Connecter · Synchroniser maintenant · Synchronisation quotidienne · Application Microsoft Entra (installation) · ID d'application (client) (installation) · OpenID Connect · Tester la connexion | Organisation : Administrateur et Utilisateurs : Administrateur et l'accès à toutes les données | [Authentification](authentication.md) |
| Administration > **Personnalisation** | Couleurs primaires · Couleur primaire mode clair · Couleur primaire mode sombre · Téléverser le logo · Logo du mode clair · Logo du mode sombre · Utiliser le nom de l'espace de travail · Utiliser le logo du mode clair | Organisation : Administrateur | [Personnalisation](branding.md) |
| Administration > **Données d'exemple** (cloud seulement) | Charger les données d'exemple · Tout effacer et repartir de zéro · Statut | Le rôle Administrateur | [Données d'exemple](sample-data.md) |
| Administration > Intelligence artificielle > **Modèles IA** | Modèle · Par défaut · Prix entrée / M tokens · Clé API | Paramètres IA : Administrateur | [Modèles IA](ai-models.md) |
| Administration > Intelligence artificielle > **Kad** | Modèle utilisé par Kad · Activer le chat · Activer MCP · Recherche web · Conservation des conversations (jours) · Durée de vie maximale de la clé (jours) · Clé de recherche web (installation) · Longueur maximale d'une réponse de Kad (jetons) (installation) | Paramètres IA : Administrateur | [Paramètres Kad](ai-settings.md) |
| Administration > Intelligence artificielle > **Utilisation & coûts** | Utilisation des tokens · Utilisateurs actifs (30j) · Coût par agent · Agents ce mois-ci | Paramètres IA : Administrateur | [Utilisation & coûts](ai-usage.md) |
| Administration > Intégrations > **Intégrations** | Intégration GLPI · URL GLPI · Jeton d'application · Jeton utilisateur · Supervision: PRTG · Adresse du serveur · Clé API · Inventaire Netbox | Paramètres IA : Administrateur ou Infrastructure : Administrateur | [Intégrations](integrations.md) |

## Installation

| Page | Paramètres | Droit pour les modifier | Manuel |
|---|---|---|---|
| Administration > Installation > **Courriel** | Serveur SMTP · Resend · Adresse du serveur · Port · TLS implicite · Nom d'utilisateur · Expéditeur · Clé d'API | Le rôle Administrateur et l'accès à toutes les données | [Courriel](email.md) |
| Administration > Installation > **Sécurité** | Sessions et liens · Inactivité avant déconnexion · Lien de réinitialisation du mot de passe · Lien d'invitation · Conservation · Événements de connexion | Le rôle Administrateur et l'accès à toutes les données | [Sécurité](security.md) |
| Administration > Installation > **Flux externes** | Vulnérabilités (NVD, CISA, EPSS, ENISA) · Liste publiée des CVE (CVE.org) · Correctifs annoncés par les éditeurs, par Kadratis (CC BY-SA 4.0) · Paquets Linux · Catalogue des technologies (endoflife.date) · Clé d'API NVD | Le rôle Administrateur et l'accès à toutes les données | [Flux externes](external-feeds.md) |
| Administration > Installation > **Tâches planifiées** | Planification · Activé · Dernière exécution · Exécuter maintenant | Le rôle Administrateur et l'accès à toutes les données | [Tâches planifiées](scheduled-tasks.md) |
| Administration > Installation > **Fichier de configuration** | Défini dans le fichier · Saisi à l'écran · Valeur par défaut · Filtrer les variables | Le rôle Administrateur et l'accès à toutes les données | [Fichier de configuration](on-premise/configuration-file.md) |

L'hôte de la plateforme du service cloud a ses propres pages, qui servent à l'exploitant du service. Elles ne figurent pas ici.
