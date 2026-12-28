# Rôles

Définissez ce que chaque rôle peut faire dans Kadratis.

## Où la trouver

- Module : **Administration**
- Chemin : **Administration → Rôles**
- Route : `/admin/roles`
- Autorisation : `users:admin`, pour ouvrir la page et pour modifier les rôles ; `organization:reader` avec l'accès à toutes les données, pour l'ouvrir en lecture seule

## Comment fonctionnent les rôles

Chaque rôle a des niveaux d'autorisation pour différentes ressources :
- **Aucun** : Pas d'accès à cette ressource
- **Reader** : Consultation uniquement
- **Contributeur** : Consultation et modification des éléments existants, ajout de commentaires et pièces jointes, mais pas de création de nouveaux éléments de premier niveau. L'éditeur de rôles propose ce niveau sur la plupart des ressources (pas sur Knowledge, les paramètres d'IA, le chat Kad, l'accès MCP, Organisation ni les paramètres de la cartographie). Les projets du portefeuille, les incidents et les agents IA l'utilisent aujourd'hui. Sur Coûts du portefeuille, ce niveau s'appelle **Lecteur détaillé**. Sur toutes les autres ressources, les modifications exigent le niveau Membre : un Contributeur y a donc un accès Lecteur.
- **Member** : Consultation, création et modification
- **Admin** : Accès complet incluant la suppression

## Groupes d'autorisations

Les ressources sont organisées en groupes pour faciliter la gestion :

**Budget et finance**
| Ressource | Ce qu'elle contrôle |
|-----------|---------------------|
| `budget` | Lignes budgétaires, OPEX et CAPEX |
| `budget_ops` | **Paramètres et opérations du budget**, dont les paramètres de devises |
| `contracts` | Contrats fournisseurs |
| `analytics` | Dimensions analytiques |
| `reporting` | Accès aux rapports |

La ressource Budget couvre les lignes OPEX et CAPEX de la même façon. Un rôle qui avait auparavant des niveaux OPEX et CAPEX distincts garde le plus élevé des deux sur Budget.

Les noms du fournisseur, des sociétés et des départements portés par une ligne budgétaire que vous pouvez lire restent lisibles, même lorsque votre rôle ne peut pas ouvrir ces listes.

**Gestion du portefeuille**
| Ressource | Ce qu'elle contrôle |
|-----------|---------------------|
| `portfolio_requests` | Demandes du portefeuille |
| `portfolio_projects` | Projets du portefeuille |
| `portfolio_planning` | Planification du portefeuille |
| `portfolio_reports` | Rapports du portefeuille |
| `portfolio_settings` | Paramètres du portefeuille |
| `portfolio_costs` | **Coûts du portefeuille** : le coût des projets et des demandes (temps, lignes budgétaires, coûts saisis), et les coûts journaliers |

**Coûts du portefeuille** donne le coût des projets et des demandes : leur temps, leurs lignes budgétaires et les coûts saisis à la main. Ses niveaux :

- **Lecteur** : l'onglet **Coûts** des projets et des demandes : le temps par type de contrat, les lignes budgétaires avec leur part, les coûts saisis et les totaux, et sur un projet son budget et l'écart. Aucune personne, aucun coût journalier.
- **Lecteur détaillé** : le même onglet, personne par personne avec le coût journalier de chacune, et les membres que couvre chaque ligne budgétaire. Les coûts journaliers se lisent dans les paramètres du portefeuille, sur les profils des contributeurs, dans l'historique des fiches et dans le journal d'audit.
- **Membre** : fixe en plus la part des lignes budgétaires, les membres qu'elles couvrent et les coûts saisis, et fige le budget d'un projet déjà lancé. Lier ou délier une ligne budgétaire depuis l'onglet **Coûts** demande aussi une lecture du budget, sur une ligne de votre accès aux données.
- **Administrateur** : fige en plus de nouveau le budget d'un projet, et fixe les coûts journaliers des types de contrat et des contributeurs.

Le droit s'applique aux projets et aux demandes que vous pouvez déjà ouvrir. Il nomme les lignes budgétaires avec leur part sans aucun droit sur le budget ; leur fournisseur ne s'affiche qu'aux personnes qui lisent le budget. Sans lui, l'onglet **Coûts** est masqué et la charge s'affiche en jours. **Lecteur** est une vue simplifiée : avec les jours de chacun, lisibles dans l'onglet **Charge**, ses montants permettent de retrouver un coût journalier. Pour qu'une personne ne lise aucun coût, ne lui donnez aucun niveau de ce droit.

