# Utilisateurs

Gérez qui peut accéder à Kadratis et ce qu'ils peuvent faire.

## Où la trouver

- Module : **Administration**
- Chemin : **Administration → Utilisateurs**
- Route : `/admin/users`
- Autorisation : `users:admin`, pour ouvrir la page et pour modifier les personnes

## La grille des utilisateurs

**Colonnes par défaut** :
- **Nom** / **Prénom** : Nom de l'utilisateur
- **Adresse e-mail** : Adresse e-mail de connexion
- **Poste** : Leur rôle dans l'organisation
- **Statut** : Une pastille colorée indiquant l'état du compte. Voir ci-dessous.
- **Dernière connexion** : Quand la personne s'est connectée pour la dernière fois, ou **Jamais**
- **Rôles** : tous les rôles assignés à l'utilisateur
- **Type de compte** : **Local** pour les comptes qui se connectent avec une adresse e-mail et un mot de passe, **Microsoft Entra** pour les comptes qui se connectent avec Microsoft, **OpenID Connect** pour les comptes qui se connectent avec votre propre serveur
- **Société** / **Département** : Affectation organisationnelle de l'utilisateur

**Colonnes supplémentaires** (via le sélecteur de colonnes) :
- **Téléphone professionnel** / **Téléphone mobile** : Numéros de contact
- **MFA activé** : Si l'authentification multi-facteur est active
- **Créé** : Quand l'utilisateur a été créé

Dès que l'accès aux données d'une personne est limité, une colonne **Accès** montre l'accès de chacun : **Toutes les données**, les noms de ses nœuds, ou **Aucun**. Voir [Accès aux données](data-access.md).

**Valeurs de statut** :

| Statut | Signification |
|--------|---------------|
| **Activé** | Le compte peut se connecter et utiliser Kadratis. |
| **Désactivé** | Le compte est conservé avec tout son historique, mais ne peut pas se connecter. |
| **Invité** | Une invitation a été envoyée et la personne ne s'est pas encore connectée. |
| **Accès en attente** | La personne peut se connecter mais n'a aucun rôle, elle ne peut donc rien ouvrir. Assignez-lui un rôle pour lui donner accès. |
| **Contact** | Une simple entrée de répertoire. La personne ne se connecte pas. |

La grille affiche par défaut les utilisateurs **Activés**. Utilisez la bascule **Afficher** pour basculer entre **Tous**, **Activés**, **Invités** et **Désactivés**.

## Actions de gestion des utilisateurs

Actions de la barre d'outils :

