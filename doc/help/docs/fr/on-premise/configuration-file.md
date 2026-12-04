# Fichier de configuration

La page Fichier de configuration montre les variables d'environnement de l'installation, d'où vient chaque valeur et, quand elle n'est pas secrète, la valeur. Elle répond à « quelle valeur Kadratis utilise-t-il ? » sans ouvrir le serveur. La page est en lecture seule. La [Référence de la configuration](configuration-reference.md) décrit chaque variable.

## Où la trouver

- Module : **Administration**
- Chemin : **Administration → Installation → Fichier de configuration**
- Route : `/admin/installation/configuration-file`
- Accès : le rôle **Administrateur** avec accès à toutes les données. Toute autre personne voit la page d'accès refusé.

## Ce que montre la page

La phrase en tête donne la règle : le fichier de configuration est maître. Pour régler une valeur sur une page de Kadratis, retirez sa ligne de `.env` et recréez le conteneur API. Elle donne aussi la date de démarrage de Kadratis : les valeurs du fichier sont celles lues à ce moment.

Les variables sont groupées par sujet (déploiement, adresses, connexion et jetons, base de données, stockage, courriel, etc.). Chaque ligne donne :

- le nom de la variable et sa description, dans votre langue ;
- la valeur qui s'applique ;
- l'origine de la valeur ;
- un lien vers la page qui la règle, quand une page de Kadratis propose le réglage et que vous pouvez l'ouvrir.

| Origine | Signification |
|---------|---------------|
| **Défini dans le fichier** | Le fichier `.env` définit la variable. Aucune page de Kadratis ne peut la changer. |
| **Saisi à l'écran** | La valeur a été saisie sur une page de l'installation (Courriel, Sécurité, la clé de recherche web et les limites de Kad, l'application Microsoft d'Authentification) et le fichier ne la définit pas. |
| **Valeur par défaut** | Ni le fichier ni une page ne la définissent : Kadratis utilise sa valeur par défaut. |

« La valeur du fichier de configuration est illisible et ignorée » sous une ligne signifie que le fichier définit une valeur que Kadratis n'accepte pas, par exemple une durée qu'il ne sait pas lire. La valeur saisie à l'écran, ou la valeur par défaut, s'applique à sa place.

Un ancien nom encore défini dans le fichier (par exemple `PUBLIC_APP_URL`) a sa propre ligne, qui nomme la variable qu'il remplace. Renommez-le dans `.env` lors de votre prochaine modification.

Le champ de filtre au-dessus de la liste garde les variables dont le nom ou la description contient les mots saisis.

## Secrets et identifiants

Le serveur n'envoie jamais ces valeurs à la page :

- les secrets (clés, mots de passe, `JWT_SECRET`, `AWS_SECRET_ACCESS_KEY`, `SMTP_PASSWORD`, ...), définis dans le fichier ou saisis sur une page : la ligne indique **Défini** ou **Non défini** ;
- les adresses qui portent un utilisateur et un mot de passe (`DATABASE_URL`) et l'identifiant de la clé du stockage (`AWS_ACCESS_KEY_ID`) : **Défini** ou **Non défini** également ;
- dans toute autre valeur, tout ce qui suit l'origine d'une adresse (schéma, hôte et port) : ni utilisateur, ni mot de passe, ni chemin, ni paramètres, où peut se trouver une clé ou une signature. Une adresse que la page ne peut pas montrer ainsi (avec un utilisateur, ou sans schéma et avec un `@`) est remplacée par `***`. Une adresse électronique ou un expéditeur (`Nom <adresse>`) reste tel quel.

Les variables que Kadratis ne connaît pas ne sont jamais listées, quel que soit le contenu de l'environnement du serveur.

## Ce qui n'est pas sur la page

Certaines variables sont lues en dehors de l'API et la page ne les liste pas : le port et la destination du conteneur web (`KANAP_WEB_PORT`, `KANAP_API_UPSTREAM`), la version que lance Compose (`KANAP_VERSION`), les variables de Node.js (`NODE_ENV`, `NODE_EXTRA_CA_CERTS`) et les variables de développement et de test. Elles sont décrites dans [Configuration](configuration.md).

## Changer une valeur

Modifiez `.env`, puis recréez le conteneur API :

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml up -d api
```

La page montre les nouvelles valeurs et la nouvelle date de démarrage une fois l'API redémarrée. Pour régler plutôt une valeur sur une page de Kadratis, retirez sa ligne de `.env` et lancez la même commande.