**Cartographie**
| Ressource | Ce qu'elle contrôle |
|-----------|---------------------|
| `applications` | Applications |
| `infrastructure` | Serveurs et infrastructure |
| `locations` | Référentiel des sites |
| `settings` | **Paramètres de la cartographie** uniquement. Lecteur ou Administrateur |

**Référentiel**
| Ressource | Ce qu'elle contrôle |
|-----------|---------------------|
| `companies` | Référentiel des sociétés |
| `departments` | Référentiel des départements |
| `cost_centers` | Centres de coûts et leurs groupes |
| `working_day_profiles` | Calendriers de jours ouvrés, pour les lignes au prix par jour |
| `suppliers` | Référentiel des fournisseurs |
| `contacts` | Répertoire des contacts |
| `accounts` | Plan comptable |
| `business_processes` | Catalogue des processus métier |

**Tâches**
| Ressource | Ce qu'elle contrôle |
|-----------|---------------------|
| `tasks` | Gestion des tâches |

**Connaissances**
| Ressource | Ce qu'elle contrôle |
|-----------|---------------------|
| `knowledge` | Articles de la base de connaissances |

La ressource Knowledge supporte les niveaux Reader, Member et Admin (Contributeur n'est pas disponible pour cette ressource).

**Administration**
| Ressource | Ce qu'elle contrôle |
|-----------|---------------------|
| `users` | Gestion des utilisateurs et rôles |
| `organization` | **Organisation** : Authentification, Personnalisation et Journal d'audit. Lecteur ou Administrateur |
| `billing` | Facturation et abonnement |

Organisation et Paramètres de la cartographie ont deux niveaux, Lecteur et Administrateur. Un rôle qui avait Membre sur les paramètres de la cartographie affiche Lecteur, avec le même accès qu'avant.

## Types de rôles

Les rôles sont catégorisés par la manière dont ils peuvent être modifiés :

| Badge | Description |
|-------|-------------|
| **Système** | Ne peut pas être modifié. Administrateur a un accès complet ; Contact est pour les entrées du répertoire uniquement. |
| **Intégré** | Rôles pré-configurés fournissant des schémas d'accès standard. Ne peut pas être modifié directement : utilisez **Dupliquer** pour créer une copie personnalisable. |
| _(pas de badge)_ | Rôles personnalisés que vous créez. Entièrement modifiables. |

## Rôles intégrés

Kadratis est livré avec des rôles pré-configurés organisés par domaine fonctionnel :

**Budget** : Administrateur budget, Membre budget, Lecteur budget
**Portefeuille** : Administrateur portefeuille, Membre portefeuille, Lecteur portefeuille, **Contributeur métier**
**Cartographie** : Administrateur Cartographie, Membre Cartographie, Lecteur Cartographie
**Référentiel** : Administrateur référentiel, Membre référentiel, Lecteur référentiel
**Tâches** : Administrateur tâches, Membre tâches, Lecteur tâches
**Coûts du portefeuille** : Administrateur des coûts du portefeuille, Membre des coûts du portefeuille, Lecteur détaillé des coûts du portefeuille, Lecteur des coûts du portefeuille

Personne ne reçoit un rôle Coûts du portefeuille par défaut. Le rôle Administrateur a le niveau Administrateur sur Coûts du portefeuille.

### Le rôle Contributeur métier

Le rôle **Contributeur métier** est conçu pour les parties prenantes métier qui participent au processus de portefeuille sans avoir les privilèges complets de gestion de projet. Un Contributeur métier peut :

- **Soumettre et gérer des demandes de portefeuille** (accès complet member aux demandes)
- **Modifier des projets existants** : mettre à jour les champs, ajouter des commentaires, téléverser des pièces jointes, gérer les phases, jalons, dépendances et entrées de temps
- **Créer et travailler sur les tâches projet** : ajouter des tâches aux projets, saisir du temps et poster des commentaires
- **Consulter les utilisateurs, sociétés, départements et contacts** pour les sélections dans les menus déroulants

Un Contributeur métier **ne peut pas** :
- Créer de nouveaux projets (nécessite le niveau Member sur les projets du portefeuille)
- Convertir des demandes en projets (nécessite le niveau Member)
- Importer et exporter (nécessite le niveau Admin)

Ce rôle comble le fossé entre l'accès en lecture seule (Reader) et la gestion complète de projet (Member), permettant aux utilisateurs métier de contribuer activement sans pouvoir créer de nouveaux projets.

Sur la feuille de route de la page [planification](portfolio-planning.md), qui demande aussi Planification du portefeuille, un Contributeur métier voit sans leur nom les projets auxquels il ne participe pas. Avec le niveau Reader sur Rapports du portefeuille, tous les projets y sont nommés, comme dans les rapports. La charge de chaque personne demande aussi Rapports du portefeuille ; sans ce droit, la feuille de route montre la charge de chaque équipe, quelle que soit sa taille.

## Le rôle Contact

Le rôle **Contact** est un rôle système spécial pour les utilisateurs qui apparaissent dans les listes déroulantes mais n'ont pas besoin de se connecter. Utilisations courantes :

- Demandeurs ou sponsors qui n'ont besoin d'être que référencés, pas d'être des utilisateurs actifs
- Parties prenantes externes listées à des fins de suivi
- Entrées de remplacement pour la structure organisationnelle

**Les utilisateurs Contact :**
- Ne peuvent pas se connecter à Kadratis
- Ne comptent pas dans le total des utilisateurs activés
- Ne reçoivent pas de notifications par e-mail (même s'ils sont assignés à des projets/tâches)
- Peuvent être sélectionnés dans les menus déroulants d'utilisateurs (ex. : comme sponsor de projet)

Si une personne avec le rôle Contact a besoin d'utiliser activement Kadratis, changez son rôle vers un rôle classique (ex. : Lecteur, Member) et invitez-la.

Une exception : une personne créée automatiquement lors de sa première connexion avec Microsoft ou OpenID Connect porte aussi le rôle Contact. Elle peut se connecter, mais elle n'atteint que la page d'accès en attente tant que vous ne lui avez pas assigné de rôle. La grille l'affiche avec le statut **Accès en attente**.

## Gérer les rôles

La page Rôles a une disposition à deux panneaux :
- **Panneau gauche** : Liste de tous les rôles avec des badges indiquant le type, et un compteur d'utilisateurs pour chaque rôle
- **Panneau droit** : Détails et autorisations pour le rôle sélectionné

**Actions** :
- **Nouveau rôle** : Créer un rôle personnalisé de zéro. La fenêtre demande son nom et, en option, une description. Un rôle créé ou renommé ne peut prendre ni le nom d'un autre rôle, ni un nom que la page affiche pour un rôle système ou intégré, dans l'une de ses langues.
- **Dupliquer** : Copier un rôle existant (y compris les rôles intégrés) comme point de départ. La fenêtre demande le nom de la copie. Non disponible pour les rôles Système, ni, sans le rôle Administrateur, pour un rôle au-dessus de vos droits.
- **Supprimer** : Supprimer un rôle personnalisé. Un rôle attribué à des utilisateurs ne peut pas être supprimé : attribuez-leur d'abord un autre rôle. La fenêtre l'indique avant toute confirmation.
- **Historique** : Les modifications apportées au rôle, droit par droit. Affiché aux personnes qui ont accès à toutes les données. Voir [Historique des fiches](record-history.md).

Les modifications sont enregistrées au fur et à mesure : un droit quand vous choisissez son niveau, le nom et la description quand vous quittez le champ. Le statut à côté des actions indique quand la modification est enregistrée. Une modification refusée affiche sa raison sous son champ.

Sans le rôle Administrateur, un niveau au-dessus de vos droits est grisé, sauf si le rôle le donne déjà. Vous ne pouvez pas baisser le droit Utilisateurs d'un rôle que vous détenez quand aucun autre de vos rôles ne vous donne l'administration des utilisateurs : demandez-le à un autre administrateur.

Contacts ne propose pas le niveau Aucun tant que Fournisseurs est au niveau Contributeur ou au-dessus, car les contacts des fournisseurs viennent avec eux.

Une personne qui lit l'organisation, avec l'accès à toutes les données, ouvre la page en lecture seule : les rôles, le nombre de personnes dans chacun et leurs droits, sans aucune action.

Un administrateur des utilisateurs, ou un lecteur de l'organisation, qui a accès à toutes les données peut aussi interroger [Kad](ai-assistant.md#tool-calls) sur les rôles, leur nombre d'utilisateurs et leurs droits. Les modifications restent sur cette page.

## Créer un rôle personnalisé

1. Cliquez sur **Nouveau rôle**
2. Saisissez un nom et, si vous le souhaitez, une description
3. Cliquez sur **Créer**
4. Définissez les niveaux d'autorisation pour chaque groupe de ressources. Chaque niveau est enregistré dès que vous le choisissez.

**Conseil** : Commencez par dupliquer un rôle intégré qui se rapproche de ce dont vous avez besoin, puis ajustez les autorisations.

Chaque modification d'un rôle (création, renommage, autorisations, suppression) est enregistrée dans le [Journal d'audit](audit-log.md), avec la personne qui l'a faite et les valeurs avant et après.