| Action | Description | Autorisation |
|--------|-------------|-------------|
| **Nouveau** | Créer un nouvel utilisateur | `users:admin` |
| **Importer** | Import en masse d'utilisateurs depuis un fichier CSV ou un classeur Excel | `users:admin` |
| **Exporter** | Exporter la liste des utilisateurs en CSV ou Excel | `users:admin` |
| **Inviter** | Envoyer des invitations aux utilisateurs sélectionnés. Voir [Invitations](#invitations). | `users:admin` |
| **Désactiver** | Désactiver les utilisateurs sélectionnés. Ils sont déconnectés immédiatement. | `users:admin` |
| **Supprimer** | Supprimer définitivement les utilisateurs sélectionnés. Votre propre compte est conservé : la confirmation l'indique avant toute suppression. Pour garder l'historique d'un utilisateur et bloquer son accès, désactivez-le plutôt | `users:admin` |

La page s'ouvre avec `users:admin`, qui donne aussi toutes les actions ci-dessus et les actions de ligne ci-dessous.

Actions de ligne, depuis le menu au bout de chaque ligne :

| Action | Description |
|--------|-------------|
| **Modifier** | Ouvrir l'utilisateur pour le modifier. Cliquer sur la ligne fait la même chose. |
| **Activer** / **Désactiver** | Activer ou désactiver le compte. La désactivation déconnecte la personne immédiatement. |
| **Envoyer une invitation** | Envoyer une invitation par e-mail. Voir [Invitations](#invitations). Masqué pour les comptes reliés à Microsoft ou à OpenID Connect. |
| **Envoyer une réinitialisation de mot de passe** | Envoyer un lien de réinitialisation de mot de passe par e-mail. Affiché uniquement pour les comptes locaux activés. |
| **Délier de Microsoft** | Rend un compte Microsoft Entra local, après une confirmation : il se connecte avec son mot de passe, ou en crée un avec **Mot de passe oublié**. Pour un compte relié au mauvais compte Microsoft. Affiché pour les comptes Microsoft Entra. |
| **Délier de l'authentification unique** | La même chose pour un compte relié à OpenID Connect. |
| **Accès aux données** | Ouvre l'utilisateur sur l'onglet **Accès aux données**. Affiché aux personnes qui ont accès à toutes les données, sur les lignes des autres personnes. |
| **Supprimer** | Supprimer définitivement l'utilisateur. Les enregistrements sur lesquels il a travaillé restent, sans lui. Vous ne pouvez pas supprimer votre propre compte. Pour bloquer l'accès d'une personne en gardant son compte, désactivez-le plutôt. |

Sans le rôle Administrateur, vous ne modifiez aucune personne qui a plus de droits que vous (un Administrateur, ou un niveau supérieur au vôtre sur un module) : son menu propose **Consulter** et **Envoyer une réinitialisation de mot de passe**, sa fenêtre s'ouvre en lecture seule et sa ligne ne peut pas être sélectionnée. Dans les rôles d'un utilisateur, un rôle au-dessus de vos droits est grisé, sauf si la personne le détient déjà.

Avec un accès à toutes les données, la fenêtre de l'utilisateur a aussi un onglet **Historique** : les modifications apportées à la personne, à ses rôles et à son accès aux données. Voir [Historique des fiches](record-history.md).

## Fichier CSV des utilisateurs

**Exporter** télécharge la liste des utilisateurs dans un fichier CSV ou un classeur Excel. **Importer** relit un fichier. La fenêtre d'import propose aussi **Télécharger le modèle** : un fichier avec les seuls en-têtes.

Les colonnes :

| Colonne | Contenu |
|---|---|
| `email` | Obligatoire. Les majuscules et minuscules sont équivalentes. Si plusieurs personnes ont cette adresse, la ligne est refusée. |
| `first_name`, `last_name` | Le nom de la personne |
| `role` | Le rôle à attribuer. Une nouvelle personne sans rôle reçoit le rôle **Contact**. Pour une personne qui a déjà un rôle, il remplace le rôle principal : l'ancien et ses droits disparaissent, les rôles supplémentaires restent. **Contact** retire tous les rôles |
| `company_name` | La société, par son nom. Facultatif |
| `department_name` | Le département, par son nom, dans la société de la ligne. Une ligne qui change la société efface le département, sauf si elle en nomme un |
| `status` | `contact`, `invited`, `enabled` ou `disabled`. Une nouvelle personne sans statut reçoit `contact` |

Seul `email` est obligatoire, et une colonne absente du fichier n'est jamais écrite. Sur une personne que l'espace de travail connaît déjà, une cellule vide garde la valeur enregistrée, rôle et statut compris : une ligne sans eux ne change l'accès de personne. `-` efface le prénom, le nom, la société et le département. `-` ne peut pas effacer l'e-mail, le rôle ni le statut : la ligne est refusée. Voir [Cellules vides et `-`](csv-files.md#empty-cells-and-clearing).

Quand votre espace de travail se connecte avec Microsoft Entra ID, l'annuaire écrit les noms de ses comptes. Une ligne qui donne à l'un d'eux un autre prénom ou un autre nom est refusée, et le fichier ne charge rien tant que vous ne l'avez pas corrigée. Une ligne qui garde les noms applique le reste.

Un rôle nommé par le fichier et absent de votre espace de travail est créé par le chargement, avec une description par défaut. La vérification le liste et ne crée rien : un fichier que vous vous contentez de vérifier ne change aucun rôle. Un nom présent deux fois dans le fichier n'est gardé qu'une fois, la première ligne l'emportant. Écrivez un rôle système ou intégré par le nom que la page affiche, dans l'une de ses langues : `Lecteur Cartographie` et `IT Landscape Reader` désignent le même rôle. Si votre espace de travail n'a plus ce rôle intégré, la ligne est refusée.

Le fichier ne contient ni date ni montant. Un import ne définit aucun mot de passe : un nouvel utilisateur se connecte après une invitation ou une réinitialisation de mot de passe.

Voir [Fichiers CSV et Excel](csv-files.md) pour les formats, l'encodage, le séparateur et les deux étapes d'import.

## Créer un utilisateur

1. Cliquez sur **Nouveau**
2. Remplissez les champs obligatoires :
   - **E-mail** : Adresse e-mail de connexion (doit être unique)
3. Champs optionnels :
   - **Prénom** / **Nom** : Nom de l'utilisateur
   - **Intitulé de poste** : Leur rôle dans l'organisation
   - **Tél. professionnel** / **Tél. mobile** : Numéros de contact
   - **Rôles** : Assigner un ou plusieurs rôles (détermine les autorisations)
   - **Société** / **Département** : Affectation organisationnelle
   - **Activé** : Si l'utilisateur peut se connecter
4. Cliquez sur **Enregistrer**, ou sur **Enregistrer et inviter** pour envoyer aussi l'invitation. Voir [Invitations](#invitations).

Quand vous modifiez un utilisateur, la fenêtre a deux onglets : **Identité**, avec les champs ci-dessus et les rôles, et **Accès aux données**, qui limite la personne à une partie du budget et des contrats. Un seul **Enregistrer** écrit les deux. L'onglet **Accès aux données** est affiché aux personnes qui ont accès à toutes les données, sur les comptes des autres. Voir [Accès aux données](data-access.md).

## Invitations

**Envoyer une invitation**, **Inviter** et **Enregistrer et inviter** envoient une invitation par e-mail à la personne, après une confirmation.

Une personne peut envoyer jusqu'à 500 invitations par heure. Dans le cloud, un espace de travail peut en envoyer jusqu'à 1 000. Quand la limite est atteinte, **Inviter** indique combien de personnes ont été invitées et nomme les autres. Elles restent sélectionnées : cliquez de nouveau sur **Inviter** une heure plus tard.

Dans un espace de travail sans authentification unique, l'invitation contient un lien pour définir un mot de passe. Le lien est valable 7 jours par défaut ; une nouvelle invitation envoie un nouveau lien.

Dans un espace de travail où [Microsoft Entra ID](authentication.md#microsoft-entra-id) est connecté, ou [OpenID Connect](authentication.md#openid-connect) activé, la confirmation demande aussi comment la personne se connectera :

| Choix | L'invitation |
|--------|----------------|
| **Avec Microsoft** (par défaut) | Demande à la personne d'ouvrir l'espace de travail et de choisir **Se connecter avec Microsoft**. Elle ne contient aucun lien de mot de passe. Sa première connexion avec Microsoft lie le compte à son identité Microsoft et l'active. |
| **Avec Keycloak** (par défaut, avec le nom donné à votre serveur OpenID Connect) | La même chose avec votre propre serveur : la personne choisit son bouton sur la page de connexion. |
| **Avec un mot de passe** | Contient le lien pour définir un mot de passe, valable 7 jours par défaut, comme dans un espace de travail sans authentification unique. Pour les personnes extérieures à votre annuaire, comme des consultants. |

Le compte affiche **Invité** jusqu'à la première connexion de la personne. C'est aussi le cas d'un compte créé **Activé**, quand la personne est invitée à utiliser l'authentification unique, n'a pas de mot de passe et ne s'est jamais connectée. Un lien de réinitialisation de mot de passe, envoyé par **Envoyer une réinitialisation de mot de passe** ou depuis la page de connexion, reste valable 1 heure par défaut. L'installation règle ces deux durées sur sa page [Sécurité](security.md). Changer l'adresse e-mail de la personne annule les liens envoyés à l'ancienne : envoyez un nouveau lien à la nouvelle adresse.

Un seul accès est valable à la fois : une invitation **Avec Microsoft** ou avec votre propre serveur annule les liens de mot de passe envoyés plus tôt à la personne, aussi bien le lien d'une invitation avec mot de passe qu'un lien de réinitialisation. Un lien annulé est refusé, comme un lien expiré.

## Assignation multi-rôles

Les utilisateurs peuvent se voir assigner plusieurs rôles. Leurs autorisations effectives sont la combinaison de tous les rôles assignés : si un rôle donne accès à une ressource, l'utilisateur a cet accès.

Retirer tous les rôles ne supprime pas le compte. L'utilisateur revient au rôle système **Contact**, ne conserve aucun accès et apparaît avec le statut **Accès en attente** dans la grille. Vous ne pouvez pas retirer votre propre dernier rôle, vous ne pouvez donc pas vous bloquer l'accès.

## Utilisateurs activés et désactivés

Votre abonnement inclut un nombre **illimité d'utilisateurs**. Le commutateur **Activé** détermine qui peut se connecter :
- **Utilisateurs activés** : Peuvent se connecter et utiliser Kadratis
- **Utilisateurs désactivés** : Conservent leurs données mais ne peuvent plus se connecter
- Basculez le commutateur **Activé** lors de la modification d'un utilisateur pour contrôler l'accès

## Utilisateurs gérés par Microsoft Entra

Les comptes dont le type de compte est **Microsoft Entra** appartiennent à votre annuaire. Leur profil est actualisé depuis Entra à deux moments :

- **À chaque connexion**, depuis le profil Microsoft de la personne
- **Chaque nuit**, par la synchronisation quotidienne de l'annuaire, si un administrateur Microsoft Entra l'a approuvée. Voir [Authentification](authentication.md).

Les deux actualisent les mêmes champs : prénom, nom, poste, téléphone professionnel, téléphone mobile, ainsi que le département et la société, rapprochés par leur nom des enregistrements qui existent déjà dans Kadratis. Les valeurs vides de l'annuaire n'effacent jamais ce qui est stocké dans Kadratis.

Les personnes qui sont aussi contributeurs reçoivent également leur **Responsable** depuis l'annuaire, avec la synchronisation nocturne. Kadratis rapproche le responsable déclaré dans Entra de son compte Kadratis et l'inscrit sur la fiche du contributeur, où le champ devient en lecture seule. Un responsable qui n'a pas encore de compte Kadratis est repris par une synchronisation ultérieure. Voir [Contributeurs](portfolio-team-members.md).

Lors de la modification d'un de ces utilisateurs, les champs e-mail, nom, poste et téléphone sont verrouillés, avec la mention :

> Cet utilisateur est géré par Microsoft Entra ID et ne peut pas être modifié ici. Dernière synchronisation depuis Microsoft Entra : {date}

Vous pouvez toujours gérer ses rôles, sa société, son département et le commutateur Activé.

Un compte Microsoft Entra ne peut recevoir ni invitation ni réinitialisation de mot de passe. Un mot de passe qu'il avait avant sa liaison reste valable. **Délier de Microsoft** dans le menu de la ligne en refait un compte local.

Si une personne est supprimée de votre annuaire, ou si son compte d'annuaire est désactivé, la synchronisation nocturne désactive son compte Kadratis. Elle est déconnectée immédiatement et ses données sont conservées.

## Connexion à la volée avec Microsoft

Lorsque le single sign-on est connecté, une personne qui se connecte avec Microsoft pour la première fois obtient automatiquement un compte Kadratis. Si un compte avec la même adresse e-mail existe déjà, Kadratis envoie à la place un lien de confirmation à cette adresse. L'e-mail nomme le compte Microsoft qui l'a demandé, et une autre connexion dans les 5 minutes n'envoie pas de nouveau lien. Le compte est lié à l'identité Microsoft une fois la confirmation faite depuis ce lien, dans la durée de validité d'un lien de réinitialisation de mot de passe (1 heure par défaut), et garde son mot de passe. Un compte **Invité** qui n'a pas encore de mot de passe est lié à sa première connexion avec Microsoft, sans lien de confirmation, et activé. Un autre compte **Invité** est activé à sa connexion suivante avec Microsoft. Un compte déjà lié à une autre identité Microsoft garde ce lien. Sans service d'e-mail, un compte existant ne peut pas être lié de cette façon.

Un nouveau compte démarre avec le rôle système **Contact** et aucune autorisation. La personne voit une page indiquant :

> Votre compte n'a pas encore d'accès. Demandez à votre administrateur de vous accorder l'accès.

Les administrateurs reçoivent un e-mail lorsque cela se produit. Pour donner l'accès à la personne, ouvrez **Administration → Utilisateurs**, repérez-la à son statut **Accès en attente**, puis assignez-lui un rôle.
## Connexion avec OpenID Connect

Quand [OpenID Connect](authentication.md#openid-connect) est activé, les premières connexions suivent les mêmes règles : une nouvelle personne reçoit un compte avec le rôle **Contact**, un compte existant est relié après une confirmation par e-mail, et un compte **Invité** sans mot de passe est relié aussitôt.

Trois points diffèrent de Microsoft Entra :

- Kadratis reprend du serveur seulement le prénom et le nom, quand le compte n'en a pas. Tous les champs restent modifiables ici.
- Aucune synchronisation ne tourne la nuit. Quand quelqu'un part, désactivez son compte dans Kadratis.
- Un compte relié à la mauvaise personne, ou à un compte recréé sur le serveur, se libère avec **Délier de l'authentification unique**.

Un compte relié ne peut recevoir ni invitation ni réinitialisation de mot de passe. Un mot de passe qu'il avait avant sa liaison reste valable. Voir [Ce que deviennent les comptes](on-premise/sso-openid-connect.md#accounts).
