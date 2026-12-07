# Installer sur Kubernetes

Kadratis fournit un chart Helm pour un cluster Kubernetes que vous exploitez. Il se trouve dans le dépôt, dans `infra/helm/kadratis`, et chaque version porte le sien : le chart d'une version installe les images de cette version. Avant la publication de chaque version, une recette l'installe, y fait la mise à jour depuis la version précédente et revient en arrière, sur un cluster de test.

Le chart installe :

- l'API, en **une seule instance**. Sa charge se règle avec `API_WORKERS`, le nombre de processus API dans cette instance : deux pour une cinquantaine de personnes qui travaillent en même temps (voir [Dimensionner l'API](#size-the-api)) ;
- le conteneur web, qui sert l'application et relaie `/api` vers l'API ;
- une entrée (ingress), le point d'entrée unique : tous les chemins vont au conteneur web.

Vous fournissez PostgreSQL, le stockage compatible S3 et, si vous les utilisez, le relais de messagerie et l'annuaire. Les commandes ci-dessous utilisent la release `kadratis` dans le namespace `kadratis`. Avec un autre nom de release, les déploiements s'appellent `<release>-kadratis-api` et `<release>-kadratis-web`.

## Prérequis

| Composant | Exigence |
|-----------|----------|
| Cluster | Kubernetes 1.29 ou plus récent, avec un contrôleur d'entrée et un certificat TLS pour le nom qu'ouvrent les utilisateurs. Les pods du chart tournent sous des utilisateurs non root, avec un système de fichiers en lecture seule : ils respectent le niveau `restricted` de Pod Security. |
| Outils | `kubectl`, Helm et Git sur la machine d'où vous installez. La recette utilise Helm 4. |
| PostgreSQL | Version 16 ou plus récente, hors du cluster ou dedans, avec les extensions et le rôle applicatif dédié des [prérequis](installation.md#prerequis). |
| Stockage | Un bucket compatible S3 et ses clés, comme dans les [prérequis](installation.md#prerequis). |
| Images | Les nœuds téléchargent `ghcr.io/kanap-hq/kadratis-api` et `kadratis-web`, qui sont publiques. Le chart demande des images de la version 26.12.1 ou plus récente. |

## Obtenir le chart

La branche `stable` pointe toujours vers la dernière version publiée :

```bash
git clone https://github.com/kanap-hq/KANAP.git kadratis
cd kadratis
git checkout stable
```

Pour installer une version précise, extrayez plutôt son tag (par exemple `git checkout v26.12.2`). Le chart nomme alors les images de cette version.

## Valeurs minimales

Écrivez vos valeurs dans un fichier à vous, par exemple `kadratis-values.yaml`. `infra/helm/kadratis/values.yaml` décrit chaque réglage ; la page [Configuration](configuration.md) décrit chaque variable.

```yaml
config:
  DEPLOYMENT_MODE: single-tenant
  ADMIN_EMAIL: admin@company.com
  APP_BASE_URL: https://kadratis.company.com
  CORS_ORIGINS: https://kadratis.company.com
  S3_ENDPOINT: https://s3.company.com
  S3_BUCKET: kadratis-files

existingSecret: kadratis-env

env:
  RATE_LIMIT_TRUST_PROXY: "true"
  APP_ENV: production
  S3_FORCE_PATH_STYLE: "true"

ingress:
  className: my-ingress-class
  host: kadratis.company.com
  annotations: {}
  tls:
    - secretName: kadratis-tls
      hosts: [kadratis.company.com]
```

- **`config`** : les six variables requises qui ne sont pas secrètes. Chacune doit être renseignée : une variable vide arrête `helm install` avec `config.<name> is required`. `ADMIN_EMAIL` crée le premier administrateur, au premier démarrage seulement.
- **Secrets** : `existingSecret` nomme un Secret à vous dans le namespace. Il contient `ADMIN_PASSWORD`, `JWT_SECRET`, `DATABASE_URL`, `AWS_ACCESS_KEY_ID` et `AWS_SECRET_ACCESS_KEY`, plus toute autre variable secrète (`SMTP_PASSWORD`, par exemple). Sans `existingSecret`, renseignez les cinq mêmes clés sous `secrets` (et les autres sous `secretEnv`) : le chart écrit alors le Secret lui-même, et une valeur modifiée redémarre l'API.
- **`env`** : toute autre variable, par son nom, en texte. `RATE_LIMIT_TRUST_PROXY: "true"` compte le contrôleur d'entrée comme l'unique proxy devant l'API. Ajoutez `API_WORKERS` ici, et dimensionnez `api.resources` en conséquence (voir [Dimensionner l'API](#size-the-api)).
- **`ingress`** : la classe, le nom d'hôte et le Secret TLS de votre cluster. Les annotations sont vides par défaut. Renseignez celles de votre contrôleur pour qu'il laisse passer des corps de 80 Mo (un chargement de fichier budgétaire envoie jusqu'à 72 Mo) et des requêtes de 300 secondes (exports et imports). Le nom de ces annotations dépend du contrôleur : voir sa documentation.

Créez le Secret avant l'installation :

```bash
kubectl create namespace kadratis
kubectl -n kadratis create secret generic kadratis-env \
  --from-literal=ADMIN_PASSWORD='<12 characters or more>' \
  --from-literal=JWT_SECRET="$(openssl rand -hex 32)" \
  --from-literal=DATABASE_URL='postgres://kanap:<password>@<host>:5432/kanap?sslmode=require' \
  --from-literal=AWS_ACCESS_KEY_ID='<access key>' \
  --from-literal=AWS_SECRET_ACCESS_KEY='<secret key>'
```

`DATABASE_URL` nomme le rôle applicatif dédié : voir [Requis : base de données](configuration.md#requis-base-de-donnees) pour le rôle et le `sslmode` à utiliser.

## Dimensionner l'API { #size-the-api }

Pour une cinquantaine de personnes qui travaillent en même temps, faites tourner deux processus API et donnez ces ressources au conteneur de l'API :

```yaml
env:
  API_WORKERS: "2"

api:
  resources:
    requests:
      cpu: 500m
      memory: 1Gi
    limits:
      memory: 1536Mi
```

Mesures avec 50 utilisateurs actifs sur 5 000 lignes de budget, sur une machine de 8 cœurs, avec PostgreSQL dans le même cluster :

| `API_WORKERS` | Mémoire du conteneur au repos | En charge | Pic | Processeur moyen | Temps de réponse, médiane / 95e centile |
|---|---|---|---|---|---|
| 1 | 318 Mi | 419 Mi | 530 Mi | 0,32 cœur | 7 / 43 ms |
| 2 | 644 Mi | 830 Mi | 896 Mi | 0,39 cœur | 5 / 39 ms |
| 4 | 1 254 Mi | 1 556 Mi | 1 569 Mi | 0,47 cœur | 5 / 38 ms |

- **Processus.** Chacun prend environ 0,3 Go au repos et 0,4 Go en charge. À partir de deux, le processus de supervision ajoute quelques Mo. Un processus tient cette charge. Le second sert aux requêtes longues (imports, exports, rapports) : pendant que l'une s'exécute, l'autre processus continue de répondre à tous les autres.
- **Mémoire.** La limite par défaut du chart, `1536Mi`, laisse environ 640 Mi au-dessus du pic de deux processus pour les requêtes lourdes. Quatre processus demandent `limits.memory: 2Gi`. Les demandes par défaut du chart sont plus basses : `250m` est sous la moyenne d'un seul processus, et `512Mi` sous la mémoire de deux. Réglez-les comme ci-dessus.
- **Processeur.** Un cœur suffit à l'API pour cette charge.
- **`DB_POOL_MAX`.** La valeur par défaut (20) convient. Au plus 8 requêtes se sont exécutées à la fois, et au plus 22 connexions étaient ouvertes. Deux processus peuvent ouvrir 2 × 20 = 40 connexions, bien en dessous du `max_connections` de PostgreSQL, 100, moins 15 environ (voir [Capacité et performance](configuration.md#facultatif-capacite-et-performance)).

La mesure ne couvre ni les requêtes lourdes (imports, exports, rapports, Kad), ni une base sur un autre serveur, ni plus de lignes de budget. Pour la refaire, lancez `KUBE_BENCH_WORKERS="1 2 4" scripts/onprem/kube-bench.sh` depuis le dépôt : il installe le chart sur un cluster kind jetable, charge les mêmes données de test et écrit ces chiffres dans `summary.md`.

## Installer

```bash
helm install kadratis infra/helm/kadratis -n kadratis -f kadratis-values.yaml --wait --timeout 15m
kubectl -n kadratis rollout status deployment/kadratis-api
kubectl -n kadratis logs deployment/kadratis-api -c migrate
```

Le pod de l'API démarre par un conteneur à part, `migrate`, qui exécute les migrations de la base puis s'arrête. L'API ne démarre qu'une fois ce conteneur terminé avec succès : aucune requête n'est servie pendant les migrations. Sur une base neuve, le journal de `migrate` se termine par `[entrypoint] Migrations complete (N executed).`, et le premier démarrage de l'API crée l'organisation et l'administrateur.

Ouvrez l'adresse de `APP_BASE_URL` et connectez-vous avec `ADMIN_EMAIL` et `ADMIN_PASSWORD`. Changez ensuite ce mot de passe dans **Mon compte** → **Sécurité** (voir [Première connexion](installation.md#premiere-connexion)). Le [test de fumée](operations.md#procedure-de-mise-a-jour) de la page Opérations fonctionne aussi contre une installation Kubernetes : renseignez `KANAP_URL` avec l'adresse qu'ouvrent les utilisateurs.

**Accès aux données par périmètre (facultatif).** Exécutez le script de [l'accès aux données par périmètre](installation.md#optional-data-scoped-access) sur votre PostgreSQL, puis redémarrez l'API avec `kubectl -n kadratis rollout restart deployment/kadratis-api`.

## Mettre à jour { #upgrade }

1. Lisez les entrées du journal des modifications de la nouvelle version, comme à l'étape 1 de la [procédure de mise à jour](operations.md#procedure-de-mise-a-jour). Faites ce que demandent les entrées marquées « Action required ».
2. Sauvegardez la base et le bucket (voir [Sauvegarde et restauration](#backup-and-restore) ci-dessous). Les migrations ne vont que dans un sens : cette copie est le chemin du retour.
3. Extrayez la nouvelle version, puis mettez la release à jour avec le même fichier de valeurs :

    ```bash
    git fetch --tags origin stable
    git checkout stable
    git pull origin stable
    helm upgrade kadratis infra/helm/kadratis -n kadratis -f kadratis-values.yaml --wait --timeout 15m
    ```

4. Vérifiez la mise à jour : `kubectl -n kadratis rollout status deployment/kadratis-api`, puis le journal de `migrate`, qui indique `Migrations complete (N executed).` avec le nombre de nouvelles migrations. Lancez le test de fumée.

La mise à jour arrête d'abord l'API de la version précédente. Le nouveau pod exécute ensuite son conteneur `migrate`, et la nouvelle API démarre quand il a terminé. La version précédente ne sert jamais sur le nouveau schéma. Entre l'arrêt et le démarrage de la nouvelle API, les utilisateurs n'obtiennent aucune réponse de l'API : prévoyez la mise à jour à un moment calme. Une migration longue ne fait pas échouer la mise à jour. Quand elle dure plus que le `--timeout` de `helm`, `helm` signale un échec alors que la migration continue : suivez-la avec le journal de `migrate` et `kubectl rollout status`.

**Une migration en échec** n'applique aucune des migrations de son passage. Le conteneur `migrate` repart alors après une pause, et son journal donne la cause. Corrigez la cause et la tentative suivante passe, ou revenez en arrière.

## Revenir en arrière { #roll-back }

Un retour arrière remet la copie de la base prise avant la mise à jour, puis la version précédente. La version précédente ne démarre jamais sur le nouveau schéma. La recette du chart joue ces étapes dans cet ordre :

1. Arrêtez l'API et attendez que son pod ait disparu. La deuxième commande n'affiche plus rien quand il a disparu :

    ```bash
    kubectl -n kadratis scale deployment/kadratis-api --replicas 0
    kubectl -n kadratis get pods -l app.kubernetes.io/instance=kadratis,app.kubernetes.io/component=api
    ```

2. Recréez la base et restaurez la copie, en administrateur PostgreSQL (voir [Restauration](#restore) ci-dessous).
3. Listez les révisions de la release, puis revenez à celle d'avant la mise à jour :

    ```bash
    helm history kadratis -n kadratis
    helm rollback kadratis <revision> -n kadratis
    ```

4. Redémarrez l'API et attendez qu'elle soit prête. Helm peut laisser le nombre d'instances à 0 après le changement fait avec `kubectl` à l'étape 1 : la première commande le remet à 1.

    ```bash
    kubectl -n kadratis scale deployment/kadratis-api --replicas 1
    kubectl -n kadratis rollout status deployment/kadratis-api
    ```

Le conteneur `migrate` ne trouve aucune migration en attente sur la base restaurée. Si des fichiers ont été ajoutés ou supprimés depuis la sauvegarde, restaurez aussi la copie du bucket.

## Sauvegarde et restauration { #backup-and-restore }

Ce qu'il faut garder et les règles d'une restauration sont ceux de [Sauvegarde et restauration](operations.md#sauvegarde-et-restauration). Sur Kubernetes :

- **Base de données.** Utilisez les sauvegardes de votre service PostgreSQL, ou un dump : `pg_dump -Fc -f kadratis.dump kanap` en administrateur PostgreSQL.
- **Fichiers.** Copiez le bucket avec les outils de votre stockage, ou avec `rclone` comme le montre la page Opérations.
- **Configuration.** Gardez votre fichier de valeurs et le contenu du Secret, hors du cluster. Ils contiennent tous les secrets de l'installation.

`helm uninstall kadratis -n kadratis` supprime tous les objets de la release. La base et le bucket restent tels quels.

### Restauration { #restore }

L'API arrêtée (étape 1 de [Revenir en arrière](#roll-back)), recréez la base au nom du rôle applicatif et restaurez le dump en administrateur PostgreSQL :

```bash
psql -X -v ON_ERROR_STOP=1 -d postgres -c 'DROP DATABASE IF EXISTS kanap WITH (FORCE)' -c 'CREATE DATABASE kanap OWNER kanap TEMPLATE template0'
pg_restore -d kanap kadratis.dump
```

Lancez `pg_restore` sans `--no-owner`, et créez d'abord le rôle `kanap_data_limited` si vous utilisez l'accès aux données par périmètre : la section [Restauration](operations.md#restauration) de la page Opérations explique les deux et donne les contrôles à faire après la restauration. Revenez ensuite à la version précédente et redémarrez l'API (étapes 3 et 4 de [Revenir en arrière](#roll-back)).

## Sondes et arrêts { #probes-and-stops }

| Conteneur | Sonde | Valeurs |
|-----------|-------|----------|
| `migrate` | aucune | S'exécute une fois à chaque démarrage du pod de l'API, quelle que soit sa durée. |
| `api` | démarrage : `GET /health` | Toutes les 5 secondes, pendant deux minutes au plus : le premier démarrage sur une base neuve crée l'organisation. |
| `api` | vivacité : `GET /health` | Toutes les 10 secondes. |
| `api` | disponibilité : `GET /health/ready` | Toutes les 5 secondes, 3 secondes pour répondre. Elle répond `503` quand la base ne répond pas ou qu'une migration est en attente : l'API ne reçoit alors plus de trafic et n'est pas redémarrée. |
| `web` | vivacité et disponibilité : `GET /` | Toutes les 10 et 5 secondes. |

[Supervision](operations.md#supervision) explique les réponses de `/health` et `/health/ready`.

**Arrêts.** Quand un pod de l'API ou du conteneur web s'arrête, il attend d'abord 5 secondes (`preStopSeconds`), pour que le service ne lui envoie plus de nouvelle connexion. L'API termine ensuite ses requêtes en cours, ses e-mails en file et ses tâches de fond en cours. Avec les valeurs par défaut, chaque pod dispose de 35 secondes en tout. `SHUTDOWN_DRAIN_TIMEOUT_MS` dans `env` allonge la part de l'API, et le chart allonge d'autant le délai du pod.

## Dépannage

| Symptôme | Cause | Que faire |
|----------|-------|-----------|
| `helm install` s'arrête avec `config.<name> is required` ou `secrets.<name> is required` | Une valeur requise est vide | Renseignez-la dans le fichier de valeurs, ou dans votre Secret avec `existingSecret` |
| Le pod de l'API reste en `Init` ou `Init:CrashLoopBackOff` | Les migrations échouent, ou la base est injoignable | Lisez `kubectl -n kadratis logs deployment/kadratis-api -c migrate`, et le [tableau de dépannage](operations.md#depannage) de la page Opérations pour les messages `[entrypoint]` |
| `ImagePullBackOff` | Les nœuds n'atteignent pas `ghcr.io`, ou le tag de l'image n'existe pas | Ouvrez l'accès sortant vers `ghcr.io`. Vérifiez `image.api.tag` et `image.web.tag` : version 26.12.1 ou plus récente |
| Le pod de l'API tourne mais n'est pas prêt | `/health/ready` répond `503` : la base ne répond pas, ou une migration est en attente | Lisez `kubectl -n kadratis logs deployment/kadratis-api -c api` |
| `413` sur un envoi de fichier, ou `504` sur un long export | Les limites du contrôleur d'entrée | Renseignez les annotations de votre contrôleur pour 80 Mo et 300 secondes |
| Tout le monde partage une même limite de connexion (`429` pour beaucoup d'utilisateurs) | L'adresse du client n'atteint pas l'API | Gardez `RATE_LIMIT_TRUST_PROXY: "true"` et vérifiez que le contrôleur d'entrée envoie `X-Forwarded-For` |
| Une valeur modifiée de votre propre Secret reste sans effet | L'API lit son Secret au démarrage | `kubectl -n kadratis rollout restart deployment/kadratis-api` |
