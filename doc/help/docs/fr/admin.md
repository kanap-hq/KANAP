# Administration

Le module **Administration** regroupe les pages qui font fonctionner votre organisation dans Kadratis : les personnes et leurs rôles, l'accès aux données, le journal d'audit, la facturation, la connexion et la personnalisation. Selon vos droits et votre installation, il regroupe aussi les paramètres d'IA, les intégrations et les pages de l'installation. Chaque page a son propre chapitre dans ce manuel, listé ci-dessous dans l'ordre du menu.

## Où trouver cette page

- Module : **Administration**
- Route : `/admin` ouvre la première page du menu que vous pouvez ouvrir
- Le menu n'affiche que les pages que vous pouvez ouvrir. Quand vous ne pouvez en ouvrir aucune, le module **Administration** ne s'affiche pas
- **Tous les paramètres** est la dernière entrée du menu, à part, sous les autres sections

**Autorisations** :
- Utilisateurs : `users:admin`
- Rôles : `users:admin` pour consulter et modifier ; `organization:reader` avec l'accès à toutes les données pour consulter
- Accès aux données : `users:admin` et l'accès à toutes les données
- Journal d'audit : `organization:reader` et l'accès à toutes les données
- Facturation : `billing:reader` pour consulter ; toute modification nécessite `billing:admin` ou le rôle Administrateur
- Authentification : `organization:reader` pour consulter ; chaque action nécessite `organization:admin`, `users:admin` et l'accès à toutes les données
- Personnalisation : `organization:reader` pour consulter, `organization:admin` pour modifier
- Données d'exemple : le rôle Administrateur
- Modèles IA, Paramètres Kad et Utilisation & coûts : `ai_settings:admin`
- Intégrations : `ai_settings:admin` ou `infrastructure:admin`
- Installation : sur une installation on-premise, le rôle Administrateur avec l'accès à toutes les données ; sur le service cloud, l'administrateur de la plateforme, sur l'hôte de la plateforme
- Tous les paramètres : toute personne connectée

Le droit Utilisateurs couvre les personnes et les rôles. Authentification, Personnalisation et Journal d'audit suivent le droit Organisation : un rôle qui a `users:admin` sans le droit Organisation ne les voit pas dans le menu **Administration** et ne peut pas les ouvrir. Le niveau Lecteur d'Organisation suffit à lui seul pour afficher le menu **Administration** avec ces pages. Avec l'accès à toutes les données, il ouvre aussi Rôles, en lecture seule.

**Cloud et on-premise** : Facturation et Données d'exemple n'existent que sur le service cloud. La section Installation s'affiche sur une installation on-premise ; sur le service cloud, elle se trouve sur l'hôte de la plateforme.

---

## Utilisateurs { #utilisateurs-et-acces }

Créez, invitez, désactivez et supprimez les personnes qui utilisent Kadratis, donnez-leur leurs rôles, et importez ou exportez la liste des utilisateurs. Voir [Utilisateurs](users.md).

## Rôles

Définissez ce que chaque rôle peut faire, module par module, et dupliquez un rôle intégré pour créer le vôtre. Voir [Rôles](roles.md).

## Accès aux données

Limitez une personne au budget et aux contrats de certaines sociétés ou de certains centres de coûts. Voir [Accès aux données](data-access.md).

## Journal d'audit

