# Administration

La section Administration donne accès à la gestion des utilisateurs, la configuration des rôles, la facturation, les paramètres d'authentification, les contrôles de personnalisation et le journal d'audit, qui enregistre aussi les connexions et les exports. Ces pages sont généralement réservées aux administrateurs.

## Où trouver cette page

Rendez-vous dans **Administration** depuis le menu principal pour accéder au hub d'administration.

**Autorisations** : Les différentes pages d'administration nécessitent différentes autorisations :
- Sociétés, Départements, Fournisseurs, Comptes : `{ressource}:reader` pour consulter
- Utilisateurs et accès : `users:reader` pour consulter, `users:admin` pour gérer
- Rôles : `users:admin` pour consulter et modifier
- Journal d'audit : Nécessite `organization:reader` et l'accès à toutes les données
- Accès aux données : Nécessite `users:admin` et l'accès à toutes les données (voir [Accès aux données](data-access.md))
- Facturation : Nécessite le rôle admin facturation
- Authentification : `organization:reader` pour consulter ; chaque action nécessite `organization:admin`, `users:admin` et l'accès à toutes les données (contrôlé par feature flag ; nécessite SSO activé). Voir [Authentification](authentication.md)
- Personnalisation : `organization:reader` pour consulter, `organization:admin` pour modifier (hôte tenant uniquement ; accessible depuis la barre latérale)
- Données d'exemple : Nécessite le rôle Administrateur (espaces de travail cloud uniquement ; accessible depuis la barre latérale)

Le droit Utilisateurs couvre les personnes et les rôles. Authentification, Personnalisation et Journal d'audit suivent le droit Organisation : un rôle qui a `users:admin` sans le droit Organisation ne les voit pas dans le menu Administration et ne peut pas les ouvrir. Le niveau Lecteur d'Organisation suffit à lui seul pour afficher le menu Administration avec ces pages.

---

## Hub d'administration

La page d'accueil Administration donne un accès rapide aux principales fonctions administratives :

| Carte | Description | Autorisation requise |
|-------|-------------|----------------------|
| **Sociétés** | Gérer les sociétés et les métriques annuelles | `companies:reader` |
| **Départements** | Gérer les départements et l'effectif | `departments:reader` |
| **Fournisseurs** | Gérer les fournisseurs et contacts | `suppliers:reader` |
| **Comptes** | Gérer les codes comptables | `accounts:reader` |
| **Utilisateurs et accès** | Gérer les utilisateurs et rôles | `users:reader` |
| **Rôles** | Définir les autorisations des rôles | `users:admin` |
| **Journal d'audit** | Parcourir l'historique des modifications, les connexions et les exports | `organization:reader` |
| **Facturation** | Plan et factures | Admin facturation |

Authentification, Personnalisation et Données d'exemple sont accessibles depuis la navigation dans la barre latérale mais n'apparaissent pas sur la page d'accueil du hub d'administration.

---

## Personnalisation

Utilisez **Administration > Personnalisation** pour appliquer l'identité de votre entreprise dans Kadratis.

- Route : `/admin/branding`
- Autorisation : `organization:reader` pour consulter, `organization:admin` pour modifier. Un lecteur voit les mêmes champs, grisés, sans bouton
- Portée : hôtes tenant uniquement (non disponible sur l'hôte platform-admin)

La personnalisation vous permet de :
- Téléverser ou supprimer le logo de votre tenant
- Contrôler si le logo est affiché en mode sombre
- Définir des couleurs primaires séparées pour les modes clair et sombre
- Réinitialiser toute la personnalisation aux valeurs par défaut

Pour les instructions détaillées étape par étape, consultez : [Personnalisation](branding.md)

---

## Données d'exemple

Utilisez **Administration › Données d'exemple** pour remplir un espace de travail vide avec Fromage & Co, une fromagerie fictive, puis pour effacer ensuite tout l'espace de travail.

- Route : `/admin/sample-data`
- Qui : les utilisateurs ayant le rôle Administrateur
- Portée : espaces de travail cloud uniquement

Pour le contenu du jeu, ce que l'effacement supprime et conserve, et le bandeau de la page d'accueil, consultez : [Données d'exemple](sample-data.md)

---

## Paramètres

La page Paramètres vous permet de gérer votre profil personnel et vos préférences de notification. Accédez-y depuis le menu utilisateur (avatar en haut à droite) ou naviguez vers `/settings`.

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

**Catégories par espace de travail** (chacune avec sa propre bascule activer/désactiver) :

| Espace de travail | Catégories de notifications |
|-------------------|-----------------------------|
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
