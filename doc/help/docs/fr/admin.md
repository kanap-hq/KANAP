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

**Cloud et on-premise** : Facturation et Données d'exemple n'existent que sur le service cloud. Authentification s'affiche quand votre installation propose la connexion avec Microsoft. La section Installation s'affiche sur une installation on-premise ; sur le service cloud, elle se trouve sur l'hôte de la plateforme.

---

## Utilisateurs { #utilisateurs-et-acces }

Créez, invitez, désactivez et supprimez les personnes qui utilisent Kadratis, donnez-leur leurs rôles, et importez ou exportez la liste des utilisateurs. Voir [Utilisateurs](users.md).

## Rôles

Définissez ce que chaque rôle peut faire, module par module, et dupliquez un rôle intégré pour créer le vôtre. Voir [Rôles](roles.md).

## Accès aux données

Limitez une personne au budget et aux contrats de certaines sociétés ou de certains centres de coûts. Voir [Accès aux données](data-access.md).

## Journal d'audit

Parcourez les modifications de données, les connexions, les exports et les imports de votre espace de travail, et exportez le journal. Voir [Journal d'audit](audit-log.md).

## Facturation

Suivez votre abonnement, choisissez ou changez votre offre, tenez à jour vos informations de facturation et téléchargez vos factures. Voir [Facturation](billing.md).

## Authentification

Connectez Microsoft Entra ID pour le single sign-on et suivez la synchronisation quotidienne de l'annuaire. Voir [Authentification](authentication.md).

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

La page Mon compte vous permet de gérer votre profil personnel et vos préférences de notification. Ouvrez-la avec **Mon compte** dans le menu utilisateur (avatar en haut à droite), ou naviguez vers `/settings`.

La page a ces onglets, chacun avec sa propre URL :
- `/settings/profile` (par défaut) : Onglet Profil
- `/settings/notifications` : Onglet Notifications
- `/settings/appearance` : Onglet Apparence
- `/settings/connected-apps` : Onglet Applications connectées, affiché quand l'API MCP est proposée (voir [Applications connectées](connected-apps.md))
- `/settings/about` : Onglet À propos

### Profil

Modifiez vos informations personnelles :
- **Prénom** / **Nom**
- **Intitulé de poste**
- **Tél. professionnel** / **Tél. mobile**

Si votre organisation utilise Microsoft Entra ID (SSO), certains champs peuvent être synchronisés depuis Entra et ne peuvent pas être modifiés dans Kadratis.

Si votre compte n'a ni prénom ni nom, une petite fenêtre vous les demande après la connexion. **Plus tard** la masque dans ce navigateur. Vous pouvez modifier les deux ici à tout moment.

### Notifications

Contrôlez quelles notifications par e-mail vous recevez.

**Bascule principale** : Activez ou désactivez toutes les notifications par e-mail avec le commutateur **Notifications par e-mail** en haut.

**Catégories par module** (chacune avec sa propre bascule activer/désactiver) :

| Module | Catégories de notifications |
|--------|-----------------------------|
| **Portefeuille** | Changements de statut, ajout à une équipe, changements d'équipe sur les éléments que vous pilotez, commentaires |
| **Tâches** | Assignation (comme responsable, demandeur ou observateur), changements de statut, commentaires |
| **Budget** | Alertes d'expiration, changements de statut, commentaires |
| **Technologies** | Vulnérabilités critiques ou élevées trouvées sur les technologies dont vous êtes responsable IT. Affiché quand les vulnérabilités sont suivies |

Les **Alertes d'expiration** envoient un e-mail aux responsables d'un contrat, d'une ligne OPEX ou d'une ligne CAPEX 30, 14, 7 et 1 jour(s) avant ses dates : la prochaine date limite de résiliation d'un contrat, la fin d'un contrat qui ne sera pas reconduit (la fin de son terme, ou sa fin de validité si elle vient avant), la fin de validité d'une ligne OPEX ou CAPEX. Un contrat à reconduction tacite n'est pas averti de la fin de chaque terme. Seuls les responsables qui ont activé les notifications Budget et les **Alertes d'expiration** les reçoivent. La vérification a lieu chaque jour à 08h00 UTC. Chaque rappel est envoyé une seule fois par jour à chaque destinataire, même si la vérification s'exécute à nouveau ce jour-là, par exemple après un redémarrage.

Les **Notifications des technologies** envoient un e-mail aux responsables IT d'une technologie sur ses nouvelles vulnérabilités critiques ou élevées, après la vérification qui les trouve. Voir [Vulnérabilités](vulnerabilities.md#notifications-par-e-mail) pour ce qui est annoncé.

**E-mail de revue hebdomadaire** : Recevez un résumé périodique de votre activité et des éléments à venir. Configurez :
- **Jour de la semaine** (ex. : lundi)
- **Heure** (dans votre fuseau horaire)
- **Fuseau horaire**

Utilisez le bouton **Aperçu de l'e-mail** pour vous envoyer un e-mail de test et vérifier le format. Une semaine sans rien à signaler n'envoie pas d'e-mail, et l'aperçu le signale.

Toutes les modifications sont enregistrées automatiquement lorsque vous basculez les commutateurs ou changez les sélections.

### À propos de Kadratis

Ouvrez **À propos de Kadratis** depuis le menu utilisateur, sous **Déconnexion**. L'entrée du menu indique aussi la version. L'onglet **À propos** de cette page affiche le même contenu :

- La version et le déploiement (cloud ou sur site)
- Sur le cloud, pendant un essai, les jours restants, avec un lien **Choisir une offre** pour les administrateurs de la facturation
- Pendant un essai, le parcours choisi à la première ouverture, avec **Changer**, et **Afficher les premiers pas** quand la tuile des premiers pas est masquée. Voir [Mon tableau de bord](my-dashboard.md#trial-first-steps)
- Des liens vers les notes de version de cette version, la documentation, kadratis.com et le code source (licence AGPL-3.0)
- Sur site, un lien vers le guide de mise à jour

**Support** indique où obtenir de l'aide :

- Sur le cloud, le support par e-mail est inclus. L'adresse du support ouvre un e-mail qui contient déjà la version, l'espace de travail, le déploiement et votre navigateur. **Copier les informations pour le support** copie les mêmes informations, à coller dans un message.
- Sur site, si vous avez un contrat de support, écrivez à la même adresse, avec le même e-mail prérempli et le même bouton de copie. Sinon, posez votre question dans GitHub Discussions ou signalez un problème dans GitHub Issues. Un dernier lien mène à l'offre de support.

---

## Conseils

  - **Dupliquez les rôles intégrés** : Au lieu de créer des rôles de zéro, dupliquez un rôle intégré et ajustez les autorisations. Cela fait gagner du temps et vous assure de ne pas oublier de ressources importantes.
  - **Utilisez le multi-rôle pour la flexibilité** : Assignez aux utilisateurs plusieurs rôles pour combiner les autorisations, par exemple un rôle « Lecteur finance » plus un rôle « Chef de projet ».
  - **Utilisez le SSO** : Si vous avez Microsoft 365, connectez Entra ID pour une gestion plus facile des utilisateurs et une synchronisation automatique des profils.
  - **Désactivez, ne supprimez pas** : Lorsque quelqu'un part, désactivez son compte pour préserver l'historique d'audit.
  - **Revoyez les autorisations régulièrement** : Auditez les autorisations des rôles périodiquement pour maintenir le principe du moindre privilège.
