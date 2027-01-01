# SSO OpenID Connect (Keycloak)

Les personnes se connectent à Kadratis avec leur compte d'entreprise, tenu par votre propre serveur OpenID Connect. Ce guide vous mène de la création du client dans Keycloak à une connexion qui fonctionne. Il vaut pour un espace de travail dans le cloud et pour une installation on-premise : l'écran et les étapes sont les mêmes.

## Ce que vous obtenez

- Un bouton **Se connecter avec Keycloak** sur la page de connexion, avec le nom de votre choix à la place de Keycloak.
- Un compte créé à la première connexion, sans aucun droit tant qu'un administrateur ne lui donne pas de rôle.
- Les comptes Kadratis existants reliés au compte d'entreprise qui a la même adresse e-mail.
- Des mots de passe toujours valables. Un administrateur qui a un mot de passe peut encore se connecter quand le serveur est arrêté.

Kadratis lit qui est la personne : identifiant, adresse e-mail et nom. Les rôles se donnent dans Kadratis. Les groupes de votre serveur ne sont pas lus, son annuaire n'est pas synchronisé, et se déconnecter de Kadratis ne déconnecte pas la personne du serveur.

Un espace de travail a un seul fournisseur à la fois : OpenID Connect ou [Microsoft Entra ID](../authentication.md#microsoft-entra-id).

## Avant de commencer { #before-you-start }

Il vous faut :

- **Des droits dans Kadratis** : Organisation et Utilisateurs au niveau Administrateur, et l'accès à toutes les données. Le rôle Administrateur avec l'accès à toutes les données les a.
- **Un mot de passe sur un compte administrateur**, pour entrer si le serveur ne répond plus.
- **Un compte administrateur dans Keycloak**, sur le realm qui contient vos utilisateurs, et deux comptes de ce realm : le vôtre pour le test, et un compte ordinaire pour vérifier le résultat. L'[étape 3](#keycloak-accounts) les crée.
- **HTTPS** sur Kadratis et sur votre serveur, avec des certificats valides.
- **Un accès réseau** de Kadratis à votre serveur, et des navigateurs de vos utilisateurs à votre serveur, à la même adresse.
- **Des horloges à l'heure** des deux côtés. Kadratis accepte un écart de 60 secondes.

Dans le cloud, votre serveur doit être joignable depuis Internet, avec un certificat signé par une autorité publique. Une adresse sur un réseau privé est refusée.

### Sur une installation on-premise { #on-premise-prerequisites }

Vérifiez trois points de plus. Les commandes valent pour une installation avec Docker Compose dans `/opt/kanap`.

**1. Le fichier de configuration.** `.env` doit contenir :

- `APP_BASE_URL` : l'adresse exacte que les utilisateurs ouvrent. L'adresse de retour en découle.
- `SETTINGS_ENCRYPTION_SECRET` : Kadratis s'en sert pour chiffrer le secret client. Si la variable manque, générez une valeur avec `openssl rand -hex 32` et ajoutez-la. Si elle a déjà une valeur, sous ce nom ou sous l'ancien, `AI_SETTINGS_ENCRYPTION_SECRET`, gardez-la : la changer rend illisibles les secrets déjà stockés.

Après un changement du fichier, recréez l'API :

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml up -d api
```

**2. Le certificat de votre serveur.** S'il est signé par l'autorité interne de votre entreprise, l'API doit connaître cette autorité. Copiez le certificat de l'autorité, au format PEM :

```bash
cd /opt/kanap
cp /path/to/company-ca.pem infra/certs/company-ca.pem
chmod 644 infra/certs/company-ca.pem
echo 'NODE_EXTRA_CA_CERTS=/etc/kanap/certs/company-ca.pem' >> .env
docker compose -f infra/compose.onprem.yml up -d api
```

Si `NODE_EXTRA_CA_CERTS` est déjà dans `.env`, ajoutez plutôt votre certificat au fichier que la variable désigne. Voir [Certificats d'une autorité interne](configuration.md#facultatif-certificats-dune-autorite-interne).

**3. Le réseau.** Demandez à l'API de lire votre serveur, avec votre propre adresse à la place de l'exemple :

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml exec -T api node -e 'fetch("https://sso.example.com/realms/company/.well-known/openid-configuration").then(async r=>console.log(r.status,(await r.json()).issuer),e=>console.log(e.cause?.code||e.message))' </dev/null
```

Une ligne avec `200` et l'adresse de votre serveur signifie que l'API l'atteint et accepte son certificat. L'adresse de cette ligne est celle à saisir dans Kadratis. Sinon, la ligne donne la cause : `ENOTFOUND` pour un nom que l'API ne peut pas résoudre, `ECONNREFUSED` pour un port fermé, `UNABLE_TO_VERIFY_LEAF_SIGNATURE` pour une autorité inconnue.

Un **service d'e-mail** n'est pas obligatoire. Sans lui, Kadratis ne peut pas relier un compte existant, car la liaison se confirme par e-mail. Voir [Ce que deviennent les comptes](#accounts).

## Étape 1 : copier l'adresse de retour { #return-address }

L'adresse de retour est celle où votre serveur renvoie les personnes une fois connectées.

1. Dans Kadratis, ouvrez **Administration → Authentification**.
2. Dans la carte **OpenID Connect**, cliquez sur **Configurer**, repérez **Adresse de retour** et cliquez sur **Copier**.

C'est l'adresse de votre espace de travail suivie de `/api/auth/oidc/callback`, par exemple `https://kadratis.company.com/api/auth/oidc/callback`. Chaque espace de travail a la sienne.

## Étape 2 : créer le client dans Keycloak { #keycloak-client }

Ces étapes suivent la console d'administration de Keycloak 26. Ses libellés sont donnés en anglais.

1. Ouvrez la console d'administration. Sous **Manage realms**, choisissez le realm qui contient vos utilisateurs. Pour en créer un, cliquez sur **Create realm**, saisissez un **Realm name** et cliquez sur **Create**. Réservez le realm `master` à l'administration de Keycloak.
2. Ouvrez **Clients** et cliquez sur **Create client**.
3. Dans **General settings** :
    - **Client type** : **OpenID Connect**
    - **Client ID** : `kadratis`, ou un autre nom de votre choix
    - Cliquez sur **Next**.
4. Dans **Capability config** :
    - **Client authentication** : **On**. Le client a alors un secret.
    - **Authentication flow** : gardez **Standard flow** coché. Les autres cases restent vides.
    - **Require PKCE** : facultatif. Kadratis l'envoie toujours. Pour l'exiger, choisissez **On**, avec **S256** comme **PKCE Method**.
    - Cliquez sur **Next**.
5. Dans **Login settings** :
    - **Valid redirect URIs** : collez l'adresse de retour copiée à l'étape 1, telle quelle.
    - Laissez les autres champs vides.
    - Cliquez sur **Save**.
6. Ouvrez l'onglet **Credentials** du client. **Client Authenticator** reste sur **Client Id and Secret**. Copiez le **Client Secret**.

Laissez les autres paramètres du client tels quels.

## Étape 3 : vérifier les comptes dans Keycloak { #keycloak-accounts }

À la première connexion, Kadratis reconnaît une personne à son adresse e-mail. Chaque compte doit donc avoir une adresse, marquée comme vérifiée.

1. Ouvrez **Users** et choisissez un compte.
2. Vérifiez que **Email** est rempli et que **Email verified** est sur **On**. Cliquez sur **Save** après un changement.

Pour créer un compte de test, ouvrez **Users**, cliquez sur **Create new user**, mettez **Email verified** sur **On**, saisissez un **Username**, un **Email**, un **First name** et un **Last name**, puis cliquez sur **Create**. Dans son onglet **Credentials**, cliquez sur **Set password**, désactivez **Temporary**, puis enregistrez. Sans prénom, nom et mot de passe durable, Keycloak les demande à la personne à sa première connexion.

Quand vos comptes viennent d'un annuaire LDAP ou d'Active Directory, Keycloak considère leurs adresses comme non vérifiées, sauf indication contraire. Ouvrez **User federation**, votre fournisseur, **Advanced settings**, et activez **Trust Email**. Vérifiez ensuite **Email verified** sur l'un des comptes.

## Étape 4 : saisir les paramètres dans Kadratis { #settings }

Revenez dans **Administration → Authentification**, à la carte **OpenID Connect**.

| Champ | Ce qu'il faut saisir |
|-------|----------------------|
| **Nom affiché sur le bouton** | Le nom que vos utilisateurs connaissent, par exemple `Keycloak` ou le nom de votre compte d'entreprise. Le bouton affiche **Se connecter avec Keycloak**. 60 caractères au plus. |
| **Adresse du serveur** | L'adresse de Keycloak, puis `/realms/` et le nom du realm : `https://sso.example.com/realms/company`. Pour la lire dans Keycloak, ouvrez **Realm settings**, onglet **General**, et cliquez sur **OpenID Endpoint Configuration** : c'est la valeur de `issuer`. |
| **ID client** | Le **Client ID** de l'étape 2, par exemple `kadratis`. |
| **Secret client** | Le **Client Secret** copié à l'étape 2. Kadratis le stocke chiffré et ne l'affiche plus jamais : un secret enregistré s'affiche en points, avec **Remplacer**. |
| **Scopes** | Laissez vide. La valeur par défaut, `openid profile email`, convient à Keycloak. |
| **Champ de l'e-mail** | Laissez vide. La valeur par défaut, `email`, convient à Keycloak. Saisissez un autre champ seulement si votre serveur place l'adresse ailleurs. Le test liste les champs reçus. Le serveur vérifie seulement l'adresse du champ `email`. Tant que le réglage suivant est activé, un autre champ est accepté s'il contient cette même adresse. |
| **Accepter seulement les adresses e-mail vérifiées** | Laissez activé. Un compte existant est retrouvé par son adresse e-mail : l'adresse doit donc appartenir à la personne. Désactivez seulement si vos administrateurs saisissent toutes les adresses sur le serveur et que personne ne peut changer la sienne. |

## Étape 5 : tester { #test }

Le test est une vraie connexion avec votre propre compte sur le serveur. Il ne crée aucun compte, ne relie rien et laisse votre session Kadratis telle quelle.

1. Cliquez sur **Enregistrer et tester**. Pour des paramètres déjà enregistrés, le bouton s'appelle **Tester**.
2. Connectez-vous sur la page de votre serveur. Si vous y avez déjà une session, vous revenez aussitôt. Pour tester avec un autre compte, déconnectez-vous d'abord du serveur.
3. Vous revenez à la carte, avec le résultat.

Quand le test réussit, la carte affiche **Le test a réussi. Vous pouvez activer cette connexion.** En dessous, **Champs reçus** montre ce que votre serveur a envoyé à votre sujet. Vérifiez que l'adresse e-mail est la bonne.

Quand il échoue, la carte donne la cause et ce qu'il faut corriger, puis le détail technique entre parenthèses. Cherchez le message dans [Messages](#messages), corrigez le paramètre et testez de nouveau.

Vous avez 10 minutes pour vous connecter, dans le navigateur qui a lancé le test.

## Étape 6 : activer { #turn-on }

1. Cliquez sur **Activer**. Le bouton apparaît une fois que les paramètres enregistrés ont réussi un test. Si l'espace de travail est connecté à Microsoft Entra ID, déconnectez-le d'abord.
2. Si aucun administrateur n'a de mot de passe, Kadratis demande une confirmation. Annulez, et définissez d'abord un mot de passe pour un administrateur, avec **Mot de passe oublié** sur la page de connexion.
3. La carte affiche **Activé : les personnes peuvent se connecter avec Keycloak**. Le bouton est maintenant sur la page de connexion.

Vérifiez-le dans une fenêtre privée : ouvrez l'adresse de l'espace de travail, cliquez sur le bouton et connectez-vous avec un compte ordinaire. Une personne sans rôle dans Kadratis voit **Accès en attente** : la connexion fonctionne, et la personne attend un rôle. Voir [Ce que deviennent les comptes](#accounts).

## Ce que deviennent les comptes { #accounts }

| La personne qui se connecte | Ce que fait Kadratis |
|-----------------------------|----------------------|
| N'a pas de compte dans Kadratis | Crée un compte avec le rôle **Contact**, qui n'ouvre rien. Les administrateurs reçoivent un e-mail, si l'installation en envoie. Donnez un rôle à la personne dans **[Utilisateurs](../users.md)**, où elle apparaît en **Accès en attente**. |
| A été invitée, ou importée avec le statut `invited`, et n'a pas encore de mot de passe | Relie le compte aussitôt et l'active. La personne a les rôles que vous avez donnés. |
| A déjà un compte avec la même adresse e-mail | Envoie un lien de confirmation à cette adresse. La personne l'ouvre, confirme, puis se connecte de nouveau. Le lien reste valable la durée d'un lien de réinitialisation du mot de passe, 1 heure par défaut. Une autre connexion dans les 5 minutes n'envoie pas de nouvel e-mail. |
| A un compte désactivé, ou un compte au statut **Contact** | Refuse la connexion. |

Bon à savoir :

- Après la première connexion, Kadratis reconnaît la personne à l'identifiant permanent de son compte sur le serveur. Un changement d'adresse e-mail sur le serveur garde le même compte Kadratis. L'adresse dans Kadratis reste la même.
- Le prénom et le nom viennent du serveur quand le compte n'en a pas. Ils restent modifiables dans Kadratis, et le serveur ne les écrase pas.
- Un compte relié garde son mot de passe. La personne peut se connecter des deux façons.
- Tant qu'un compte est relié, **Mot de passe oublié** ne lui envoie rien. Une personne qui connaît son mot de passe peut le changer dans **[Mon compte](../my-account.md)**.
- Pour bloquer une personne, désactivez son compte dans Kadratis : elle est déconnectée aussitôt. Désactiver le compte sur le serveur arrête seulement les prochaines connexions par le serveur. Une session ouverte continue, et un mot de passe fonctionne encore.
- Pour donner des droits dès la première connexion, [invitez la personne](../users.md#invitations) avec **Avec Keycloak** et choisissez ses rôles à l'avance. Sur une installation sans service d'e-mail, chargez les personnes depuis un [fichier d'utilisateurs](../users.md#fichier-csv-des-utilisateurs) avec le statut `invited` et leur rôle.

## Modifier les paramètres { #change }

- **Le nom sur le bouton** : changez-le et cliquez sur **Enregistrer**. La connexion reste ouverte.
- **Un autre champ, ou un nouveau secret client** : utilisez **Enregistrer et tester**. La connexion est fermée dès l'enregistrement des paramètres et jusqu'à la réussite d'un test, puis se rouvre d'elle-même. Les personnes qui ont un mot de passe peuvent se connecter entre-temps.
- **Adresse du serveur** : elle est verrouillée tant que la connexion est activée, car les comptes sont reliés à ce serveur. Pour la changer, déconnectez, puis configurez le nouveau serveur.

**Tester** fonctionne aussi quand la connexion est activée. S'il échoue sur des paramètres inchangés, la connexion reste ouverte.

Chaque changement figure dans l'historique de la page et dans le [Journal d'audit](../audit-log.md), sans le secret.

## Déconnecter { #disconnect }

**Déconnecter** retire le bouton de la page de connexion et supprime les paramètres avec leur secret. Chaque compte relié devient un compte local et garde le mot de passe qu'il a. Avant cela, une confirmation indique combien de comptes ont un mot de passe et combien n'en ont pas. Les personnes qui n'ont que le rôle **Contact** ne sont pas comptées : elles n'ont aucun accès. Voir [Déconnexion](../authentication.md#deconnexion).

Si vous connectez de nouveau un serveur plus tard, saisissez les paramètres de nouveau. Les comptes sont alors reliés comme décrit dans [Ce que deviennent les comptes](#accounts).

Pour des paramètres qui ne sont pas activés, le bouton est **Retirer**. Il les supprime et ne touche à aucun compte.

## Messages { #messages }

### Sur la page Authentification, pendant un test { #messages-test }

La carte ajoute le détail technique entre parenthèses après le message.

| Message | Cause | Que faire |
|---------|-------|-----------|
| **L'adresse du serveur doit commencer par https://. Si c'est le cas de la vôtre, le serveur publie une adresse http pour lui-même : corrigez son adresse publique.** | L'adresse saisie commence par `http://`, ou votre serveur annonce des adresses en `http://`. Le détail nomme l'adresse concernée. | Saisissez l'adresse en `https://`. Si c'est déjà le cas, réglez l'adresse publique de Keycloak (son option `hostname`) sur l'adresse `https://` complète, et vérifiez que votre reverse proxy transmet le protocole. |
| **L'adresse du serveur n'est pas valide. Elle ressemble à https://sso.example.com/realms/company.** | L'adresse est incomplète, ou contient un nom d'utilisateur et un mot de passe. | Copiez de nouveau l'adresse, comme à l'[étape 4](#settings). |
| **L'adresse du serveur mène à un réseau privé, inaccessible depuis ici. Utilisez une adresse publique.** | Dans le cloud, le nom du serveur mène à une adresse interne. | Publiez le serveur sur Internet, ou utilisez son nom public. |
| **Le nom du serveur est inconnu. Vérifiez l'adresse du serveur.** | Kadratis ne trouve pas le nom du serveur. | Vérifiez l'orthographe. Sur site, vérifiez que le conteneur de l'API résout le nom, avec la commande de [Avant de commencer](#on-premise-prerequisites). |
| **Le serveur est injoignable. Vérifiez l'adresse du serveur et le réseau entre les deux serveurs.** | La connexion est refusée ou coupée. | Vérifiez que le serveur fonctionne, son port, et le pare-feu entre Kadratis et le serveur. |
| **Le serveur n'a pas répondu à temps.** | Aucune réponse après 10 secondes : un serveur lent, ou un pare-feu qui ignore les demandes. | Vérifiez la charge du serveur et le pare-feu, puis testez de nouveau. |
| **Le certificat du serveur n'est pas accepté. Il doit être valide et signé par une autorité connue de cette installation.** | Le détail précise : `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` ou `SELF_SIGNED_CERT_IN_CHAIN` pour une autorité inconnue, `CERT_HAS_EXPIRED` pour un certificat expiré, `ERR_TLS_CERT_ALTNAME_INVALID` pour un certificat établi pour un autre nom. | Autorité inconnue, sur site : donnez son certificat à l'API, voir [Avant de commencer](#on-premise-prerequisites). Dans le cloud : utilisez un certificat d'une autorité publique. Sinon, renouvelez le certificat, ou utilisez le nom pour lequel il a été établi. |
| **Aucune configuration OpenID Connect à cette adresse. Vérifiez l'adresse du serveur : avec Keycloak, elle se termine par /realms/ et le nom du realm.** | L'adresse répond, mais ce n'est pas celle d'un realm. `HTTP 404` indique souvent un nom de realm erroné. | Vérifiez le nom du realm, avec ses majuscules et ses minuscules. Si votre Keycloak répond sous `/auth`, gardez-le : `https://sso.example.com/auth/realms/company`. |
| **Le serveur publie une autre adresse pour lui-même. Saisissez celle-ci comme adresse du serveur.** | Vous avez saisi un autre nom du même serveur, par exemple un nom interne. Le détail donne l'adresse que le serveur annonce. | Saisissez l'adresse du détail. Si elle est fausse, corrigez l'adresse publique dans Keycloak. |
| **Le serveur signe avec un algorithme qui n'est pas accepté. Choisissez RS256, PS256 ou ES256 pour ce client.** | Le client signe ses jetons avec un secret partagé (HS256), ou avec un algorithme que Kadratis n'accepte pas. | Dans Keycloak, ouvrez le client, onglet **Advanced**, et choisissez **RS256** comme **ID token signature algorithm**. |
| **Le serveur a refusé l'ID client ou le secret client. Vérifiez les deux.** | ID client erroné, secret erroné ou renouvelé ou client désactivé. | Copiez de nouveau le **Client ID** et le **Client Secret**. Vérifiez que le client est activé. |
| **Le serveur n'autorise pas ce client à ouvrir sa page de connexion. Dans Keycloak, cochez Standard flow sur le client.** | La page de connexion du serveur est désactivée pour ce client. | Dans Keycloak, ouvrez le client, onglet **Settings**, cochez **Standard flow** et enregistrez. |
| **Le serveur n'accepte pas l'adresse de retour. Ajoutez au client celle affichée ici.** | L'adresse de retour manque dans le client, ou est écrite autrement. | Collez l'adresse du détail dans **Valid redirect URIs** et enregistrez le client. |
| **Le serveur a refusé les scopes. Vérifiez-les, ou videz le champ pour utiliser la valeur par défaut.** | Un scope n'existe pas sur le serveur, ou n'est pas donné à ce client. | Videz **Scopes**. Dans Keycloak, vérifiez que `profile` et `email` figurent dans l'onglet **Client scopes** du client. |
| **Le serveur a refusé la connexion.** | Le serveur a refusé pour une raison qui lui est propre, donnée dans le détail. Par exemple, la personne a annulé. | Suivez le détail, et consultez les événements du serveur. |
| **La réponse du serveur n'est pas valable pour ce client. Vérifiez l'adresse du serveur et l'ID client.** | La réponse a été établie pour un autre client, un autre serveur ou une autre connexion. | Vérifiez l'adresse et l'ID client, puis testez de nouveau. |
| **Les horloges des deux serveurs sont trop décalées. Mettez les deux à l'heure.** | Plus de 60 secondes entre les deux serveurs. Le détail donne l'écart. | Activez la synchronisation de l'heure (NTP) sur les deux serveurs. |
| **Le serveur n'a pas donné d'adresse e-mail. Vérifiez le champ de l'e-mail et les scopes, et que ce compte a une adresse.** | Le compte avec lequel vous vous êtes connecté n'a pas d'adresse, ou l'adresse est dans un autre champ. Le détail donne le champ que Kadratis a lu. | Remplissez **Email** sur le compte. Si l'adresse est dans un autre champ de **Champs reçus**, saisissez le nom de ce champ dans **Champ de l'e-mail**. |
| **Le champ de l'e-mail ne contient pas une adresse e-mail. Choisissez un autre champ.** | Le champ contient autre chose, par exemple un nom d'utilisateur. | Corrigez **Champ de l'e-mail**, ou videz-le pour lire `email`. |
| **Le serveur indique que cette adresse e-mail n'est pas vérifiée. Faites-la vérifier sur le serveur, ou désactivez « Accepter seulement les adresses e-mail vérifiées ».** | Le serveur marque l'adresse comme non vérifiée, ou ne le précise pas. Avec un autre **Champ de l'e-mail**, son adresse diffère de celle de `email`. | Voir l'[étape 3](#keycloak-accounts). |
| **Le test a expiré, ou s'est terminé dans un autre navigateur. Relancez-le.** | Plus de 10 minutes sur la page du serveur, un retour dans un autre navigateur, ou une page du test ouverte une seconde fois. Sur site, cela arrive aussi quand vous ouvrez Kadratis à une autre adresse que `APP_BASE_URL`. | Ouvrez Kadratis à son adresse habituelle et relancez le test. |
| **Les paramètres ont changé pendant le test. Relancez-le.** | Quelqu'un a enregistré les paramètres pendant votre connexion. | Relancez le test. |
| **La connexion n'a pas abouti. Réessayez.** | Une réponse inattendue. | Testez de nouveau. Si le problème persiste, notez le détail et contactez le support. |

### Sur la page Authentification, à l'enregistrement ou à l'activation { #messages-save }

| Message | Cause | Que faire |
|---------|-------|-----------|
| **Pour enregistrer le secret client, ajoutez SETTINGS_ENCRYPTION_SECRET au fichier de configuration, puis redémarrez.** | Sur site, l'installation n'a pas de secret de chiffrement. | Voir [Avant de commencer](#on-premise-prerequisites). |
| **Le nom affiché sur le bouton, l'adresse du serveur et l'ID client sont obligatoires.** | L'un de ces champs est vide. | Remplissez-le. |
| **Saisissez le secret client.** | Aucun secret n'est enregistré pour ce serveur. | Saisissez le secret client. |
| **L'adresse a changé : saisissez de nouveau cette valeur.** | Vous avez changé l'adresse du serveur. Le secret enregistré n'est envoyé qu'au serveur pour lequel il a été saisi. | Saisissez le secret client du nouveau serveur. |
| **Le secret client enregistré n'est plus lisible. Saisissez-le de nouveau.** | `SETTINGS_ENCRYPTION_SECRET` a changé depuis l'enregistrement du secret. | Saisissez de nouveau le secret client, ou remettez l'ancienne valeur. |
| **Saisissez les scopes comme des mots séparés par des espaces, par exemple openid profile email.** | Le champ contient un caractère interdit, par exemple un guillemet. | Videz le champ, ou corrigez-le. |
| **Déconnectez avant de changer l'adresse du serveur.** | La connexion est activée. | Voir [Modifier les paramètres](#change). |
| **Enregistrez d'abord les paramètres.** | Les paramètres ont été retirés entre-temps. | Saisissez-les et enregistrez-les de nouveau. |
| **Testez d'abord les paramètres enregistrés.** | Les paramètres ont changé depuis le dernier test réussi. | Cliquez sur **Tester**. |
| **Cet espace de travail utilise déjà un autre fournisseur de connexion. Déconnectez-le d'abord.** | L'espace de travail est connecté à Microsoft Entra ID. | Déconnectez Microsoft Entra ID, puis activez. |
| **Des personnes se connectent avec ces paramètres. Déconnectez d'abord.** | La connexion a été activée entre-temps. | Rechargez la page, puis utilisez **Déconnecter**. |
| **L'authentification unique n'est pas connectée pour cet espace de travail.** | L'espace de travail a été déconnecté entre-temps. | Rechargez la page. |
| **Définissez d'abord un mot de passe d'au moins 8 caractères pour votre propre compte.** | Vous déconnectez, et votre propre compte n'a pas de mot de passe. | Saisissez un mot de passe dans la confirmation. |
| **Les paramètres OpenID Connect n'ont pas pu être chargés.** / **Les paramètres OpenID Connect n'ont pas pu être enregistrés.** / **Le test n'a pas pu démarrer.** / **La connexion n'a pas pu être activée.** | Kadratis n'a pas répondu, ou trop de tests ont été lancés en une minute (10 au plus). | Attendez une minute, rechargez la page et réessayez. |
| **L'adresse de l'application n'est pas configurée. Demandez à votre administrateur de la renseigner.** | Sur site, `APP_BASE_URL` manque. | Voir [Avant de commencer](#on-premise-prerequisites). |

Une invitation peut aussi être refusée avec **Cette connexion n'est pas configurée pour l'espace de travail.** La connexion est désactivée, ou fermée jusqu'à la réussite d'un test. Testez les paramètres, ou invitez la personne avec un mot de passe.

### Sur la page de connexion { #messages-sign-in }

| Message | Cause | Que faire |
|---------|-------|-----------|
| **Un lien de confirmation a été envoyé à {e-mail}. Ouvrez-le pour relier votre compte, puis connectez-vous de nouveau.** | Un compte avec cette adresse existe. Son propriétaire doit confirmer la liaison. | La personne ouvre l'e-mail, confirme, puis se connecte de nouveau. |
| **Votre compte est relié. Vous pouvez maintenant l'utiliser pour vous connecter.** | La liaison est confirmée. | La personne clique sur le bouton de votre serveur. |
| **Ce lien de confirmation a expiré ou a déjà servi. Connectez-vous de nouveau pour en recevoir un autre.** | Le lien est trop ancien, déjà utilisé, ou remplacé par un plus récent. | La personne se connecte de nouveau et ouvre le dernier e-mail. |
| **Votre compte ne peut pas être relié, car cet espace de travail n'envoie pas d'e-mails pour le confirmer. Contactez votre administrateur.** | Un compte avec cette adresse existe, et l'installation n'a pas de service d'e-mail. | Configurez le [service d'e-mail](../email.md). En attendant, la personne se connecte avec son mot de passe. |
| **Ce compte est déjà relié à un autre compte de connexion. Contactez votre administrateur.** | Le compte Kadratis qui a cette adresse est relié à un autre compte du serveur. Cela arrive quand le compte a été recréé sur le serveur. | Dans **[Utilisateurs](../users.md)**, choisissez **Délier de l'authentification unique** dans le menu de la ligne. La personne se connecte de nouveau et confirme par e-mail. |
| **Votre compte n'est pas autorisé à se connecter. Contactez votre administrateur.** | Le compte Kadratis est désactivé, a le statut **Contact**, ou partage son adresse, à la casse près, avec un autre compte. | Activez le compte, ou invitez la personne. Pour deux comptes d'une même adresse, corrigez l'adresse de celui qui ne sert plus. |
| **Le serveur de connexion n'a pas donné d'adresse e-mail utilisable pour votre compte. Contactez votre administrateur.** | Le compte sur le serveur n'a pas d'adresse, ou une adresse non valide. | Corrigez l'adresse sur le serveur. |
| **Le serveur de connexion n'a pas vérifié votre adresse e-mail, qui ne peut donc pas servir à la connexion. Contactez votre administrateur.** | L'adresse n'est pas marquée comme vérifiée sur le serveur. | Voir l'[étape 3](#keycloak-accounts). |
| **Cette connexion a expiré. Réessayez.** | Plus de 10 minutes sur la page du serveur, une page du serveur gardée en favori, ou des paramètres modifiés entre-temps. Sur site, aussi une autre adresse que `APP_BASE_URL`. | La personne ouvre l'adresse de Kadratis et clique de nouveau sur le bouton. |
| **Le serveur de connexion ne répond pas. Réessayez plus tard, ou connectez-vous avec votre mot de passe si vous en avez un.** | Le serveur est arrêté ou injoignable. | Vérifiez le serveur, puis lancez **Tester** sur la page Authentification. |
| **Cette connexion n'est pas configurée pour l'espace de travail. Contactez votre administrateur.** | La connexion a été désactivée, ou fermée pour un changement de paramètres, après l'ouverture de la page. | La personne recharge la page de connexion. Si le bouton a disparu ou si le message revient, vérifiez la carte sur la page Authentification. |
| **La connexion n'a pas abouti. Réessayez ou contactez votre administrateur.** | Toute autre cause : un secret renouvelé, un certificat expiré, une horloge fausse. | Lancez **Tester** sur la page Authentification : il donne la cause. Sur site, le journal de l'API la donne aussi, sur une ligne qui contient `OpenID Connect sign-in refused`. |

Les connexions refusées sont enregistrées dans le [Journal d'audit](../audit-log.md).

### Sur les pages de Keycloak { #messages-keycloak }

Certains refus s'arrêtent sur une page de Keycloak, et Kadratis n'en est pas informé.

| Message | Que faire |
|---------|-----------|
| **Invalid parameter: redirect_uri** | L'adresse de retour manque dans **Valid redirect URIs**. Voir l'[étape 2](#keycloak-client). |
| **Client not found** | L'ID client est erroné, ou le client a été supprimé. |
| La personne ne peut pas se connecter | Le mot de passe ou le compte est à corriger dans Keycloak. |

## Un autre serveur OpenID Connect { #other-servers }

Cette connexion est testée avec Keycloak 26. Un autre serveur fonctionne s'il suit le standard OpenID Connect sur ces points :

- Il publie sa configuration à son adresse suivie de `/.well-known/openid-configuration`, en HTTPS, sans redirection.
- Il accepte le flux par code d'autorisation avec PKCE (S256), pour un client qui a un secret. Le secret est envoyé dans le corps de la demande (`client_secret_post`) ou dans son en-tête (`client_secret_basic`).
- Il signe ses jetons d'identité avec un algorithme RS, PS ou ES : RS256, PS256 ou ES256, ou leurs variantes 384 et 512.
- Il donne une adresse e-mail et `email_verified`, dans le jeton d'identité ou dans sa réponse userinfo.

Déclarez l'adresse de retour sur ce serveur, puis suivez les étapes 4 à 6. Si le serveur n'envoie pas `email_verified`, le test indique que l'adresse n'est pas vérifiée. Lisez la note sur **Accepter seulement les adresses e-mail vérifiées** à l'[étape 4](#settings) avant de désactiver ce paramètre.
