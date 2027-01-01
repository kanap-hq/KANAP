# Configuration on-premise

Ce guide décrit les variables d'environnement d'une installation on-premise. La [Référence de la configuration](configuration-reference.md) liste chaque variable, avec sa valeur par défaut et le moment où un changement s'applique.
Un modèle complet est disponible dans `infra/.env.onprem.example`. Copiez-le en `.env` à la racine du dépôt et rendez-le lisible par son seul propriétaire (`chmod 600 .env`) : il contient tous les secrets de l'installation.

Une modification de `.env` prend effet quand le conteneur API est recréé. Exécutez ceci après chaque modification :

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml up -d api
```

`docker compose -f infra/compose.onprem.yml restart api` conserve les anciennes valeurs.

**Administration → Installation → Fichier de configuration** montre les valeurs lues par l'API au démarrage et l'origine de chacune, secrets masqués ([Fichier de configuration](configuration-file.md)).

## Requis : mode de déploiement

| Variable | Description | Exemple |
|----------|-------------|---------|
| `DEPLOYMENT_MODE` | **Doit valoir `single-tenant`** pour les déploiements on-premise | `single-tenant` |

Écrivez `single-tenant` ou `multi-tenant`. Laissez la variable non définie pour le mode multi-tenant, le défaut du cloud. Toute autre valeur, y compris une faute telle que `single_tenant`, arrête l'API au démarrage. Le message nomme les valeurs acceptées.

## Facultatif : identité du tenant

| Variable              | Requis   | Défaut            | Description                                                     |
| --------------------- | -------- | ----------------- | --------------------------------------------------------------- |
| `DEFAULT_TENANT_SLUG` | Non      | `default`         | Identifiant interne du tenant (compatible URL, en minuscules)   |
| `DEFAULT_TENANT_NAME` | Non      | `My Organization` | Le nom initial de l'espace de travail, affiché dans l'en-tête, l'onglet du navigateur et les e-mails ([où il apparaît](../branding.md#ou-le-nom-de-lespace-de-travail-apparait)) |
| `DEFAULT_TENANT_LANGUAGE` | Non | `en` | La langue des dimensions analytiques de départ de l'espace de travail : `en`, `fr`, `de` ou `es` |

Au premier démarrage, Kadratis crée un tenant avec ces valeurs. Les valeurs par défaut conviennent à la plupart des déploiements. Une nouvelle installation reçoit aussi le plan comptable IFRS par défaut, défini comme plan par défaut et plan de consolidation (la mise à jour d'une installation existante ne l'ajoute pas).

Définissez-les avant le premier démarrage :

- Modifier `DEFAULT_TENANT_SLUG` par la suite fait créer à Kadratis un second espace de travail, vide, et c'est celui-là qui est servi. Le premier espace de travail reste dans la base de données, hors d'atteinte.
- Modifier `DEFAULT_TENANT_NAME` par la suite n'a aucun effet. Un administrateur modifie le nom de l'espace de travail dans **Administration → Personnalisation**. L'adresse de l'espace de travail reste la même.
- Modifier `DEFAULT_TENANT_LANGUAGE` par la suite n'a aucun effet : les dimensions gardent leurs noms. Vous pouvez les renommer dans **Référentiel > Dimensions analytiques**.

Pour donner à Kadratis l'apparence de votre organisation, définissez son nom, son logo et ses couleurs dans **Administration → Personnalisation**.

## Requis : identifiants administrateur

| Variable | Description | Exemple |
|----------|-------------|---------|
| `ADMIN_EMAIL` | E-mail du premier compte administrateur | `admin@company.com` |
| `ADMIN_PASSWORD` | Mot de passe du premier compte administrateur. Utilisez une valeur qui vous est propre, de 12 caractères ou plus (voir ci-dessous) | `ChangeMe123!` |
| `JWT_SECRET` | Clé de signature des jetons de connexion. Générez-la avec `openssl rand -hex 32` (32 caractères ou plus) | 64 caractères hexadécimaux |
| `APP_BASE_URL` | L'adresse exacte à laquelle les utilisateurs ouvrent Kadratis : schéma, hôte et port lorsqu'il n'est pas standard (utilisée dans chaque lien envoyé par Kadratis) | `https://kadratis.company.com` |
| `CORS_ORIGINS` | L'adresse exacte à laquelle les utilisateurs ouvrent Kadratis, séparées par des virgules s'il y en a plusieurs (origines navigateur autorisées à appeler l'API) | `https://kadratis.company.com` |

**Choisissez le mot de passe administrateur.** La valeur d'exemple du tableau est publiée. Remplacez-la par une valeur qui vous est propre, de 12 caractères ou plus, par exemple la sortie de `openssl rand -base64 18`. Une valeur d'exemple ou une valeur plus courte fait afficher à l'API un avertissement `[SECURITY]` à chaque démarrage, jusqu'à ce que le mot de passe du compte soit changé. Un `JWT_SECRET` de moins de 32 caractères, ou copié d'un exemple, affiche aussi un avertissement `[SECURITY]`.

**Le compte administrateur est créé une seule fois.** Kadratis lit `ADMIN_EMAIL` et `ADMIN_PASSWORD` au premier démarrage et crée le compte. Ensuite :

- Modifier l'une ou l'autre variable ne change rien tant qu'un administrateur actif existe. Changez le mot de passe dans **Mon compte** → **Sécurité**, ou avec **Mot de passe oublié** sur la page de connexion quand l'envoi d'e-mails est configuré.
- S'il ne reste aucun administrateur actif (tous désactivés, ou aucun ne détient le rôle Administrateur), le démarrage suivant rétablit le compte `ADMIN_EMAIL` comme administrateur activé. Son mot de passe existant reste tel quel. Si le compte n'existe pas, il est créé avec `ADMIN_PASSWORD`.
- Si `ADMIN_EMAIL` ou `ADMIN_PASSWORD` est vide, aucun compte n'est créé et le journal n'en dit rien.

**Adresse de l'application (`APP_BASE_URL`).** Les e-mails de réinitialisation de mot de passe et d'invitation, les e-mails de notification, la redirection de connexion Microsoft Entra et les liens des exports partent tous de `APP_BASE_URL`. Écrivez l'adresse exactement comme les utilisateurs la saisissent, avec le port lorsqu'il n'est pas 443 pour HTTPS ou 80 pour HTTP (par exemple `https://kadratis.company.com:8443`). Kadratis ne lit pas les en-têtes `Host` ou `X-Forwarded-Host` d'une requête pour construire ces liens, sauf sur une machine de développement locale (`APP_ENV=development`). Sans `APP_BASE_URL` :

- la réinitialisation de mot de passe, l'invitation et la connexion Microsoft Entra répondent « application URL is not configured: set APP_BASE_URL » ;
- les rappels planifiés sont ignorés, avec une ligne dans le journal de l'API.

**Origines navigateur autorisées (`CORS_ORIGINS`).** `CORS_ORIGINS` détermine quelles adresses web peuvent appeler l'API depuis un navigateur. Saisissez l'adresse exacte : schéma, hôte et port lorsqu'il n'est pas standard.

```bash
# Même adresse que APP_BASE_URL
CORS_ORIGINS=https://kadratis.company.com
```

Kadratis accepte aussi, sans aucune entrée dans `CORS_ORIGINS` :

- l'adresse de l'application (`APP_BASE_URL`) ;
- l'adresse de la requête elle-même : l'hôte et le port de l'adresse du navigateur sont égaux à l'en-tête `Host` qui parvient à Kadratis. Lorsque votre reverse proxy transmet `Host` sans le port, le même nom d'hôte sur n'importe quel port est accepté, sauf avec `APP_ENV=production`. En production, ajoutez l'adresse exacte avec son port à `CORS_ORIGINS`.

Une requête venant de toute autre adresse reçoit une réponse 403, et l'API journalise une ligne `[CORS] Rejected origin` par adresse et par minute. Les requêtes de rafraîchissement de session et de déconnexion suivent la même règle : un rafraîchissement ou une déconnexion envoyé depuis une adresse non autorisée est refusé avec un 403.

Un motif tel que `https://*.company.com` fonctionne sur une installation single-tenant et autorise toute adresse qui lui correspond. L'API affiche un avertissement au démarrage : remplacez le motif par l'adresse exacte.

Si `CORS_ORIGINS` et l'adresse de l'application (`APP_BASE_URL`) manquent tous les deux et que `APP_ENV` n'est pas défini, toutes les origines sont autorisées, et l'API affiche un avertissement au démarrage. Renseignez les deux : `APP_ENV=production` les rend obligatoires.

## Facultatif : mode d'exécution (`APP_ENV`)

| Variable | Description | Défaut |
|----------|-------------|---------|
| `APP_ENV` | Mode d'exécution de l'API : `production`, `development` ou non défini | *non défini* |

`APP_ENV` a trois états :

| État | Valeurs | Ce qui change |
|-------|--------|--------------|
| Production | `production`, `prod` | L'API refuse de démarrer sans `APP_BASE_URL` et `CORS_ORIGINS`. Le cookie de session est toujours marqué Secure : il ne fonctionne donc qu'en HTTPS. |
| Développement | `development`, `dev`, `local`, `test` | Facilités pour un poste de travail : les liens peuvent suivre un hôte de développement local, toutes les origines sont autorisées quand `CORS_ORIGINS` est vide, et `PLATFORM_ADMIN_EMAILS=*` est accepté. Ne l'utilisez pas sur un serveur. |
| Non spécifié | toute autre valeur, ou pas de `APP_ENV` | Les mêmes règles de liens et d'origines qu'en production. Un `APP_BASE_URL` ou un `CORS_ORIGINS` manquant produit un avertissement au démarrage, et l'API démarre quand même. Le cookie de session suit la requête : Secure quand la requête arrive en HTTPS. |

Renseignez `APP_ENV=production` lorsque les utilisateurs accèdent à Kadratis en HTTPS, ce qui est la configuration documentée. Si `NODE_ENV` est défini et `APP_ENV` ne l'est pas, Kadratis lit `NODE_ENV` à la place.

**Contrôles au démarrage.** L'API refuse de démarrer si `DEPLOYMENT_MODE` vaut autre chose que `single-tenant`, `multi-tenant` ou non défini, si `JWT_SECRET` ou `DATABASE_URL` manque ou est vide, et, avec `APP_ENV=production`, si `APP_BASE_URL` ou `CORS_ORIGINS` manque. Avant toute migration, elle contrôle aussi le rôle PostgreSQL de `DATABASE_URL`. Un rôle dédié en `SUPERUSER` ou `BYPASSRLS` est d'abord passé en `NOSUPERUSER NOBYPASSRLS`. Un rôle protégé comme `postgres` doté de l'un de ces attributs arrête le démarrage, et aucune migration ne s'exécute (voir « Requis : base de données » plus bas).

## Ce que le journal de l'API affiche au démarrage

Lisez le journal de l'API après chaque démarrage et après chaque modification de `.env` :

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml logs --no-log-prefix api | grep -E '^\[(entrypoint|VERSION|ENV|CONFIG|SECRETS|RATE-LIMIT|CORS|DB|on-prem|SECURITY|DATA-ACCESS|markdown|cluster|shutdown)\]|WARN|ERROR|successfully started|Email transport'
```

Le filtre garde les lignes ci-dessous et laisse de côté les détails du framework. Sans lui, `docker compose -f infra/compose.onprem.yml logs api` affiche tout. Sur [Kubernetes](installation-kubernetes.md), les lignes des migrations (`[entrypoint] Migrations complete ...`) sont dans le journal du conteneur `migrate` (`kubectl -n kadratis logs deployment/kadratis-api -c migrate`), les autres lignes dans le journal du conteneur `api` (`-c api`).

**Ordre.** Les lignes que Kadratis écrit lui-même (`[entrypoint]`, `[VERSION]`, `[ENV]`, `[SECRETS]`, `[RATE-LIMIT]`, `[CORS]`, `[DB]`, `[on-prem]`, `[SECURITY]`, `[DATA-ACCESS]`, `[markdown]`) viennent en premier. Les lignes du framework (`Starting Nest application...`, e-mail, tâches planifiées, `Nest application successfully started`) suivent. La ligne `[DB] pool budget` vient en dernier. Avec `API_WORKERS` au-dessus de 1, des lignes `[cluster]` nomment les processus de l'API, et les lignes du framework apparaissent une fois par processus. À l'arrêt, des lignes `[shutdown]` disent comment les requêtes en cours se sont terminées.

**Un premier démarrage sans problème** de l'[exemple d'installation](installation-example.md#7-telecharger-et-demarrer) affiche ces lignes, dans cet ordre (la première ligne `[SECRETS]` est raccourcie ici) :

```
[entrypoint] Initializing DB (attempt 1/30) ...
[entrypoint] DB initialized. Running migrations...
[entrypoint] Migrations complete (394 executed).
[VERSION] Kadratis 26.10.8
[ENV] run mode: production
[SECRETS] token families: password-reset=derived-key provisioning=jwt-secret entra-state=derived-key (...)
[SECRETS] Access tokens must carry purpose="access" (legacy untyped access tokens: refused)
[RATE-LIMIT] Client address: taken from X-Forwarded-For behind 1 trusted proxy (RATE_LIMIT_TRUST_PROXY=true)
[CORS] Configured 1 origin pattern(s)
[DB] Connected as PostgreSQL role "kanap" with native RLS enforcement
[on-prem] Default chart of accounts created
[on-prem] Created tenant 'default'
[on-prem] Created administrator account admin@example.internal: the workspace had no active administrator
[on-prem] Created default subscription (On-Prem)
[DATA-ACCESS] data-scoped access not installed (no kanap_data_limited role): nobody can be limited
[markdown] Text processing workers ready
... WARN [EmailService] No outbound email transport configured; email sending is disabled.
... Nest application successfully started
[DB] pool budget: 1 process × 20 connections = 20 of 87 usable (...)
```

Le bloc omet les lignes des migrations : sur une nouvelle installation, quelques centaines de lignes qui commencent par `[Migration]` ou `[migration:` suivent `Running migrations...`. Quelques-unes commencent plutôt par le numéro de leur migration, par exemple `[1854170000000] ...` ou `[migration 1854350000000] ...`. Elles sont informatives. Sur une base neuve, certaines signalent des modifications des données de référence intégrées ou citent un identifiant de tenant qui n'est pas le vôtre : Kadratis conserve un tenant système pour les fonctions de la plateforme. Elles ne demandent aucune action. `...` remplace le préfixe `[Nest]` avec l'identifiant du processus et l'heure, ainsi que la source entre crochets (par exemple `LOG [NestApplication]`). Certaines de ces lignes se terminent par une durée comme `+0ms`. La dernière ligne de la sortie filtrée est `[DB] pool budget ...`. Un journal enregistré dans un fichier peut contenir des codes de couleur comme `[33m`.

La ligne `[DATA-ACCESS]` est normale quand personne n'est limité à une partie des données. Après l'étape facultative de l'[accès aux données par périmètre](installation.md#optional-data-scoped-access), elle indique `data-scoped access available`. Une ligne `data-scoped access unavailable, missing: ...` signale une étape incomplète : relancez-la, puis redémarrez l'API. D'ici là, les personnes limitées sont refusées.

Le nombre de migrations change d'une version à l'autre. Aux démarrages suivants, il vaut `0 executed` (ou le nombre de nouvelles migrations après une mise à jour), et les quatre lignes de création `[on-prem]` laissent la place à `Administrator account ... left unchanged`. La ligne de l'e-mail dépend de vos paramètres : avec un transport d'e-mail, elle indique `LOG [EmailService] Email transport selected: ...` à la place de l'avertissement.

**Lignes à connaître.**

| Ligne | Signification |
|------|---------|
| `[entrypoint] Migrations complete (N executed).` | La base de données est à jour. N est le nombre de migrations exécutées à ce démarrage. |
| `[VERSION] Kadratis <version>` | Informative. La version qu'exécute l'API, la même que le champ `version` de `/api/config/public`. |
| `[entrypoint] DB not ready (attempt N): ... Retrying in 2000ms...` | L'API ne peut pas joindre la base de données. Elle essaie 30 fois, à 2 secondes d'intervalle, puis s'arrête avec `[entrypoint] DB not ready after 30 attempts: ...`. Vérifiez `DATABASE_URL`, les règles PostgreSQL et `sslmode` (voir [Requis : base de données](#requis-base-de-donnees)). |
| `[entrypoint] DATABASE_URL resolves to ... PostgreSQL role ...`, puis `[entrypoint] No migration ran.` | Le rôle applicatif a `SUPERUSER` ou `BYPASSRLS` et Kadratis n'a pas pu les retirer. Le démarrage s'est arrêté avant les migrations. Suivez le message (voir les règles du rôle dans [Requis : base de données](#requis-base-de-donnees)). |
| `[startup] DATABASE_URL resolves to ... PostgreSQL role "..." with ...`, puis l'API se termine avec le code `1` | Le rôle applicatif a `SUPERUSER` ou `BYPASSRLS` (`\du` dans `psql` liste les attributs), et avec `SKIP_MIGRATIONS=true` rien ne les a retirés avant l'API. Faites exécuter par un superutilisateur PostgreSQL la commande `ALTER ROLE ... NOSUPERUSER NOBYPASSRLS` que donne le message, ou exécutez l'étape de migration, qui les retire d'un rôle qui a `SUPERUSER` : un rôle qui n'a que `BYPASSRLS` ne peut pas le retirer lui-même. Pour `postgres` ou un autre rôle d'administration du cluster, utilisez un rôle applicatif dédié. |
| `[entrypoint] A migration failed, not retried: ...` | Les lignes suivantes donnent l'explication de PostgreSQL quand il en fournit une (`[entrypoint] Detail: ...`, `[entrypoint] Hint: ...`) et l'instruction SQL en échec (`[entrypoint] Failed statement: ...`). Les migrations en attente ont été annulées : aucune d'elles n'est appliquée. Corrigez la cause ou déployez la version précédente. |
| `[ENV] run mode: ...` | Toujours affichée. Indique le mode dans lequel l'API s'exécute : `development`, `production` ou `unspecified`. |
| `[ENV] APP_ENV is not set: production rules apply to links, browser origins and platform administration. Set APP_ENV=production (or development on a workstation).` | Affichée en mode non spécifié (le message montre la valeur quand `APP_ENV` contient autre chose). Renseignez `APP_ENV=production` si les utilisateurs accèdent à Kadratis en HTTPS. |
| `[CONFIG] APP_BASE_URL is not set: ...` | Les e-mails de réinitialisation de mot de passe et d'invitation, les liens des notifications et les redirections de connexion sont refusés. Renseignez `APP_BASE_URL`. |
| `[CONFIG] APP_BASE_URL is not a valid http(s) address: ...` | La valeur n'est pas une adresse web. Écrivez-la avec `https://` ou `http://`. |
| `[SECRETS] token families: ...` et `[SECRETS] Access tokens must carry purpose="access" ...` | Informatives. Elles indiquent d'où vient chaque clé de signature (jamais sa valeur). Rien à faire. |
| `[RATE-LIMIT] Client address: ... (RATE_LIMIT_TRUST_PROXY=true)` | Informative. Indique comment Kadratis trouve l'adresse du client. |
| `[RATE-LIMIT] Client address: ... (RATE_LIMIT_TRUST_PROXY not set, single-tenant default; ...)` | Un avertissement. `RATE_LIMIT_TRUST_PROXY` n'est pas défini. Définissez-le (voir [Facultatif : avancé](#facultatif-avance)). |
| `[CORS] Configured N origin pattern(s)` | Informative. N est le nombre d'entrées de `CORS_ORIGINS`. |
| `[CORS] CORS_ORIGINS is not set: browsers are allowed only from APP_BASE_URL and from the address of each request. ...` | Renseignez `CORS_ORIGINS` avec l'adresse exacte ouverte par les utilisateurs. |
| `[CORS] CORS_ORIGINS and APP_BASE_URL are not set: browsers are allowed from every origin. ...` | Renseignez les deux. Seules les adresses configurées sont alors autorisées. |
| `[CORS] CORS_ORIGINS entry ... is a pattern: it allows every address that matches it. ...` | Remplacez le motif par l'adresse exacte. |
| `[DB] Connected as PostgreSQL role "kanap" with native RLS enforcement` | Informative. L'API utilise le rôle applicatif. |
| `[on-prem] Default chart of accounts created`, `[on-prem] Created tenant '...'`, `[on-prem] Created administrator account ...`, `[on-prem] Created default subscription (On-Prem)` | Premier démarrage uniquement. |
| `[on-prem] Administrator account ... left unchanged: the workspace has an active administrator` | Démarrages suivants. Rien à faire. |
| `[on-prem] Restored ... as an enabled administrator: the workspace had no active administrator (password unchanged)` | Un avertissement. Il ne restait aucun administrateur actif : Kadratis a donc rétabli le compte `ADMIN_EMAIL`. |
| `[SECURITY] JWT_SECRET is shorter than 32 characters. ...` | Définissez une valeur aléatoire plus longue (`openssl rand -hex 32`) et recréez l'API : tout le monde se reconnecte et les liens de réinitialisation de mot de passe en attente cessent de fonctionner. |
| `[SECURITY] JWT_SECRET is an example value from the documentation. ...` | Définissez une valeur aléatoire qui vous est propre (`openssl rand -hex 32`) et recréez l'API : tout le monde se reconnecte et les liens de réinitialisation de mot de passe en attente cessent de fonctionner. |
| `[SECURITY] The account of ADMIN_EMAIL still has the password from ADMIN_PASSWORD, which is an example value from the documentation or shorter than 12 characters. ...` | Changez le mot de passe de l'administrateur dans l'application, ou suivez [Réinitialisation du mot de passe](operations.md#reinitialisation-du-mot-de-passe). La ligne disparaît une fois le mot de passe changé. |
| `[markdown] Text processing workers ready` | Informative. L'API peut enregistrer les textes mis en forme (descriptions, commentaires). Quand la ligne indique `the text processing workers could not start` à la place, l'API refuse d'enregistrer les textes mis en forme et réessaie toutes les quelques secondes : les lignes qui la précèdent en donnent la raison. |
| `LOG [EmailService] Email transport selected: smtp (<host>:<port>, secure=false)` | L'e-mail est actif, via le relais SMTP indiqué. `secure=true` signifie TLS implicite (`SMTP_SECURE`). Avec Resend, la ligne se termine par `selected: resend`. Pour le tester, voir [Tester l'envoi des e-mails](#tester-lenvoi-des-e-mails). |
| `WARN [EmailService] No outbound email transport configured; email sending is disabled.` | Aucun transport d'e-mail n'est défini. Les invitations, la réinitialisation de mot de passe et les notifications n'envoient rien. Voir [Facultatif : e-mail via SMTP](#facultatif-e-mail-via-smtp-single-tenant-on-premise-uniquement). |
| `[DB] pool budget: ...` | Informative. Un avertissement `pool budget exceeded` signifie que `API_WORKERS` × `DB_POOL_MAX` est trop élevé pour le `max_connections` de PostgreSQL. |

## Mise à jour d'une installation antérieure à la version 26.10.1

La première version officielle, 26.10.1, change la façon dont Kadratis construit les liens et les origines navigateur qu'il accepte. Avant de mettre à jour une installation plus ancienne, vérifiez votre fichier `.env` :

1. Renseignez `APP_BASE_URL` avec l'adresse exacte ouverte par les utilisateurs (schéma, hôte et port lorsqu'il n'est pas standard). C'est la seule source des liens des e-mails, des redirections de connexion et des exports. Les en-têtes de la requête ne les modifient plus. Sans elle, la réinitialisation de mot de passe, l'invitation et la connexion Microsoft Entra cessent de fonctionner, et les rappels planifiés sont ignorés.
2. Mettez cette adresse exacte dans `CORS_ORIGINS`, à la place de tout motif. Si votre proxy ne conserve pas l'en-tête `Host`, ou si l'adresse utilise un port non standard, l'origine exacte avec son port est obligatoire.
3. Renseignez `APP_ENV=production` uniquement si les utilisateurs accèdent à Kadratis en HTTPS. Le cookie de session porte alors toujours l'attribut Secure, et l'API refuse de démarrer sans `APP_BASE_URL` et `CORS_ORIGINS`.
4. Après la mise à jour, lisez les lignes `[ENV]`, `[CONFIG]` et `[CORS]` du journal de l'API et corrigez chaque avertissement.
5. Les requêtes de rafraîchissement de session et de déconnexion venant d'une adresse non autorisée reçoivent désormais un 403, et `PLATFORM_ADMIN_EMAILS=*` n'est accepté que lorsque `APP_ENV` a une valeur de développement.

Autres changements visibles :

- Si `APP_BASE_URL` commence par `app.`, la connexion Microsoft Entra et les liens de la base de connaissances utilisent l'adresse exactement telle que configurée.
- Sans `CORS_ORIGINS` ni adresse de l'application, et avec `APP_ENV` non défini, rien ne change : toutes les origines restent autorisées et l'API affiche un avertissement.
- Sans `CORS_ORIGINS` mais avec une adresse de l'application, hors développement, seules l'adresse de l'application et l'adresse de la requête sont autorisées (auparavant : toutes les origines).
- L'e-mail de test de la revue hebdomadaire renvoie une erreur quand aucune adresse de l'application n'est configurée.

## Requis : base de données

| Variable | Description | Exemple |
|----------|-------------|---------|
| `DATABASE_URL` | Chaîne de connexion PostgreSQL | `postgres://kanap:<password>@host.docker.internal:5432/kanap?sslmode=disable` |

**Exigences pour la base de données :**

- PostgreSQL 16 ou plus récent (16 et 18 sont testés)
- Extensions : `citext`, `pgcrypto`, `uuid-ossp`, `pg_trgm`, `unaccent`. Sur PostgreSQL 16, ces cinq extensions sont des extensions de confiance (trusted) : les migrations les créent quand le rôle applicatif possède la base de données ou y a le droit `CREATE`. Sinon, créez-les d'avance avec un rôle qui a ce droit. Un service PostgreSQL managé peut lister les extensions qu'il autorise : autorisez d'abord ces cinq.
- L'utilisateur a besoin des droits CREATE TABLE / ALTER TABLE pour les migrations
- Recommandé : une base de données dédiée
- `DATABASE_URL` doit utiliser un rôle applicatif dédié
- Recommandé : créer dès le départ le rôle applicatif en `NOSUPERUSER NOBYPASSRLS`

**Mise en place de la base de données (exemple) :**

```sql
-- 1. Create database and dedicated app role
--    (ALL PRIVILEGES includes CREATE: the migrations create the extensions)
CREATE DATABASE kanap;
CREATE USER kanap WITH PASSWORD '<password>' NOSUPERUSER NOBYPASSRLS;
GRANT ALL PRIVILEGES ON DATABASE kanap TO kanap;

-- 2. Connect to kanap database and grant schema permissions (for migrations)
\c kanap
GRANT ALL ON SCHEMA public TO kanap;
```

À chaque démarrage, avant les migrations, Kadratis passe le rôle applicatif en `NOSUPERUSER NOBYPASSRLS` s'il a, ou retrouve, l'un de ces attributs. Si `DATABASE_URL` pointe vers un rôle d'administration du cluster protégé (`postgres`, un nom qui commence par `pg_` ou le rôle qui a créé le cluster) doté de l'un de ces attributs, le démarrage s'arrête avant les migrations et vous devez passer à un rôle applicatif dédié. Si PostgreSQL refuse le changement, par exemple pour un rôle `BYPASSRLS` qui n'est pas superutilisateur, le démarrage s'arrête aussi avant les migrations. Le journal donne alors la commande `ALTER ROLE "<role>" NOSUPERUSER NOBYPASSRLS` à exécuter en tant que superutilisateur PostgreSQL.

**Le mot de passe dans l'URL.** Le mot de passe fait partie de l'URL. Un mot de passe qui contient `@ : / # ?` ou `%` casse l'URL, sauf si vous encodez ces caractères en pourcentage. Générez plutôt le mot de passe avec `openssl rand -hex 24` : les lettres et les chiffres n'ont besoin d'aucun encodage. Il en va de même pour tout secret que vous placez dans une URL.

**Chiffrement de la connexion (`sslmode`).** La fin de l'URL indique comment l'API communique avec PostgreSQL :

| Valeur | À utiliser quand |
|-------|-------------|
| `sslmode=disable` | PostgreSQL s'exécute sur le même serveur que Kadratis (l'exemple d'installation). Le trafic reste sur le serveur. |
| `sslmode=require` | PostgreSQL est un serveur distinct ou un service managé dont le certificat provient d'une autorité publique. L'API vérifie le certificat. |
| `sslmode=no-verify` | La connexion est chiffrée, mais l'API ne vérifie pas le certificat. Utilisez-la pour un certificat privé ou auto-signé. |

`require` vérifie entièrement le certificat. Un serveur avec un certificat privé ou auto-signé empêche alors l'API de démarrer : elle essaie 30 fois puis s'arrête. Si l'autorité de votre entreprise a signé ce certificat, faites en sorte que l'API fasse confiance à l'autorité (voir [Certificats d'une autorité interne](#facultatif-certificats-dune-autorite-interne)) et gardez `require`. Sinon, utilisez `no-verify`. Sans aucun `sslmode`, la connexion n'est pas chiffrée.

## Requis : stockage

| Variable | Description | Exemple |
|----------|-------------|---------|
| `S3_ENDPOINT` | Point d'accès compatible S3 | `https://s3.amazonaws.com` |
| `S3_BUCKET` | Nom du bucket (doit exister) | `kanap-files` |
| `S3_REGION` | Région | `us-east-1` |
| `AWS_ACCESS_KEY_ID` | Clé d'accès | `AKIA...` |
| `AWS_SECRET_ACCESS_KEY` | Clé secrète | `secret` |
| `S3_FORCE_PATH_STYLE` | `true` pour RustFS, MinIO, Garage et la plupart des stockages auto-hébergés ; `false` pour AWS S3 et Cloudflare R2 | `false` |

**Région.** Sans `S3_REGION`, Kadratis utilise `nbg1`. Utilisez `us-east-1` avec RustFS. Un fournisseur peut exiger sa propre région (celle qu'il affiche dans sa console). Avec Garage, la région doit être celle définie dans sa configuration. Une région erronée produit des erreurs comme « Authorization header malformed ».

**Exigences pour le bucket :**

- Créez le bucket avant de démarrer Kadratis (il n'est pas créé automatiquement). Un `S3_BUCKET` absent est nommé dans un avertissement `[CONFIG]` au démarrage. Un bucket qui n'existe pas dans le stockage se révèle encore au premier envoi ou téléchargement.
- Kadratis appelle `PutObject`, `GetObject`, `HeadObject`, `DeleteObject` et `ListObjectsV2`, le tout sur ce seul bucket. Il ne construit aucun lien présigné. Les autorisations correspondantes sont `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` et `s3:ListBucket`.

**Chiffrement au repos.** Kadratis demande au stockage de chiffrer chaque envoi (chiffrement côté serveur `AES256`). Un stockage qui ne le prend pas en charge fait écrire à l'API l'avertissement `PutObject fallback used: provider rejected explicit SSE header; upload retried without SSE request header`, et le fichier est conservé tel qu'envoyé. RustFS accepte la demande quand `RUSTFS_SSE_S3_MASTER_KEY` est défini, ce que fait l'[exemple d'installation](installation-example.md#5-stockage-objet-rustfs). Conservez cette clé avec la sauvegarde de votre configuration : les fichiers chiffrés avec elle sont illisibles sans elle.

Kadratis utilise le client S3 du SDK AWS v3 ; tout fournisseur au comportement compatible S3 est pris en charge.

**Stockages compatibles :**

- RustFS (`S3_ENDPOINT=http://host.docker.internal:9000`, `S3_FORCE_PATH_STYLE=true`), utilisé dans l'exemple d'installation
- AWS S3 (`S3_ENDPOINT=https://s3.amazonaws.com`, `S3_FORCE_PATH_STYLE=false`)
- Cloudflare R2 (`https://<account>.r2.cloudflarestorage.com`)
- Hetzner Object Storage (`https://<region>.your-objectstorage.com`)
- Garage (`S3_FORCE_PATH_STYLE=true`, région telle que définie dans sa configuration)
- Un MinIO existant (`S3_FORCE_PATH_STYLE=true`). MinIO ne publie plus de nouveaux téléchargements ni de nouvelles images : les nouvelles installations utilisent donc un autre stockage. Une installation qui utilise déjà MinIO continue de fonctionner avec Kadratis : rien à changer.

## Facultatif : e-mail via Resend

Vous pouvez régler Resend sur la page [Courriel](../email.md) (**Administration → Installation → Courriel**) au lieu du fichier. Dès que le fichier définit l'une des deux variables ci-dessous, la page affiche les paramètres Resend verrouillés et c'est le fichier qui choisit le fournisseur.

| Variable | Description | Exemple |
|----------|-------------|---------|
| `RESEND_API_KEY` | Clé d'API Resend | `re_xxxxx` |
| `RESEND_FROM_EMAIL` | Adresse d'expédition. Renseignez une adresse que votre compte Resend est autorisé à utiliser : sans elle, le courrier part d'une adresse Kadratis. | `Kadratis <noreply@company.com>` |

Sans cette configuration, Kadratis peut quand même envoyer des e-mails par SMTP dans les déploiements single-tenant. Si ni Resend ni SMTP n'est configuré, dans le fichier ou sur la page Courriel, les fonctions d'e-mail sont désactivées, y compris les invitations d'utilisateurs et la réinitialisation de mot de passe. Voir [Réinitialisation du mot de passe](operations.md#reinitialisation-du-mot-de-passe) pour la solution de secours.

## Facultatif : e-mail via SMTP (single-tenant / on-premise uniquement)

SMTP n'est pris en charge qu'avec `DEPLOYMENT_MODE=single-tenant`. Les déploiements multi-tenant / cloud continuent d'utiliser Resend.

Vous pouvez régler le serveur SMTP sur la page [Courriel](../email.md) (**Administration → Installation → Courriel**) au lieu du fichier, sans redémarrage. Dès que le fichier définit l'une des variables ci-dessous, la page affiche tout le serveur SMTP verrouillé et c'est le fichier qui choisit le fournisseur. Un mot de passe saisi sur la page nécessite `SETTINGS_ENCRYPTION_SECRET` (voir [Facultatif : fonctions d'IA](#facultatif-fonctions-dia)).

| Variable        | Description                          | Exemple                       |
| --------------- | ------------------------------------ | ----------------------------- |
| `SMTP_HOST`     | Nom d'hôte du serveur SMTP           | `smtp.company.com`            |
| `SMTP_PORT`     | Port SMTP                            | `587`                         |
| `SMTP_USER`     | Nom d'utilisateur SMTP               | `kanap`                       |
| `SMTP_PASSWORD` | Mot de passe SMTP                    | `secret`                      |
| `SMTP_FROM`     | Adresse d'expédition                 | `Kadratis <noreply@company.com>` |
| `SMTP_SECURE`   | `true` pour TLS implicite (465), `false` pour STARTTLS ou une connexion simple (587/25) | `false` |

Remarques :

- `SMTP_HOST` et `SMTP_FROM` sont tous deux requis. Avec un seul des deux, SMTP reste désactivé.
- `SMTP_USER` et `SMTP_PASSWORD` vont ensemble : renseignez les deux, ou laissez les deux vides pour les relais qui font confiance à l'hôte ou à l'IP source. En renseigner un seul empêche l'API de démarrer.
- Si `SMTP_SECURE` n'est pas défini, Kadratis utilise `true` par défaut pour le port `465` et `false` sinon.
- Si le fichier configure à la fois SMTP et Resend en mode single-tenant, SMTP est prioritaire. Sur la page Courriel, c'est **Envoi par** qui choisit.
- `SMTP_FROM` doit être une adresse que votre serveur SMTP est autorisé à utiliser comme expéditeur.
- Un relais sur le serveur Kadratis lui-même : renseignez `SMTP_HOST=host.docker.internal`, qui est le chemin par lequel le conteneur API atteint le serveur. Le relais doit écouter sur l'adresse du bridge Docker (`172.17.0.1` par défaut). Un relais installé sur le serveur a aussi besoin d'une règle de pare-feu qui autorise son port depuis les réseaux Docker (voir la commande ci-dessous). Un relais exécuté comme conteneur Docker avec un port publié n'en a pas besoin.
- L'adresse `172.17.0.1` n'existe qu'une fois Docker démarré. Un relais installé sur le serveur qui écoute sur cette adresse doit démarrer après Docker, comme le stockage dans l'[exemple d'installation](installation-example.md#5-stockage-objet-rustfs). Avec systemd, créez le fichier `/etc/systemd/system/<relay service>.service.d/override.conf` (le nom du service du relais à la place de `<relay service>`) avec deux lignes, `[Unit]` puis `After=docker.service`, et lancez `sudo systemctl daemon-reload`.
- Un relais dont le certificat TLS provient de l'autorité de votre entreprise a besoin de cette autorité : voir [Certificats d'une autorité interne](#facultatif-certificats-dune-autorite-interne).
- Si le courrier sort de votre réseau, configurez SPF, DKIM et DMARC sur le domaine expéditeur avec votre administrateur de messagerie ou votre fournisseur.

**Profils SMTP courants**

Relais interne sans authentification :

```env
SMTP_HOST=mail.company.local
SMTP_PORT=25
SMTP_SECURE=false
SMTP_FROM=Kadratis <noreply@company.com>
```

Relais ou fournisseur avec authentification :

```env
SMTP_HOST=smtp.company.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=noreply@company.com
SMTP_PASSWORD=secret
SMTP_FROM=Kadratis <noreply@company.com>
```

Soumission SMTP Microsoft 365 :

```env
SMTP_HOST=smtp.office365.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=noreply@company.com
SMTP_PASSWORD=secret
SMTP_FROM=Kadratis <noreply@company.com>
```

N'utilisez le profil Microsoft 365 que si SMTP AUTH est autorisé pour la boîte aux lettres et pour le tenant.

**Un relais sur le serveur Kadratis.** Autorisez le conteneur API à le joindre. Indiquez le port de votre relais dans la première ligne :

```bash
SMTP_PORT=25   # le SMTP_PORT de .env
sudo ufw allow from 172.16.0.0/12 to any port "$SMTP_PORT" proto tcp
```

Cette règle concerne un relais installé sur le serveur. Un relais qui s'exécute dans un conteneur Docker avec un port publié n'a besoin d'aucune règle : Docker publie ses ports en dehors de `ufw`.

### Tester l'envoi des e-mails

Après une modification des variables d'e-mail du fichier, recréez l'API (`docker compose -f infra/compose.onprem.yml up -d api`). Le journal de l'API affiche alors `Email transport selected` (voir [Ce que le journal de l'API affiche au démarrage](#ce-que-le-journal-de-lapi-affiche-au-demarrage)). Une modification faite sur la page Courriel s'applique aussitôt.

Pour envoyer un message de test, ouvrez **Administration → Installation → Courriel** et choisissez **Tester** sur la carte de votre fournisseur. Kadratis envoie un message à votre propre adresse de connexion, avec les valeurs de la carte, et indique sur la carte la raison d'un échec. Voir [Tester](../email.md#tester).

Quand l'envoi d'une invitation ou d'une réinitialisation de mot de passe échoue, le message n'arrive pas et le journal de l'API contient une ligne `ERROR` avec la raison. Pour un relais dont l'API ne reconnaît pas le certificat, la raison est `unable to verify the first certificate` (ou `self-signed certificate`) et le code est `ESOCKET`. L'API ne fait pas confiance à l'autorité qui a signé le certificat du relais : voir [Certificats d'une autorité interne](#facultatif-certificats-dune-autorite-interne). Installer l'autorité sur le serveur lui-même ne change rien pour le conteneur.

## Facultatif : certificats d'une autorité interne

L'API vérifie le certificat de chaque serveur qu'elle joint en TLS. Votre relais SMTP, un serveur PostgreSQL avec `sslmode=require` ou un stockage S3 en HTTPS peuvent utiliser un certificat signé par l'autorité propre à votre entreprise. L'API refuse alors la connexion tant qu'elle ne fait pas confiance à cette autorité. Donnez-lui le certificat de l'autorité, sous forme de fichier PEM :

```bash
cd /opt/kanap
cp /path/to/company-ca.pem infra/certs/company-ca.pem
chmod 644 infra/certs/company-ca.pem
echo 'NODE_EXTRA_CA_CERTS=/etc/kanap/certs/company-ca.pem' >> .env
docker compose -f infra/compose.onprem.yml up -d api
```

- Le fichier contient l'autorité racine, suivie des autorités intermédiaires lorsque vos serveurs ne les envoient pas. Mettez-y uniquement des certificats, aucune clé privée.
- Le mode `644` permet à l'API de lire le fichier. Le certificat d'une autorité est public.
- Git ignore les fichiers de `infra/certs/` : une mise à jour les laisse donc en place.
- Votre autorité s'ajoute aux autorités publiques : les connexions aux services publics continuent de fonctionner.

Vérifiez que l'API lit le fichier :

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml exec -T api node -e 'require("tls").createSecureContext()' </dev/null
```

La commande n'affiche rien quand tout va bien. Une ligne qui commence par `Warning: Ignoring extra certs from` signifie que l'API ne peut pas lire le fichier : vérifiez le chemin dans `.env`, le nom du fichier et son mode. Le journal de l'API affiche la même ligne après sa première connexion TLS.

## Facultatif : SSO Entra

Voir le guide dédié : [SSO Microsoft Entra](sso-entra.md).

Il couvre l'enregistrement d'application, les autorisations déléguées et d'application, et la synchronisation quotidienne de l'annuaire qui actualise les attributs des utilisateurs et désactive les comptes retirés de l'annuaire. Les variables sont `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `ENTRA_AUTHORITY` et `ENTRA_REDIRECT_URI` ; les quatre sont nécessaires. Elles peuvent aussi être saisies sur **Administration → Authentification**, et le fichier l'emporte sur la page. Quand le fichier en définit certaines mais pas toutes, l'API nomme celles qui manquent dans un avertissement `[CONFIG]` au démarrage. Sans `ENTRA_REDIRECT_URI`, l'URI de redirection est `APP_BASE_URL` suivi de `/api/auth/entra/callback`. L'API a besoin d'un accès sortant vers `login.microsoftonline.com` et `graph.microsoft.com`.

## Facultatif : SSO OpenID Connect

Voir le guide dédié : [SSO OpenID Connect](sso-openid-connect.md).

Les personnes se connectent avec votre propre serveur OpenID Connect, par exemple Keycloak. Tout se règle sur **Administration → Authentification** : aucune variable ne lui est propre. L'installation a besoin de trois choses :

- `APP_BASE_URL`, dont découle l'adresse de retour.
- `SETTINGS_ENCRYPTION_SECRET`, qui chiffre le secret client. Générez-le avec `openssl rand -hex 32`.
- Un accès sortant de l'API vers votre serveur en HTTPS. Quand une autorité interne signe son certificat, ajoutez cette autorité comme décrit dans [Certificats d'une autorité interne](#facultatif-certificats-dune-autorite-interne).

## Facultatif : fonctions d'IA

Toutes les fonctions d'IA sont désactivées par défaut sur une installation on-premise. Trois interrupteurs les activent, et un secret permet à Kadratis de stocker les clés de votre fournisseur d'IA.

| Variable | Description | Défaut |
|----------|-------------|---------|
| `AI_CHAT_ENABLED` | Active l'[assistant conversationnel Kad](../ai-assistant.md) pour l'installation. | `false` |
| `AI_MCP_ENABLED` | Active le serveur MCP : les clés API et les connexions sans clé. Voir [Connecter des assistants IA via MCP](#connecting-ai-assistants-over-mcp). | `false` |
| `AI_SETTINGS_ENABLED` | Ouvre **Administration → Intelligence artificielle** (modèles IA, paramètres Kad) et les [agents](../agents-overview.md) aux administrateurs. Sans lui, personne ne peut configurer de fournisseur. | `false` |
| `SETTINGS_ENCRYPTION_SECRET` | Secret qui chiffre les clés de fournisseur, les jetons de connexion, le mot de passe SMTP et la clé Resend que vous saisissez dans Kadratis. Générez-le avec `openssl rand -hex 32`. Son ancien nom, `AI_SETTINGS_ENCRYPTION_SECRET`, fonctionne encore. | *non défini* |

Remarques :

- Sans `SETTINGS_ENCRYPTION_SECRET`, Kadratis refuse de stocker une clé de fournisseur (« AI secret storage is not configured on this instance »), un mot de passe SMTP ou une clé Resend. Si des clés sont déjà stockées, l'API le signale dans son journal au démarrage.
- Modifier `SETTINGS_ENCRYPTION_SECRET` par la suite rend les clés stockées illisibles. Sauvegardez-le avec `.env`, et saisissez de nouveau les clés si vous le perdez.
- Si votre `.env` emploie encore `AI_SETTINGS_ENCRYPTION_SECRET`, gardez cette variable, ou renommez-la en gardant la même valeur. L'API refuse de démarrer si les deux noms sont définis avec des valeurs différentes.
- Une installation on-premise ne comprend aucun modèle : vous ajoutez votre propre fournisseur ou serveur de modèles dans **Administration → Intelligence artificielle → Modèles IA**. Voir [Modèles IA](../ai-models.md) et [Paramètres Kad](../ai-settings.md). Chaque tenant y a aussi ses propres interrupteurs.
- L'API a besoin d'un accès sortant vers le fournisseur que vous choisissez (voir [Règles de pare-feu](#regles-de-pare-feu)).

### Connecter des assistants IA via MCP { #connecting-ai-assistants-over-mcp }

Avec `AI_MCP_ENABLED=true`, les assistants IA lisent les données de Kadratis via son serveur MCP, à l'adresse `https://<votre-nom>/api/ai/mcp`. Chaque tenant active aussi MCP dans **Administration → Intelligence artificielle → Kad**. Les utilisateurs se connectent de l'une de deux façons, comparées dans [Connexion ou clé API](../ai-settings.md#connection-or-api-key) :

- **Clé API** : un administrateur crée une clé dans Kadratis et l'utilisateur la colle dans le client (Claude Code, Cursor, scripts). Il suffit d'un client qui atteint le serveur, en HTTPS ou en HTTP simple dans votre réseau.
- **Connexion (OAuth)** : Claude, Claude Desktop, Claude Code, ChatGPT ou Grok se connecte à Kadratis avec le compte de l'utilisateur, sans clé. Elle demande la configuration ci-dessous.

**Reverse proxy.** La découverte des connexions est servie par l'API sous `/.well-known/oauth-`. L'exemple nginx du [guide d'installation](installation.md#reverse-proxy-example-nginx) la route vers l'API :

```nginx
location ^~ /.well-known/oauth- {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host              $host;
    proxy_set_header X-Real-IP         $remote_addr;
    proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_http_version 1.1;
    proxy_redirect off;
}
```

`proxy_pass` n'a pas de barre oblique finale : le chemin arrive à l'API sans modification. Gardez le préfixe exact, pour que les autres adresses `/.well-known/` (renouvellement des certificats, `security.txt`) restent où elles sont. Avec un autre proxy, appliquez la même règle, conservez l'en-tête `Host` et transmettez sans modification l'en-tête `WWW-Authenticate` des réponses de l'API : il indique au client où se connecter.

**Pour toute connexion :**

- **HTTPS** avec un certificat auquel le client fait confiance. L'échange de connexion en a besoin, pour Claude Code aussi.
- **HTTPS sortant du serveur vers l'hôte de l'application.** Quand un utilisateur connecte une application, l'API lit la description publique de l'application à l'adresse que l'application indique : `claude.ai` pour Claude, Claude Desktop et Claude Code, `chatgpt.com` pour ChatGPT, `grok.com` pour Grok.

**Pour Claude, Claude Desktop, ChatGPT et Grok, en plus.** Ces applications appellent Kadratis depuis les serveurs de leur fournisseur :

- L'adresse de Kadratis se résout dans le DNS public vers une adresse IPv4 (un enregistrement `A`).
- Le serveur accepte le HTTPS depuis les serveurs du fournisseur. Pour Claude, ce sont les adresses d'Anthropic, `160.79.104.0/21`. Pour ChatGPT et Grok, vérifiez les adresses actuelles auprès d'OpenAI ou de xAI, ou acceptez le HTTPS depuis Internet.
- L'adresse saisie par les utilisateurs répond directement, sans redirection vers un autre hôte : Claude abandonne les identifiants lors d'une redirection.
- Aucun défi de pare-feu applicatif web ni contrôle anti-robot sur `/.well-known/oauth-*`, `/api/oauth/*` et `/api/ai/mcp`.

Une instance joignable uniquement depuis votre réseau interne ne peut pas être connectée depuis Claude, Claude Desktop, ChatGPT ou Grok.

Pour éviter la saisie aux utilisateurs, partagez un lien qui ouvre la boîte de dialogue **Add custom connector** de Claude déjà remplie. Mettez l'adresse de votre serveur à la fin, encodée pour une URL (`:` devient `%3A`, `/` devient `%2F`) :

```text
https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Kadratis&connectorUrl=https%3A%2F%2Fkadratis.company.com%2Fapi%2Fai%2Fmcp
```

Chaque utilisateur l'ouvre, confirme, puis se connecte à Kadratis comme décrit dans [Connecter un client MCP](../ai-settings.md#connecting-an-mcp-client).

**Sans exposition à Internet**, deux modes fonctionnent toujours :

- Les clés API, depuis tout client qui atteint le serveur.
- Claude Code via OAuth, quand l'ordinateur de l'utilisateur atteint le serveur en HTTPS et que le serveur atteint `claude.ai` en HTTPS. La connexion revient vers l'ordinateur de l'utilisateur.

## Facultatif : vulnérabilités { #optional-vulnerabilities }

La page [Vulnérabilités](../vulnerabilities.md), ses notifications par e-mail, les compteurs de vulnérabilités des technologies, des actifs et des applications, la tuile **Vulnérabilités du parc** du tableau de bord et les réponses de Kad sur les vulnérabilités sont désactivés par défaut sur site. Une fois activé, Kadratis lit trois sources toutes les 6 heures : les vulnérabilités publiées par la NVD (la base nationale des vulnérabilités des États-Unis), pour les produits CPE que nomment vos technologies, la liste CVE.org, où les éditeurs rédigent les fiches de leurs propres produits, et les correctifs annoncés par les éditeurs, un fichier public signé par Kadratis qui couvre certains produits seulement. Le même interrupteur lit les signaux d'exploitation : le catalogue CISA des vulnérabilités exploitées connues, la base européenne des vulnérabilités de l'ENISA (catalogue européen et identifiants EUVD) et les scores EPSS du jour.

| Variable | Description | Défaut |
|----------|-------------|---------|
| `VULNERABILITY_FEED_ENABLED` | Active les vulnérabilités. | `false` sur site |
| `NVD_API_BASE_URL` | Adresse d'un miroir de l'API CVE 2.0 de la NVD, quand le serveur ne peut pas joindre la NVD. | `https://services.nvd.nist.gov/rest/json/cves/2.0` |
| `NVD_API_KEY` | Clé facultative qui fait passer la cadence de 5 à 50 requêtes par 30 secondes : la première lecture se termine plus vite. Demandez-la gratuitement sur le [site de la NVD](https://nvd.nist.gov/developers/request-an-api-key). | *non définie* |
| `KEV_FEED_URL` | Adresse d'un miroir du catalogue CISA des vulnérabilités exploitées connues. Par défaut, c'est le miroir GitHub de la CISA, car `www.cisa.gov` refuse les adresses de centres de données. | `https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json` |
| `EPSS_FEED_URL` | Adresse d'un miroir des scores EPSS du jour. L'EPSS est décrit sur [FIRST](https://www.first.org/epss). | `https://epss.empiricalsecurity.com/epss_scores-current.csv.gz` |
| `EUVD_BASE_URL` | Adresse d'un miroir de la base européenne des vulnérabilités de l'ENISA (catalogue européen et correspondance EUVD). | `https://euvdservices.enisa.europa.eu` |
| `LINUX_PACKAGES_FEED_ENABLED` | Désactive les seuls correctifs des paquets des distributions Linux (`false`), pendant que les autres sources continuent. | La valeur de `VULNERABILITY_FEED_ENABLED` |
| `LINUX_PACKAGES_FEED_URL` | Un miroir des avis et des listes de paquets des distributions Linux : une adresse http(s) ou le chemin absolu d'un dossier monté dans le conteneur `api`. Voir [Paquets Linux depuis un miroir](#linux-packages-mirror). | *non défini* |
| `KADRATIS_FEED_ENABLED` | Désactive les seuls correctifs annoncés par les éditeurs (`false`), pendant que les autres sources continuent. | La valeur de `VULNERABILITY_FEED_ENABLED` |
| `KADRATIS_FEED_URL` | Adresse d'un miroir des avis Kadratis : le dossier qui sert `feed.json.gz` et `feed.json.gz.sig` tels quels, sans en-tête `Content-Encoding`. | `https://raw.githubusercontent.com/kanap-hq/kadratis-advisories/main/feed` |
| `CVE_LIST_FEED_ENABLED` | Désactive la seule liste CVE.org (`false`), pendant que les autres sources continuent. | La valeur de `VULNERABILITY_FEED_ENABLED` |
| `CVE_LIST_EXPORT_URL` | Un miroir de la liste CVE.org : une adresse http(s) ou le chemin absolu d'un fichier monté dans le conteneur `api`. Il désigne le zip de l'export complet de cvelistV5 : le fichier `*_all_CVEs_at_midnight.zip.zip` des releases GitHub, ou le zip qu'il contient. Kadratis relit tout le fichier à chaque changement, sans les changements quotidiens entre deux. | *non défini* |
| `CVE_LIST_RELEASES_URL` | Adresse de l'API des releases GitHub de la liste CVE.org. À changer seulement derrière un proxy qui la réécrit. | `https://api.github.com/repos/CVEProject/cvelistV5/releases` |
| `CVE_LIST_DOWNLOAD_URL` | Adresse de téléchargement des fichiers des releases. À changer seulement derrière un proxy qui la réécrit. | `https://github.com/CVEProject/cvelistV5/releases/download` |

Remarques :

- L'API a besoin d'un accès HTTPS sortant, port 443, vers `services.nvd.nist.gov`, `raw.githubusercontent.com`, `epss.empiricalsecurity.com` et `euvdservices.enisa.europa.eu`, ou vers vos miroirs (voir [Règles de pare-feu](#regles-de-pare-feu)).
- Pour les serveurs Linux dont l'inventaire liste les paquets, et pour les conteneurs des applications, l'API lit aussi les avis de leurs distributions : accès HTTPS sortant, port 443, vers `security-metadata.canonical.com` et `archive.ubuntu.com` (Ubuntu), `osv-vulnerabilities.storage.googleapis.com` (Debian, Red Hat, AlmaLinux, SUSE, Alpine), `deb.debian.org` (Debian) et `dl-cdn.alpinelinux.org` (Alpine). Sans eux ni [miroir](#linux-packages-mirror), les paquets ne sont pas examinés et la fiche de chaque serveur ou application le dit.
- Lire les avis d'Ubuntu prend de la mémoire pendant moins d'une minute par jour : environ 150 Mo de plus dans l'API, et 65 Mo pour le programme `unxz` qu'elle lance dans le même conteneur.
- Une adresse qui redirige les avis ou les listes de paquets vers un autre hôte est refusée : `LINUX_PACKAGES_FEED_URL` donne l'adresse finale d'un miroir. Une adresse avec un nom d'utilisateur et un mot de passe (`https://user:password@…`) est refusée aussi, et l'API le dit à son démarrage.
- Sans miroir, la liste CVE.org vient des releases GitHub : l'export complet à la première lecture (environ 640 Mo, lus en une minute environ), puis les changements du jour, de 0,5 à 13 Mo par jour. L'API a besoin d'un accès HTTPS sortant, port 443, vers `api.github.com`, `github.com` et `release-assets.githubusercontent.com`.
- La liste CVE.org occupe environ 700 Mo de plus dans la base. Pendant la première lecture, le conteneur `api` a besoin d'environ 1,4 Go d'espace disque temporaire.
- Un serveur sans accès réseau lit la liste depuis un fichier : indiquez son chemin dans `CVE_LIST_EXPORT_URL`, et déposez-y un nouvel export à la fréquence de votre choix. Les données sont aussi fraîches que le dernier fichier déposé, et Kadratis affiche la date de ce fichier comme date de la lecture.
- Une adresse de miroir vide garde l'adresse par défaut. Une source que le serveur ne joint pas laisse ses colonnes en l'état et est nommée dans le résumé de la tâche. Les autres sources continuent.
- Les notifications par e-mail demandent aussi que l'envoi d'e-mails soit configuré (Resend ou SMTP).
- `VULNERABILITY_FEED_ENABLED`, `CVE_LIST_FEED_ENABLED`, `KADRATIS_FEED_ENABLED`, `LINUX_PACKAGES_FEED_ENABLED` et `NVD_API_KEY` peuvent aussi se définir sur la page [Flux externes](../external-feeds.md), qui les applique aussitôt. Une valeur définie dans ce fichier l'emporte et y apparaît verrouillée.
- Redémarrez l'API après avoir changé ces valeurs dans le fichier.

### Paquets Linux depuis un miroir { #linux-packages-mirror }

`LINUX_PACKAGES_FEED_URL` désigne un serveur web ou un dossier qui contient les fichiers ci-dessous, chacun sous son hôte et son chemin. Ne copiez que les fichiers des distributions et des versions que vos serveurs et conteneurs utilisent.

| Distribution | Fichiers |
|--------------|-------|
| Ubuntu | `security-metadata.canonical.com/osv/osv-all.tar.xz`, une fois pour toutes les versions |
| Chaque version d'Ubuntu | `archive.ubuntu.com/ubuntu/dists/<name>/<part>/binary-amd64/Packages.xz`, huit fichiers : `<name>` est la version (`noble` pour 24.04), puis la même avec `-updates` (`noble-updates`), et `<part>` vaut `main`, `universe`, `restricted` et `multiverse` |
| Debian | `osv-vulnerabilities.storage.googleapis.com/Debian/all.zip`, une fois pour toutes les versions |
| Chaque version de Debian | `deb.debian.org/debian/dists/<name>/main/binary-amd64/Packages.xz` et `deb.debian.org/debian-security/dists/<name>-security/main/binary-amd64/Packages.xz` (`bookworm` pour 12) |
| Red Hat | `osv-vulnerabilities.storage.googleapis.com/Red Hat/all.zip` |
| AlmaLinux | `osv-vulnerabilities.storage.googleapis.com/AlmaLinux/all.zip` |
| SUSE | `osv-vulnerabilities.storage.googleapis.com/SUSE/all.zip`, une fois pour toutes les versions |
| Alpine | `osv-vulnerabilities.storage.googleapis.com/Alpine/all.zip`, une fois pour toutes les versions |
| Chaque version d'Alpine | `dl-cdn.alpinelinux.org/alpine/v<version>/main/x86_64/APKINDEX.tar.gz` et le même avec `community` (`v3.22` pour 3.22) |

Sur un ordinateur qui a accès à internet, `wget -x -N` range les fichiers de cette façon et ne télécharge de nouveau que ceux qui ont changé :

```bash
wget -x -N https://osv-vulnerabilities.storage.googleapis.com/Debian/all.zip \
  https://deb.debian.org/debian/dists/bookworm/main/binary-amd64/Packages.xz \
  https://deb.debian.org/debian-security/dists/bookworm-security/main/binary-amd64/Packages.xz
```

Une adresse web est interrogée une fois par jour. Les fichiers d'un dossier sont lus à l'exécution de la tâche `vulnerability-feed` qui suit leur changement, et les données sont aussi fraîches que les derniers fichiers copiés. Un fichier manquant est nommé sur la page [Flux externes](../external-feeds.md).

Kadratis affiche la date des avis copiés (`Last-Modified` sur un serveur web, la date de modification dans un dossier) comme date de la lecture, et avertit quand elle a plus de 14 jours. `wget -N` garde la date de l'éditeur, et certaines distributions, comme AlmaLinux et Alpine, peuvent ne rien publier pendant plusieurs jours. Pour une copie de la liste CVE.org, publiée chaque jour, l'avertissement vient après trois jours.

## Facultatif : catalogue des technologies { #optional-technology-catalog }

Les technologies adoptées depuis le catalogue suivent ses nouvelles versions, ses dates de fin de support et ses identifiants CPE (voir [Versions issues du catalogue](../technologies.md#versions-issues-du-catalogue)). Par défaut sur site, chaque version de Kadratis apporte son propre catalogue : les technologies adoptées reçoivent ce qu'il ajoute au premier démarrage de cette version. Activez la consultation quotidienne pour suivre les éditeurs entre deux versions de Kadratis.

| Variable | Description | Défaut |
|----------|-------------|---------|
| `TECHNOLOGY_CATALOG_SYNC_ENABLED` | Lit chaque jour sur endoflife.date les versions et les dates de fin de support des produits du catalogue dont viennent vos technologies. | `false` sur site |
| `ENDOFLIFE_API_BASE_URL` | Adresse d'un miroir de l'API v1 d'endoflife.date, quand le serveur ne peut pas joindre endoflife.date. | `https://endoflife.date/api/v1` |

Remarques :

- L'API a besoin d'un accès HTTPS sortant vers `endoflife.date`, ou vers votre miroir (voir [Règles de pare-feu](#regles-de-pare-feu)).
- La vérification quotidienne lit uniquement endoflife.date. Les produits dont Kadratis relève les dates sur les pages des éditeurs sont mis à jour à chaque version de Kadratis.
- Les deux modes passent par la tâche planifiée **technology-catalog** (chaque jour et au démarrage). Tant que cette tâche est désactivée dans les tâches planifiées, rien n'est mis à jour.
- Une valeur changée dans Kadratis, ou une version qui y a été supprimée, n'est jamais écrasée ni recréée.
- `TECHNOLOGY_CATALOG_SYNC_ENABLED` peut aussi se définir sur la page [Flux externes](../external-feeds.md), qui l'applique aussitôt. Une valeur définie dans ce fichier l'emporte et y apparaît verrouillée.
- Redémarrez l'API après avoir changé ces valeurs dans le fichier.

## Facultatif : imports Excel { #optional-excel-imports }

Chaque import de données lit un classeur Excel (`.xlsx`) comme un fichier CSV : les listes du référentiel, les registres IT et portefeuille, le fichier budgétaire, les fichiers de liens des technologies, l'accès aux données et le plan comptable. Kadratis lit la première feuille d'un classeur, sur le serveur, avec les mêmes colonnes et les mêmes contrôles qu'un fichier CSV. Voir [Fichiers CSV et Excel](../csv-files.md).

| Variable | Description | Défaut |
|----------|-------------|---------|
| `IMPORT_XLSX` | Permet aux imports de lire les classeurs Excel. Mettez `false` pour n'accepter que les fichiers CSV. | `true` |

Avec `IMPORT_XLSX=false`, les boutons d'import affichent **Importer CSV**, les fenêtres d'import ne proposent que les fichiers CSV, et un classeur est refusé avec un message qui explique comment l'enregistrer en CSV. Les exports en Excel et les modèles d'import ne changent pas. Redémarrez l'API après avoir changé la valeur.

## Facultatif : avancé

| Variable | Description | Défaut |
|----------|-------------|---------|
| `RATE_LIMIT_TRUST_PROXY` | Comment Kadratis trouve l'adresse du client pour ses limites de connexion et de requêtes. `true` : un reverse proxy est placé devant Kadratis et ajoute l'adresse du client à `X-Forwarded-For` (le nginx de ce guide). `false` : rien n'est placé devant, l'adresse de la connexion est utilisée. `1` à `3` : autant de proxys de ce type en série. Le conteneur web de Kadratis ne compte pas. | Non défini en single-tenant, cela vaut un proxy de confiance, avec un avertissement `[RATE-LIMIT]` à chaque démarrage. Définissez-le explicitement. |
| `RATE_LIMIT_ENABLED` | Active ou désactive la limitation de débit dans l'application | `true` |
| `JWT_ACCESS_TOKEN_TTL` | Durée de vie du jeton d'accès : un nombre suivi de `s`, `m`, `h` ou `d`. Tout autre format conserve la valeur par défaut (15 minutes), et l'API nomme la valeur dans un avertissement `[CONFIG]` au démarrage. | `15m` |
| `JWT_REFRESH_TOKEN_TTL` | Inactivité avant déconnexion (la durée de vie du jeton de rafraîchissement), même format. Elle peut être réglée sur la page [Sécurité](../security.md) à la place ; une valeur ici l'y verrouille. Un autre format, `0` ou une valeur négative est ignoré, avec un avertissement `[CONFIG]` au démarrage : la valeur réglée sur la page ou la valeur par défaut (4 heures) s'applique. | `4h` |
| `PASSWORD_RESET_TTL` | Durée de validité d'un lien de réinitialisation de mot de passe : un nombre de secondes ou une durée comme `30m` ou `2h`. Elle peut être réglée sur la page [Sécurité](../security.md) à la place ; une valeur ici l'y verrouille. Une autre valeur, `0` ou une valeur négative est ignorée, avec un avertissement `[CONFIG]` au démarrage : la valeur réglée sur la page ou la valeur par défaut (1 heure) s'applique. | `1h` |
| `INVITE_LINK_TTL` | Durée de validité du lien pour définir un mot de passe dans un e-mail d'invitation : un nombre de secondes ou une durée comme `72h` ou `7d`. Elle peut être réglée sur la page [Sécurité](../security.md) à la place ; une valeur ici l'y verrouille. Une autre valeur, `0` ou une valeur négative est ignorée, avec un avertissement `[CONFIG]` au démarrage : la valeur réglée sur la page ou la valeur par défaut (7 jours) s'applique. | `7d` |
| `LOG_LEVEL` | `debug` ou `verbose` ajoute au journal le détail de chaque exécution de tâche planifiée. Toute autre valeur ne change rien. | *non défini* |
| `SKIP_MIGRATIONS` | `true` (ou `1`, `yes`, `y`, `on`) : ni le script de démarrage ni l'API n'exécutent les migrations de la base de données. Utilisez-le seulement quand les migrations s'exécutent comme une étape à part (voir [Exécuter les images vous-même](#running-the-images-yourself)). L'API refuse toujours un rôle qui a `SUPERUSER` ou `BYPASSRLS`, sans le modifier. | `false` |
| `INTEGRATED_DOCS_AUTO_ROLLOUT` | Répare, au démarrage, les documents liés aux demandes et aux projets. Désactivé on-premise sauf si vous le définissez : `if-needed` lance la réparation seulement quand les comptages diffèrent, `always` à chaque démarrage. | *désactivé* |
| `APP_URL` | Multi-tenant (cloud) uniquement. **Inutile on-premise** : c'est `APP_BASE_URL` qui est utilisé. | *non défini* |
| `EMAIL_OVERRIDE` | Redirige tous les e-mails vers cette adresse (dev/QA uniquement, **jamais en production**) | *non défini* |

**Adresse du client.** Avec la configuration documentée (nginx sur le même serveur, port de l'API lié à `127.0.0.1`), renseignez `RATE_LIMIT_TRUST_PROXY=true`. Le proxy doit envoyer `X-Forwarded-For` ; l'exemple nginx le fait. Renseignez `false` quand rien n'est placé devant l'API. Ne comptez que les proxys qui ajoutent une adresse à `X-Forwarded-For`. Le conteneur web transmet l'en-tête tel qu'il l'a reçu, il ne compte donc pas : un proxy ou un ingress devant le conteneur web compte pour un seul proxy : `true`. Compter un proxy de trop, ou laisser les clients joindre le conteneur web sans un proxy qui pose `X-Forwarded-For`, permet à un client de choisir l'adresse sous laquelle ses requêtes sont comptées et journalisées. Une valeur trop basse donne à tous les utilisateurs la même adresse : les 60 demandes de connexion par mot de passe et les 120 rafraîchissements de session par minute sont alors partagés par tout le monde, et 5 échecs sur un compte bloquent ce compte pour tout le monde pendant 15 minutes.

## Facultatif : capacité et performance

Les valeurs par défaut conviennent à quelques dizaines d'utilisateurs. Pour davantage d'utilisateurs simultanés, exécutez plusieurs processus API et dimensionnez les connexions à la base de données.

| Variable | Description | Défaut |
|----------|-------------|---------|
| `API_WORKERS` | Nombre de processus API dans le conteneur API (1 à 16). Une valeur qui n'est pas un nombre entier lance 1 processus. Une valeur supérieure à 16 en lance 16. L'API nomme cette valeur dans un avertissement `[CONFIG]` au démarrage. Avec plus d'un processus, une requête qui calcule ne fait plus attendre tous les autres. | `1` |
| `DB_POOL_MAX` | Connexions à la base de données par processus API (2 au minimum : une valeur plus basse est portée à 2) | `20` |
| `SHUTDOWN_DRAIN_TIMEOUT_MS` | À l'arrêt ou lors d'une mise à jour, le temps que l'API laisse aux requêtes en cours, aux notifications qu'elles ont lancées, aux tâches de fond en cours et aux e-mails en file pour se terminer (en millisecondes, 120000 au maximum). Avec Docker Compose, le conteneur est arrêté au bout de 30 s quoi qu'il arrive. Avec le [chart Kubernetes](installation-kubernetes.md#probes-and-stops), le pod dispose de 35 s avec la valeur par défaut, et une valeur plus longue allonge ce délai. | `20000` |
| `OPS_METRICS_TOKEN` | Active `GET /api/ops/metrics` pour votre outil de supervision (24 caractères ou plus, par exemple `openssl rand -hex 32` ; une valeur plus courte le laisse désactivé et l'API le signale au démarrage). Voir [Opérations](operations.md#metriques-de-lapi-pour-un-outil-de-supervision). | *non défini (désactivé)* |

**Ce que chacun coûte.** Chaque processus API prend environ 0,3 Go de mémoire du conteneur au démarrage et environ 0,4 Go en charge (mesuré avec 50 utilisateurs actifs sur 5 000 lignes de budget). Avec plusieurs processus, le processus de supervision ajoute quelques Mo. Chaque processus API peut ouvrir jusqu'à `DB_POOL_MAX` connexions vers PostgreSQL. Comptez :

- mémoire : `API_WORKERS` × 0,4 Go pour l'API, plus ce qu'utilise PostgreSQL s'il s'exécute sur le même serveur. 4 Go est le minimum pour tout serveur. Si vous [construisez les images vous-même](installation.md#build-the-images-yourself), comptez 6 Go : le build simultané des deux images a pris environ 3,2 Go à son maximum ;
- connexions : `API_WORKERS` × `DB_POOL_MAX` doit rester inférieur au `max_connections` de PostgreSQL (100 par défaut) moins environ 15. L'API le vérifie au démarrage et écrit un avertissement dans son journal quand le compte n'y est pas, avec une valeur qui conviendrait.

**Valeurs suggérées.** Pour environ 50 personnes travaillant en même temps, lancez deux processus API.

| Personnes travaillant en même temps | `API_WORKERS` | Mémoire du conteneur API au maximum | Origine des chiffres |
|---|---|---|---|
| Jusqu'à 50, requêtes courtes seulement | 1 | 0,6 Go | Mesure avec 50 utilisateurs simulés |
| Jusqu'à 50, avec des imports, des exports ou des rapports dans la journée | 2 | 0,9 Go | Mesure avec 50 utilisateurs simulés, sans requête longue |
| Plus de 50 | 4 | 1,6 Go | Estimation. La mémoire a été mesurée avec 50 utilisateurs simulés, et aucun nombre supérieur n'a été essayé |

La mesure a porté sur 5 000 lignes de budget, sur une seule machine de 8 cœurs, avec PostgreSQL à côté de l'API. L'ouverture d'une ligne a pris 100 ms (95e centile) avec un processus, 83 ms avec deux et 79 ms avec quatre. Le second processus sert aux requêtes longues (un import, un export, un rapport) : pendant que l'une s'exécute, l'autre processus continue de répondre à tous les autres. [Dimensionner l'API](installation-kubernetes.md#size-the-api) donne tous les chiffres et ce que la mesure ne couvre pas.

**Connexions.** Gardez `DB_POOL_MAX` à sa valeur par défaut, 20. La mesure a utilisé cette valeur : au plus 22 connexions ont été ouvertes à la fois, et au plus 8 requêtes à la base de données se sont exécutées à la fois. Quatre processus peuvent ouvrir 80 connexions, ce qui tient dans la limite par défaut de PostgreSQL. À partir de cinq processus, baissez `DB_POOL_MAX` ou augmentez `max_connections`.

**Mémoire du serveur.** La mesure porte sur le conteneur API seulement. Pour le serveur entier, 8 Go avec PostgreSQL sur la même machine est une estimation (voir [Prérequis](installation.md#prerequis)). Les requêtes longues s'ajoutent à la mémoire du tableau.

Gardez `API_WORKERS` inférieur ou égal au nombre de cœurs CPU que le serveur attribue à Kadratis. Les modifications prennent effet quand le conteneur API est recréé (`docker compose -f infra/compose.onprem.yml up -d api`).

## Exécuter les images vous-même { #running-the-images-yourself }

L'installation de ce guide exécute les images avec `infra/compose.onprem.yml`, qui n'a besoin de rien de cette section. Le chart Kubernetes l'applique déjà : voir [Installation sur Kubernetes](installation-kubernetes.md). Lisez-la quand vous exécutez les images avec votre propre orchestrateur.

**Les migrations comme étape à part.** Par défaut, le conteneur API exécute les migrations de la base de données avant le démarrage de l'API. Pour les exécuter à part (un Job Kubernetes avant chaque mise à jour), démarrez l'image API avec la commande `node scripts/migrate-and-start.js --migrate-only`, et l'API avec `SKIP_MIGRATIONS=true`.

- L'étape de migration fait les mêmes contrôles qu'un démarrage normal (elle attend la base de données, contrôle le rôle, migre en une seule transaction), puis se termine sans démarrer l'API. Code de sortie `0` : terminé, y compris quand rien n'était en attente. `1` : un échec, le journal dit lequel. Les migrations d'une exécution sont validées ensemble ou pas du tout : quand l'une échoue, aucune n'est appliquée. Le contrôle du rôle qui les précède peut déjà avoir retiré `SUPERUSER` et `BYPASSRLS` du rôle, et un échec après elles (la réparation des documents avec `INTEGRATED_DOCS_AUTO_ROLLOUT_STRICT=true`) les laisse appliquées. `2` : `SKIP_MIGRATIONS` est activé dans son environnement. `143` : l'étape a été arrêtée (`SIGTERM`) ; une migration en cours est annulée.
- Deux exécutions lancées en même temps passent chacune à leur tour : celle qui attend le dit dans son journal (`Another instance holds the migration lock, waiting...`), puis ne trouve rien à faire. Chaque exécution migre sur la session de base de données qui tient son tour : si cette session se termine, ses migrations sont annulées et l'exécution suivante les applique. Un Job relancé ou démarré deux fois n'applique rien deux fois. Dans `pg_stat_activity`, les sessions de l'étape de migration s'appellent `kadratis-migrate`.
- Connectez l'étape de migration directement à PostgreSQL, ou à travers un pool en mode session (PgBouncer `pool_mode = session`). Un pool en mode transaction ne garde pas le tour entre deux instructions.
- Donnez à l'étape de migration et à l'API la même `DATABASE_URL`. L'étape de migration retire `SUPERUSER` et `BYPASSRLS` d'un rôle qui a `SUPERUSER`, comme un démarrage normal ; un rôle qui n'a que `BYPASSRLS` ne peut pas le retirer lui-même. Avec `SKIP_MIGRATIONS=true`, l'API se contente de contrôler le rôle : elle refuse de démarrer avec un rôle qui a l'un de ces deux attributs.
- L'organisation et son administrateur (`ADMIN_EMAIL`) sont créés au premier démarrage de l'API, après les migrations. Une API démarrée avec `SKIP_MIGRATIONS=true` sur une base où aucune migration n'a tourné écrit `[migrations] SKIP_MIGRATIONS is on and the database has no schema: ...` et se termine avec le code `1`. L'orchestrateur la redémarre après son propre délai de redémarrage, qui peut atteindre 5 minutes sur Kubernetes : redémarrez les instances de l'API une fois l'étape de migration exécutée (`kubectl rollout restart`, ou supprimez le pod) pour éviter cette attente. Sur une base en retard de quelques migrations, elle écrit combien sont en attente et sert les requêtes : `/health/ready` répond `503` jusqu'à ce que l'étape de migration ait tourné, puis `200`, sans redémarrage.

**Sondes.** L'API écoute sur le port 8080.

| Sonde | Route | Réponse |
|-------|-------|---------|
| Vivacité (liveness) et démarrage | `GET /health` | `200` tant que le processus sert des requêtes. Elle ne lit pas la base de données. |
| Disponibilité (readiness) | `GET /health/ready` | `200` quand la base de données répond en moins de 2 secondes et qu'aucune migration n'est en attente. `503` quand la base de données ne répond pas, refuse la connexion ou le mot de passe, ou qu'une migration est en attente : l'instance ne reçoit aucun trafic. Une instance qui a déjà été disponible et dont toutes les connexions à la base de données sont prises répond `200` avec `"database": "busy"` : une instance occupée reste ainsi en service. L'instance lit les migrations à chaque contrôle jusqu'à n'en trouver aucune en attente, puis ne contrôle plus que sa connexion à la base de données : une instance qui a déjà été disponible le reste si une migration passe en attente plus tard. |

Le contrôle de disponibilité prend jusqu'à 2 secondes, et une sonde Kubernetes abandonne par défaut au bout d'une seconde : réglez `timeoutSeconds: 3` sur la sonde de disponibilité. Le premier démarrage de l'API sur une base neuve crée aussi l'organisation : donnez deux minutes à la sonde de démarrage, comme le fait le fichier compose. L'image web répond à `GET /` sur son propre port.

**Utilisateur et système de fichiers.** Les deux images tournent sous n'importe quel identifiant d'utilisateur, sans capacités, sur un système de fichiers racine en lecture seule (`runAsNonRoot`, `readOnlyRootFilesystem`, `capabilities: drop: [ALL]` et le niveau `restricted` des Pod Security). L'image API désigne son utilisateur par un numéro (`1000:1000`) ; l'image web tourne sous `101`. Chacune n'écrit que dans `/tmp` : montez-y un volume accessible en écriture (un `emptyDir` sur disque). Pour l'API, 1 Go suffit sans le [flux des vulnérabilités](#optional-vulnerabilities). Avec la source CVE.org activée, comptez 4 Go : son export quotidien (environ 700 Mo en octobre 2026) y est téléchargé et décompressé. Pour l'image web, comptez 1 Go : nginx y garde les fichiers envoyés (jusqu'à 80 Mo chacun) et les grandes réponses pendant qu'il les transmet.

**L'image web.**

| Variable | Description | Défaut |
|----------|-------------|---------|
| `KANAP_WEB_PORT` | Port sur lequel le serveur web écoute dans son conteneur, de 1 à 65535. Un utilisateur autre que root ne peut pas toujours écouter en dessous de 1024 : réglez `8080` pour un conteneur sans capacités. | `80` |
| `KANAP_API_UPSTREAM` | Hôte et port par lesquels le conteneur web joint l'API : sur Kubernetes, le nom du Service de l'API et son port, par exemple `kadratis-api:8080`. Le nom est résolu une seule fois, au démarrage du conteneur web : le Service doit déjà exister, et le conteneur web doit être redémarré si son adresse change. | `api:8080` |

Une valeur invalide arrête aussitôt le conteneur web, avec une ligne qui nomme la variable. Ces deux variables appartiennent à l'environnement du conteneur web : le fichier `.env` de l'API ne l'atteint pas.

## Exemple complet (.env)

<!-- env-example:start. Generated by "npm run env:generate" in backend/ from backend/src/config/env-registry.ts: change the registry, not this block. -->
```bash
# =============================================================================
# Configuration sur site de Kadratis
# =============================================================================

# MODE DE DÉPLOIEMENT (requis)
DEPLOYMENT_MODE=single-tenant

# CONFIGURATION DU TENANT (facultatif, valeurs par défaut indiquées)
# Définissez-les avant le premier démarrage.
DEFAULT_TENANT_SLUG=default
DEFAULT_TENANT_NAME=My Organization
DEFAULT_TENANT_LANGUAGE=en

# IDENTIFIANTS ADMINISTRATEUR (requis)
# Ils ne changent rien tant qu'un administrateur actif existe. Remplacez le mot de passe d'exemple
# par une valeur qui vous est propre, de 12 caractères ou plus.
ADMIN_EMAIL=admin@company.com
ADMIN_PASSWORD=ChangeThisPassword123!

# SÉCURITÉ (requis)
# Générez JWT_SECRET avec : openssl rand -hex 32
JWT_SECRET=
# PASSWORD_RESET_SECRET=
# ENTRA_STATE_SECRET=
# MCP_OAUTH_CODE_SECRET=
# MCP_ACCESS_TOKEN_SECRET=
# CREATION_TOKEN_SECRET=
# PROVISIONING_TOKEN_SECRET=

# MODE D'EXÉCUTION (recommandé)
# Définissez APP_ENV=production dès que les utilisateurs accèdent à Kadratis en HTTPS.
# APP_ENV=production

# URL DE L'APPLICATION (requis : l'adresse qu'ouvrent les utilisateurs)
APP_BASE_URL=https://kadratis.your-domain.com

# CORS (requis : l'adresse exacte qu'ouvrent les utilisateurs, plusieurs séparées par des virgules)
CORS_ORIGINS=https://kadratis.your-domain.com

# ADRESSE DU CLIENT DERRIÈRE LE PROXY (recommandé)
# true : un reverse proxy devant l'API. false : rien devant elle.
RATE_LIMIT_TRUST_PROXY=true

# BASE DE DONNÉES (requis)
# Un rôle applicatif dédié, pas postgres. sslmode : disable (même serveur), require (certificat
# public), no-verify (certificat privé).
DATABASE_URL=postgres://kanap:password@your-postgres:5432/kanap?sslmode=require

# AUTORITÉ DE CERTIFICATION INTERNE (facultatif)
# NODE_EXTRA_CA_CERTS=/etc/kanap/certs/company-ca.pem

# STOCKAGE (requis : stockage objet compatible S3, le bucket doit exister)
# S3_FORCE_PATH_STYLE : true pour RustFS, MinIO, Garage ; false pour AWS S3 et R2. S3_REGION : nbg1
# s'il n'est pas défini.
S3_ENDPOINT=https://s3.amazonaws.com
S3_BUCKET=kanap-files
S3_REGION=us-east-1
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
S3_FORCE_PATH_STYLE=false
# FILES_STORAGE=s3

# E-MAIL (facultatif : choisissez un seul transport)
# SMTP ne fonctionne qu'en single-tenant et l'emporte sur Resend quand les deux sont définis.
# RESEND_API_KEY=re_xxxxx
# RESEND_FROM_EMAIL=Kadratis <noreply@your-domain.com>
# SMTP_HOST=smtp.your-domain.com
# SMTP_PORT=587
# SMTP_SECURE=false
# SMTP_USER=
# SMTP_PASSWORD=
# SMTP_FROM=Kadratis <noreply@your-domain.com>

# SSO (facultatif : Microsoft Entra ID, les quatre ensemble ; sur site, également réglable dans Administration > Authentification)
# ENTRA_CLIENT_ID=
# ENTRA_CLIENT_SECRET=
# ENTRA_AUTHORITY=https://login.microsoftonline.com/<tenant-id>
# ENTRA_REDIRECT_URI=https://kadratis.your-domain.com/api/auth/entra/callback
# ENTRA_ENRICH_PROFILE=true

# CATALOGUE DES TECHNOLOGIES (facultatif, désactivé par défaut sur site)
# TECHNOLOGY_CATALOG_SYNC_ENABLED=false
# ENDOFLIFE_API_BASE_URL=

# VULNÉRABILITÉS (facultatif, désactivé par défaut sur site)
# VULNERABILITY_FEED_ENABLED=false
# NVD_API_KEY=
# NVD_API_BASE_URL=
# KEV_FEED_URL=
# EPSS_FEED_URL=
# EUVD_BASE_URL=
# KADRATIS_FEED_ENABLED=
# KADRATIS_FEED_URL=
# LINUX_PACKAGES_FEED_ENABLED=
# LINUX_PACKAGES_FEED_URL=
# CVE_LIST_FEED_ENABLED=
# CVE_LIST_EXPORT_URL=
# CVE_LIST_RELEASES_URL=
# CVE_LIST_DOWNLOAD_URL=

# IMPORTS EXCEL (facultatif, activé par défaut)
# IMPORT_XLSX=true

# TAUX DE CHANGE (facultatif, les valeurs par défaut conviennent)
# FX_SPOT_API_KEY=
# FX_SPOT_BASE_URL=
# FX_SPOT_CACHE_TTL_MS=
# FX_LOGIN_REFRESH_INTERVAL_MS=
# FX_LOGIN_REFRESH_INTERVAL_DAYS=
# WB_BASE_URL=
# WB_CSV_URL=
# WB_CACHE_DIR=
# WB_CACHE_TTL_MS=
# WB_CSV_CACHE_TTL_MS=
# WB_RETRY_DELAY_MS=

# FONCTIONS D'IA (facultatif, toutes désactivées par défaut)
# Avec BRAVE_SEARCH_API_KEY, chaque recherche web envoie ses mots à Brave Search.
# AI_CHAT_ENABLED=false
# AI_MCP_ENABLED=false
# AI_SETTINGS_ENABLED=false
# SETTINGS_ENCRYPTION_SECRET=
# BRAVE_SEARCH_API_KEY=

# LIMITES DE L'IA (facultatif, les valeurs par défaut conviennent)
# AI_CHAT_MAX_TOKENS=16384
# AI_CHAT_REASONING_MAX_TOKENS=16384
# AI_CHAT_PROVIDER_TIMEOUT_MS=300000
# AI_CHAT_MAX_TOOL_ITERATIONS=40
# AI_CHAT_SEARCH_ALL_NO_PROGRESS_CALL_THRESHOLD=4
# AI_RETENTION_PURGE_GRACE_DAYS=30
# AI_AGENT_NEED_BUILDER_MAX_TOKENS=5000
# AI_AGENT_KNOWLEDGE_PLANNER_MAX_TOKENS=4000
# AI_AGENT_KNOWLEDGE_INTERPRETER_MAX_TOKENS=4000
# AI_AGENT_ACTION_PLANNER_MAX_TOKENS=6000
# AI_AGENT_ADMINISTRATIVE_REPLY_MAX_TOKENS=3000
# AI_AGENT_SYNTHESIS_MAX_TOKENS=8000
# AI_AGENT_TECHNICIAN_BRIEF_MAX_TOKENS=3000
# AI_AGENT_DIAGNOSTIC_BRIEF_MAX_TOKENS=6000
# AI_AGENT_VISION_EXTRACTION_MAX_TOKENS=12000
# AI_AGENT_ACTION_PLANNER_TIMEOUT_MS=120000
# AI_AGENT_DIAGNOSTIC_BRIEF_TIMEOUT_MS=120000
# AI_AGENT_KNOWLEDGE_LLM_TIMEOUT_MS=120000
# AI_AGENT_REPLY_SYNTHESIS_TIMEOUT_MS=120000
# AI_AGENT_VISION_EXTRACTION_TIMEOUT_MS=120000
# AI_AGENT_VISION_MAX_IMAGES=5
# AI_AGENT_VISION_MAX_IMAGE_BYTES=20971520
# AI_AGENT_INGESTION_PROCESS_BUDGET_MS=210000
# AI_AGENT_MONITORING_PROCESS_BUDGET_MS=210000
# AI_AGENT_ACTION_PLANNER=
# AI_AGENT_DIAGNOSTIC_BRIEF=
# AI_AGENT_KNOWLEDGE_LLM_PLANNER=
# AI_AGENT_NEED_BUILDER_LLM=
# AI_AGENT_REPLY_SYNTHESIS=

# ADRESSES SORTANTES ET EXPORTS (facultatif, vide par défaut)
# SSRF_ALLOWED_HOSTS=
# EXPORT_ALLOWED_IMAGE_HOSTS=
# EXPORT_ALLOW_LOOPBACK_IMAGE_HOSTS=false
# EXPORT_MEDIA_BASE_URL=

# AVANCÉ (facultatif, les valeurs par défaut conviennent à la plupart des déploiements)
# JWT_ACCESS_TOKEN_TTL=15m
# JWT_REFRESH_TOKEN_TTL=4h
# PASSWORD_RESET_TTL=1h
# INVITE_LINK_TTL=7d
# JWT_LEGACY_ACCESS_TOKEN_DEADLINE=<YYYY-MM-DDTHH:MM:SSZ>
# RATE_LIMIT_ENABLED=true
# LOG_LEVEL=
# NO_COLOR=
# ATTACHMENT_CLEANUP_DRY_RUN=false

# DÉMARRAGE ET MIGRATIONS (facultatif, les valeurs par défaut conviennent)
# SKIP_MIGRATIONS=false
# MIGRATION_MAX_ATTEMPTS=30
# MIGRATION_RETRY_DELAY_MS=2000
# DEBUG_MIGRATIONS=
# INTEGRATED_DOCS_AUTO_ROLLOUT=off
# INTEGRATED_DOCS_AUTO_ROLLOUT_STRICT=false
# INTEGRATED_DOCS_BATCH_SIZE=100
# INTEGRATED_DOCS_BATCH_PAUSE_MS=0
# INTEGRATED_DOCS_VERIFY_BATCH_SIZE=200

# FILE D'ATTENTE DES E-MAILS (facultatif, les valeurs par défaut conviennent)
# EMAIL_QUEUE_MIN_INTERVAL_MS=
# EMAIL_RATE_LIMIT_MAX_RETRIES=5
# EMAIL_RATE_LIMIT_RETRY_BASE_MS=1500
# EMAIL_RATE_LIMIT_RETRY_MAX_MS=30000
# EMAIL_RATE_LIMIT_RETRY_JITTER_MS=250

# CAPACITÉ (facultatif)
# API_WORKERS=1
# DB_POOL_MAX=20
# SHUTDOWN_DRAIN_TIMEOUT_MS=20000
# OPS_METRICS_TOKEN=

# CONNEXIONS À LA BASE DE DONNÉES (facultatif, les valeurs par défaut conviennent)
# DB_POOL_MIN=2
# DB_POOL_IDLE_TIMEOUT=30000
# DB_POOL_CONNECTION_TIMEOUT=10000
# DB_APP_NAME=cio-api
# DB_LOCK_TIMEOUT_MS=5000
# DB_STATEMENT_TIMEOUT_MS=30000
# DB_IDLE_IN_TRANSACTION_TIMEOUT_MS=60000
```
<!-- env-example:end -->

## Règles de pare-feu

Après l'installation, Kadratis peut fonctionner de manière entièrement isolée (air-gapped) si l'e-mail, le SSO, l'IA, les taux de change, les vulnérabilités et le catalogue des technologies sont tous désactivés.

### Entrant

| Port | Protocole | Usage |
|------|----------|---------|
| 443 | TCP | HTTPS : reverse proxy nginx qui sert l'application |
| 80 | TCP | HTTP : redirige vers HTTPS (et répond aux renouvellements de certificat si vous utilisez Let's Encrypt) |
| 22 | TCP | SSH, pour l'administration. Autorisez-le avant d'activer un pare-feu |
| 443 | TCP | Depuis `160.79.104.0/21`, uniquement pour connecter Claude et Claude Desktop via MCP sans clé (voir [Connecter des assistants IA via MCP](#connecting-ai-assistants-over-mcp)) |
| 443 | TCP | Depuis les serveurs d'OpenAI ou de xAI, uniquement pour connecter ChatGPT ou Grok via MCP sans clé (même section) |

Rien d'autre n'a besoin d'être joignable depuis le réseau. En particulier, PostgreSQL (5432) et le stockage objet (9000) sont réservés aux réseaux Docker du serveur.

### Sortant : installation et mises à jour { #outbound-installation-and-upgrades }

Ces destinations sont nécessaires à l'installation, à chaque mise à jour et à chaque retour arrière, ainsi qu'à la première exécution du test de recette. Elles peuvent être fermées entre ces opérations.

| Destination | Port | Usage |
|-------------|------|---------|
| `github.com`, `*.githubusercontent.com` | 443 | Cloner le code source de Kadratis ; télécharger les fichiers de version de RustFS (l'exemple d'installation) |
| `ghcr.io`, `pkg-containers.githubusercontent.com` | 443 | Télécharger les images de Kadratis (`docker compose pull`) |
| `download.docker.com` | 443 | Dépôt APT de Docker |
| `registry-1.docker.io`, `auth.docker.io` | 443 | Récupérer l'image du test de recette (`node:24-alpine`) à la première exécution du test, et les images de base quand vous construisez les images vous-même. Chaque récupération obtient d'abord un jeton auprès de `auth.docker.io` |
| `production.cloudflare.docker.com`, `production.cloudfront.docker.com` | 443 | Télécharger les couches des images : Docker Hub redirige chaque récupération vers ces hôtes |
| `registry.npmjs.org` | 443 | Dépendances npm, seulement quand vous construisez les images vous-même |
| `dl-cdn.alpinelinux.org` | 80/443 | Paquets Alpine, seulement quand vous construisez les images vous-même |
| Miroirs APT d'Ubuntu | 80/443 | Paquets système (PostgreSQL, nginx, etc.) |
| `acme-v02.api.letsencrypt.org` | 443 | Certificats, uniquement avec Let's Encrypt (aussi à chaque renouvellement) |

Docker peut changer les hôtes de téléchargement de Docker Hub. Docker tient la liste à jour dans sa [liste d'autorisation](https://docs.docker.com/desktop/enterprise/allow-list/). Une récupération utilise deux lignes de cette page : « Docker Pull/Push » (`registry-1.docker.io`, `production.cloudfront.docker.com`) et « Authentication » (`auth.docker.io`). Ces lignes s'appliquent aussi à un serveur avec Docker Engine.

### Sortant : exécution (conditionnel)

Nécessaire uniquement si la fonction correspondante est activée.

| Destination | Port | Usage | Quand |
|-------------|------|---------|------|
| `api.resend.com` | 443 | E-mail transactionnel | Si `RESEND_API_KEY` est défini |
| Votre relais ou fournisseur SMTP | 25 / 465 / 587 | E-mail transactionnel via SMTP | Si `SMTP_HOST` est défini |
| `login.microsoftonline.com` | 443 | Métadonnées et jetons du SSO Entra ID | Si le SSO Entra est configuré |
| `graph.microsoft.com` | 443 | Enrichissement du profil à la connexion et synchronisation quotidienne de l'annuaire | Si le SSO Entra est configuré |
| Votre serveur OpenID Connect | 443 ou le port de votre serveur | Sa configuration, ses clés et l'échange de connexion | Si le SSO OpenID Connect est configuré |
| Le fournisseur d'IA que vous configurez (ou votre propre serveur de modèles) | 443 ou le port de votre serveur | Assistant conversationnel, agents | Si les fonctions d'IA sont activées et qu'un modèle est configuré |
| `claude.ai` | 443 | Lit la description de Claude, Claude Desktop ou Claude Code quand un utilisateur le connecte via MCP sans clé | Si `AI_MCP_ENABLED=true` et que des utilisateurs se connectent via OAuth (inutile pour les clés API) |
| `chatgpt.com`, `grok.com` | 443 | Lit la description de ChatGPT ou de Grok quand un utilisateur le connecte via MCP sans clé | Comme pour `claude.ai` |
| `services.nvd.nist.gov`, ou votre miroir | 443 | Vulnérabilités publiées (NVD) | Si `VULNERABILITY_FEED_ENABLED=true` |
| `raw.githubusercontent.com`, ou votre miroir | 443 | Catalogue CISA des vulnérabilités exploitées connues (miroir GitHub de la CISA) et avis Kadratis | Si `VULNERABILITY_FEED_ENABLED=true` |
| `epss.empiricalsecurity.com`, ou votre miroir | 443 | Scores EPSS du jour | Si `VULNERABILITY_FEED_ENABLED=true` |
| `euvdservices.enisa.europa.eu`, ou votre miroir | 443 | Base européenne des vulnérabilités (ENISA) : catalogue européen et identifiants EUVD | Si `VULNERABILITY_FEED_ENABLED=true` |
| `api.github.com`, `github.com`, `release-assets.githubusercontent.com` | 443 | La liste CVE.org (fiches rédigées par les éditeurs) | Si `VULNERABILITY_FEED_ENABLED=true`, sauf si `CVE_LIST_FEED_ENABLED=false` ou si `CVE_LIST_EXPORT_URL` désigne un miroir |
| `security-metadata.canonical.com`, `archive.ubuntu.com`, `osv-vulnerabilities.storage.googleapis.com`, `deb.debian.org`, `dl-cdn.alpinelinux.org` | 443 | Avis de sécurité d'Ubuntu, Debian, Red Hat, AlmaLinux, SUSE et Alpine, et listes de paquets d'Ubuntu, Debian et Alpine | Si `VULNERABILITY_FEED_ENABLED=true` et qu'un inventaire liste les paquets de serveurs Linux, ou qu'une application a des conteneurs, sauf si `LINUX_PACKAGES_FEED_ENABLED=false` ou si `LINUX_PACKAGES_FEED_URL` désigne un miroir |
| `endoflife.date`, ou votre miroir | 443 | Versions et dates de fin de support du catalogue des technologies | Si `TECHNOLOGY_CATALOG_SYNC_ENABLED=true` |
| `api.worldbank.org` | 443 | Taux de change annuels | Facultatif |
| `open.er-api.com` | 443 | Taux de change au comptant | Facultatif |

### Interne (aucune règle de pare-feu nécessaire depuis l'extérieur)

Ces connexions restent sur le serveur : boucle locale ou réseaux Docker.

| Connexion | Port | Remarques |
|------------|------|-------|
| nginx → conteneur API | 8080 | Lié à `127.0.0.1` |
| nginx → conteneur web | 8081 | Lié à `127.0.0.1` |
| Conteneur API → PostgreSQL | 5432 | Via `host.docker.internal`, qui est l'adresse du bridge Docker du serveur (`172.17.0.1` par défaut). Autorisez-le depuis les réseaux Docker uniquement (`172.16.0.0/12`). |
| Conteneur API → stockage objet | 9000 | Même chemin. Dans l'exemple d'installation, le stockage écoute uniquement sur `172.17.0.1`. |
| Conteneur API → relais de messagerie sur le serveur | Son `SMTP_PORT` | Uniquement quand le relais s'exécute sur le serveur Kadratis. Même chemin : le relais écoute sur `172.17.0.1`, et la règle autorise son port depuis `172.16.0.0/12`. |

Par défaut, Docker attribue à ses 15 premiers réseaux des plages comprises dans `172.16.0.0/12` (`172.17.0.0/16` à `172.31.0.0/16`), puis des blocs `/20` de `192.168.0.0/16`. Sur un serveur neuf, les conteneurs Kadratis utilisent `172.18.0.0/16`. Un serveur qui a déjà de nombreux réseaux Docker peut les placer dans `192.168.x.x`, hors de ces règles. Après le premier démarrage, `docker network inspect infra_default` affiche leur sous-réseau. S'il est hors de `172.16.0.0/12`, ajoutez-le aux règles de pare-feu et à la ligne `pg_hba.conf` de PostgreSQL. Le même sous-réseau permet aussi une règle plus restreinte.

## Tâches de fond

L'API exécute les tâches planifiées ci-dessous. Les heures ci-dessous sont les valeurs par défaut, en UTC (l'horloge du conteneur API). Les administrateurs voient les tâches dans **Administration → Installation → Tâches planifiées** (voir [Tâches planifiées](../scheduled-tasks.md)), où chacune peut être désactivée, reprogrammée ou lancée à la demande.

| Tâche | Quand | Ce qu'elle fait |
|-----|------|--------------|
| `check-expirations` | Tous les jours à 08:00 | Envoie un e-mail aux responsables des contrats et des lignes budgétaires 30, 14, 7 et 1 jour(s) avant la prochaine date limite de résiliation d'un contrat, la fin d'un contrat qui ne sera pas reconduit ou la fin de validité d'une ligne. Seuls les utilisateurs qui ont activé ces notifications les reçoivent, une fois par jour. |
| `contract-renewal-tasks` | Tous les jours à 07:30 | Crée une tâche de décision de renouvellement pour le responsable de chaque contrat dont la date limite de résiliation, ou la fin pour un contrat sans reconduction, entre dans le délai de décision. Une tâche par contrat et par terme. Voir [Contrats](../contracts.md#decisions-de-renouvellement). |
| `send-weekly-reviews` | Toutes les heures | Envoie le récapitulatif de la revue hebdomadaire aux utilisateurs qui l'ont demandé, au jour et dans le fuseau horaire qu'ils ont choisis. |
| `lifecycle-status-sync` | Toutes les heures, et une fois au démarrage | Passe à l'état désactivé les fiches du référentiel, contrats, lignes OPEX et CAPEX dont la fin de validité est dépassée. |
| `entra-directory-sync` | Tous les jours à 03:00 | Actualise les attributs des utilisateurs et désactive les comptes retirés ou désactivés dans l'annuaire. Fonctionne uniquement quand le SSO Entra est connecté et approuvé. Voir [SSO Microsoft Entra](sso-entra.md). |
| `attachment-orphan-cleanup` | Tous les jours à 03:00 | Supprime les enregistrements de pièces jointes des images intégrées qu'aucun texte n'utilise plus. Déplace les documents d'un enregistrement supprimé (la vue d'ensemble d'une application, par exemple) vers les documents non classés de la bibliothèque Documents managés, avec une entrée dans le journal d'audit, pour qu'un administrateur les examine. |
| `storage-ghost-cleanup` | Le dimanche à 04:00 | Supprime les fichiers stockés qui n'ont aucun enregistrement de pièce jointe et datent de plus de 7 jours. |
| `list-context-purge` | Tous les jours à 03:30 | Supprime les filtres de liste enregistrés que personne n'a utilisés depuis 90 jours. |
| `auth-event-retention` | Tous les jours à 03:40 | Supprime du journal d'audit les événements de connexion plus anciens que la conservation réglée sur la page [Sécurité](../security.md) (365 jours par défaut). |
| `ai-conversation-retention` | Tous les jours à 02:00 | Archive et purge les conversations d'IA selon les paramètres de conservation. |
| `ai-search-index-reindex` | Tous les jours à 03:00 | Reconstruit l'index de recherche utilisé par les fonctions d'IA. |
| `ai-agent-activity-retention-purge` | Tous les jours à 03:25 | Supprime l'activité des agents plus ancienne que la durée de conservation de chaque agent. |
| `ai-mutation-preview-expiration` | Toutes les 5 minutes | Fait expirer les aperçus de modifications par l'IA que personne n'a approuvés à temps. |
| `ai-helpdesk-glpi-new-ticket-ingestion` | Toutes les 5 minutes | Lit les nouveaux tickets GLPI pour l'agent de helpdesk. |
| `ai-sre-monitoring-alert-ingestion` | Toutes les 5 minutes | Lit les nouvelles alertes de l'outil de supervision connecté pour l'agent SRE. |
| `glpi-inventory-read` | Toutes les 6 heures | Lit l'inventaire des logiciels du GLPI connecté et met à jour les serveurs déjà décidés. |
| `kad-inventory-review` | Toutes les 5 minutes, et au démarrage | Reprend les vérifications d'inventaire de Kad qu'un arrêt ou une limite a interrompues. |
| `netbox-inventory-sync` | Toutes les heures | Garde les actifs alignés sur l'inventaire Netbox connecté. |

Les tâches des fonctions Entra, Netbox, GLPI, supervision et IA n'ont rien à faire tant que la fonction correspondante n'est pas configurée.

Avec plusieurs processus API (`API_WORKERS`), chaque tâche ne s'exécute toujours qu'une fois par horaire prévu : les processus s'accordent par la base de données sur celui qui l'exécute. Quand l'API s'arrête (une mise à jour), une tâche en cours dispose du temps de drainage pour se terminer ; une tâche encore en cours à ce moment apparaît en échec (« interrupted ») dans la liste des tâches planifiées et s'exécute de nouveau à son horaire suivant.

Les tâches ont besoin que l'API s'exécute comme un processus de longue durée, ce que font les conteneurs. `check-expirations` et `send-weekly-reviews` construisent les liens de leurs e-mails à partir de `APP_BASE_URL`. S'il n'est pas défini, elles sautent leur travail et l'API écrit une ligne dans le journal (« application URL is not configured »). Si aucun transport d'e-mail sortant n'est configuré, elles n'envoient rien.