Parcourez les modifications de données, les connexions, les exports et les imports de votre espace de travail, et exportez le journal. La valeur **Paramètres** du filtre **Table** regroupe les modifications faites sur les pages de paramètres. Voir [Journal d'audit](audit-log.md).

## Facturation

Suivez votre abonnement, choisissez ou changez votre offre, tenez à jour vos informations de facturation et téléchargez vos factures. Voir [Facturation](billing.md).

## Authentification

Configurez l'authentification unique avec Microsoft Entra ID ou votre propre serveur OpenID Connect, et suivez la synchronisation quotidienne de l'annuaire Microsoft. Voir [Authentification](authentication.md).

---

## Personnalisation

Utilisez **Administration → Personnalisation** pour appliquer l'identité de votre entreprise dans Kadratis.

- Route : `/admin/branding`
- Autorisation : `organization:reader` pour consulter, `organization:admin` pour modifier. Un lecteur voit les mêmes champs, grisés, sans bouton
- Portée : hôtes tenant uniquement (non disponible sur l'hôte platform-admin)

La personnalisation vous permet de :
- Téléverser ou supprimer le logo de votre tenant
- Contrôler si le logo est affiché en mode sombre
- Afficher le nom de l'espace de travail à la place de tout logo (**Utiliser le nom de l'espace de travail**)
- Définir des couleurs primaires séparées pour les modes clair et sombre
- Réinitialiser toute la personnalisation aux valeurs par défaut

Pour les instructions détaillées étape par étape, consultez : [Personnalisation](branding.md)

---

## Données d'exemple

Utilisez **Administration → Données d'exemple** pour remplir un espace de travail vide avec Fromage & Co, une fromagerie fictive, puis pour effacer ensuite tout l'espace de travail.

- Route : `/admin/sample-data`
- Qui : les utilisateurs ayant le rôle Administrateur
- Portée : espaces de travail cloud uniquement

Pour le contenu du jeu, ce que l'effacement supprime et conserve, et le bandeau de la page d'accueil, consultez : [Données d'exemple](sample-data.md)

---

## Intelligence artificielle

La section **Intelligence artificielle** du menu regroupe trois pages, destinées aux administrateurs des paramètres d'IA quand les fonctionnalités d'IA sont activées dans votre espace de travail :

- [Modèles IA](ai-models.md) : les modèles IA que votre organisation peut utiliser, leurs clés et leurs tarifs, et le modèle par défaut
- [Paramètres Kad](ai-settings.md) : le modèle utilisé par Kad, les fonctionnalités du chat, la durée de conservation des conversations et les clés MCP
- [Utilisation & coûts](ai-usage.md) : l'utilisation et le coût de l'IA dans le chat et les agents

## Intégrations

Connectez Kadratis à votre centre de services GLPI, à votre supervision et à votre inventaire Netbox. Voir [Intégrations](integrations.md).

## Installation

La section **Installation** regroupe les pages de l'installation elle-même, comme les [Tâches planifiées](scheduled-tasks.md). Sur une installation on-premise, l'Administrateur les règle ici. Sur le service cloud, l'administrateur de la plateforme les règle sur l'hôte de la plateforme.

## Tous les paramètres

Toutes les pages de paramètres que vous pouvez ouvrir, sur un seul écran : votre compte, les paramètres de chaque module et l'administration de votre organisation. Voir [Tous les paramètres](all-settings.md).

---

## Mon compte

Vos propres paramètres (profil, mot de passe, notifications, apparence, applications connectées) se trouvent sur la page **Mon compte** du menu utilisateur. Voir [Mon compte](my-account.md).

---

## Conseils

  - **Dupliquez les rôles intégrés** : Au lieu de créer des rôles de zéro, dupliquez un rôle intégré et ajustez les autorisations. Cela fait gagner du temps et vous assure de ne pas oublier de ressources importantes.
  - **Utilisez le multi-rôle pour la flexibilité** : Assignez aux utilisateurs plusieurs rôles pour combiner les autorisations, par exemple un rôle « Lecteur finance » plus un rôle « Chef de projet ».
  - **Utilisez le SSO** : Si vous avez Microsoft 365, connectez Entra ID pour une gestion plus facile des utilisateurs et une synchronisation automatique des profils. Avec votre propre serveur OpenID Connect, par exemple Keycloak, les personnes se connectent avec leur compte d'entreprise.
  - **Désactivez, ne supprimez pas** : Lorsque quelqu'un part, désactivez son compte pour préserver l'historique d'audit.
  - **Revoyez les autorisations régulièrement** : Auditez les autorisations des rôles périodiquement pour maintenir le principe du moindre privilège.
