# Install on Kubernetes

Kadratis ships a Helm chart for a Kubernetes cluster you run. It is in the repository, in `infra/helm/kadratis`, and each version carries its own: the chart of a version installs the images of that version. Before each version is published, an acceptance run installs it, upgrades to it from the previous version and rolls it back, on a test cluster.

The chart installs:

- the API, as **one instance**. Its load is set with `API_WORKERS`, the number of API processes inside that instance: two for about 50 people working at the same time (see [Size the API](#size-the-api));
- the web container, which serves the application and relays `/api` to the API;
- one ingress, the single entry point: every path goes to the web container.

You provide PostgreSQL, the S3-compatible storage and, if you use them, the mail relay and the directory. The commands below use the release name `kadratis` in the namespace `kadratis`. With another release name, the deployments are named `<release>-kadratis-api` and `<release>-kadratis-web`.

## Prerequisites

| Component | Requirement |
|-----------|-------------|
| Cluster | Kubernetes 1.29 or later, with an ingress controller and a TLS certificate for the name users open. The pods of the chart run as non-root users with a read-only file system: they pass the `restricted` Pod Security level. |
| Tools | `kubectl`, Helm and Git on the machine you install from. The acceptance run uses Helm 4. |
| PostgreSQL | Version 16 or later, outside the cluster or in it, with the extensions and the dedicated application role of [Prerequisites](installation.md#prerequisites). |
| Storage | An S3-compatible bucket and its keys, as in [Prerequisites](installation.md#prerequisites). |
| Images | The nodes download `ghcr.io/kanap-hq/kadratis-api` and `kadratis-web`, which are public. The chart needs images of version 26.12.1 or later. |

## Get the chart

The `stable` branch always points to the latest published version:

```bash
git clone https://github.com/kanap-hq/KANAP.git kadratis
cd kadratis
git checkout stable
```

To install a precise version, check out its tag instead (for example `git checkout v26.12.2`). The chart then names the images of that version.

## Minimal values

Write your values in a file of your own, for example `kadratis-values.yaml`. `infra/helm/kadratis/values.yaml` describes every setting; the [Configuration](configuration.md) page describes every variable.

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

- **`config`**: the six required settings that are not secret. Each one must be set: an empty one stops `helm install` with `config.<name> is required`. `ADMIN_EMAIL` creates the first administrator, at the first start only.
- **Secrets**: `existingSecret` names a Secret of your own in the namespace. It holds `ADMIN_PASSWORD`, `JWT_SECRET`, `DATABASE_URL`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`, plus any other secret variable (`SMTP_PASSWORD`, for example). Without `existingSecret`, set the same five keys under `secrets` (and the others under `secretEnv`): the chart then writes the Secret itself, and a changed value restarts the API.
- **`env`**: any other variable, by name, as text. `RATE_LIMIT_TRUST_PROXY: "true"` counts the ingress controller as the one proxy in front of the API. Add `API_WORKERS` here, and size `api.resources` with it (see [Size the API](#size-the-api)).
- **`ingress`**: the class, the host name and the TLS Secret of your cluster. The annotations are empty by default. Set those of your controller so that it lets through bodies of 80 MB (a budget file load sends up to 72 MB) and requests of 300 seconds (exports and imports). The names of these annotations depend on the controller: see its documentation.

Create the Secret before the installation:

```bash
kubectl create namespace kadratis
kubectl -n kadratis create secret generic kadratis-env \
  --from-literal=ADMIN_PASSWORD='<12 characters or more>' \
  --from-literal=JWT_SECRET="$(openssl rand -hex 32)" \
  --from-literal=DATABASE_URL='postgres://kanap:<password>@<host>:5432/kanap?sslmode=require' \
  --from-literal=AWS_ACCESS_KEY_ID='<access key>' \
  --from-literal=AWS_SECRET_ACCESS_KEY='<secret key>'
```

`DATABASE_URL` names the dedicated application role: see [Required: database](configuration.md#required-database) for the role and the `sslmode` to use.

## Size the API { #size-the-api }

For about 50 people working at the same time, run two API processes and give the API container these resources:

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

Measured with 50 active users on 5,000 budget lines, on one machine of 8 cores, with PostgreSQL in the same cluster:

| `API_WORKERS` | Container memory at rest | Under load | Peak | Average CPU | Response time, median / 95th percentile |
|---|---|---|---|---|---|
| 1 | 318 Mi | 419 Mi | 530 Mi | 0.32 core | 7 / 43 ms |
| 2 | 644 Mi | 830 Mi | 896 Mi | 0.39 core | 5 / 39 ms |
| 4 | 1,254 Mi | 1,556 Mi | 1,569 Mi | 0.47 core | 5 / 38 ms |

- **Processes.** Each one takes about 0.3 GB at rest and 0.4 GB under load. With two or more, the supervising process adds a few MB. One process carries this load. The second one is there for long requests (imports, exports, reports): while one runs, the other process keeps answering everyone else.
- **Memory.** The default limit of the chart, `1536Mi`, leaves about 640 Mi above the peak of two processes for heavy requests. Four processes need `limits.memory: 2Gi`. The default requests of the chart are lower: `250m` is below the average of even one process, and `512Mi` below the memory of two. Set them as above.
- **CPU.** One core is enough for the API at this load.
- **`DB_POOL_MAX`.** The default (20) fits. At most 8 queries ran at once and at most 22 connections were open. Two processes can open 2 × 20 = 40 connections, well under PostgreSQL's `max_connections` of 100 minus about 15 (see [Capacity and performance](configuration.md#optional-capacity-and-performance)).

The measure does not cover heavy requests (imports, exports, reports, Kad), a database on another server or more budget lines. To repeat it, run `KUBE_BENCH_WORKERS="1 2 4" scripts/onprem/kube-bench.sh` from the repository: it installs the chart on a throwaway kind cluster, loads the same test data and writes these figures in `summary.md`.

## Install

```bash
helm install kadratis infra/helm/kadratis -n kadratis -f kadratis-values.yaml --wait --timeout 15m
kubectl -n kadratis rollout status deployment/kadratis-api
kubectl -n kadratis logs deployment/kadratis-api -c migrate
```

The API pod starts with a container of its own, `migrate`, which runs the database migrations and exits. The API starts only after it has ended with success: no request is served while the migrations run. On a new database the migrate log ends with `[entrypoint] Migrations complete (N executed).`, and the first start of the API creates the organisation and the administrator.

Open the address of `APP_BASE_URL` and sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Then change that password in **My account** → **Security** (see [First login](installation.md#first-login)). The [smoke test](operations.md#upgrade-procedure) of the Operations page also runs against a Kubernetes installation: set `KANAP_URL` to the address users open.

**Data-scoped access (optional).** Run the script of [Data-scoped access](installation.md#optional-data-scoped-access) against your PostgreSQL, then restart the API with `kubectl -n kadratis rollout restart deployment/kadratis-api`.

## Upgrade { #upgrade }

1. Read the changelog entries of the new version, as in step 1 of the [upgrade procedure](operations.md#upgrade-procedure). Do what the entries marked "Action required" say.
2. Back up the database and the bucket (see [Backup and restore](#backup-and-restore) below). Migrations only go forward: this copy is the way back.
3. Check out the new version, then upgrade the release with the same values file:

    ```bash
    git fetch --tags origin stable
    git checkout stable
    git pull origin stable
    helm upgrade kadratis infra/helm/kadratis -n kadratis -f kadratis-values.yaml --wait --timeout 15m
    ```

4. Check the upgrade: `kubectl -n kadratis rollout status deployment/kadratis-api`, then the migrate log, which reads `Migrations complete (N executed).` with the number of new migrations. Run the smoke test.

The upgrade stops the API of the previous version first. Then the new pod runs its `migrate` container, and the new API starts once it has ended. The previous version never serves on the new schema. Users get no answer from the API between the stop and the start of the new API: plan the upgrade at a quiet time. A long migration does not mark the upgrade as failed. When it takes longer than the `--timeout` of `helm`, `helm` reports a failure while the migration goes on: follow it with the migrate log and `kubectl rollout status`.

**A failed migration** applies none of the migrations of its run. The `migrate` container then starts again after a pause, and its log gives the cause. Fix the cause and the next attempt goes through, or roll back.

## Roll back { #roll-back }

A rollback puts back the database copy taken before the upgrade, then the previous version. The previous version never starts on the new schema. The acceptance run of the chart plays these steps in this order:

1. Stop the API and wait until its pod is gone. The second command prints nothing once it is gone:

    ```bash
    kubectl -n kadratis scale deployment/kadratis-api --replicas 0
    kubectl -n kadratis get pods -l app.kubernetes.io/instance=kadratis,app.kubernetes.io/component=api
    ```

2. Recreate the database and restore the copy, as a PostgreSQL administrator (see [Restore](#restore) below).
3. List the revisions of the release, then go back to the one before the upgrade:

    ```bash
    helm history kadratis -n kadratis
    helm rollback kadratis <revision> -n kadratis
    ```

4. Start the API again and wait until it is ready. Helm may leave the number of instances at 0 after the change made with `kubectl` in step 1: the first command sets it back to 1.

    ```bash
    kubectl -n kadratis scale deployment/kadratis-api --replicas 1
    kubectl -n kadratis rollout status deployment/kadratis-api
    ```

The `migrate` container finds no pending migration on the restored database. If files were added or deleted since the backup, restore the bucket copy too.

## Backup and restore { #backup-and-restore }

What to keep and the rules of a restore are those of [Backup and restore](operations.md#backup-and-restore). On Kubernetes:

- **Database.** Use the backups of your PostgreSQL service, or a dump: `pg_dump -Fc -f kadratis.dump kanap` as a PostgreSQL administrator.
- **Files.** Copy the bucket with the tools of your storage, or with `rclone` as the Operations page shows.
- **Configuration.** Keep your values file and the content of the Secret, outside the cluster. They hold every secret of the installation.

`helm uninstall kadratis -n kadratis` removes every object of the release. The database and the bucket stay as they are.

### Restore { #restore }

With the API stopped (step 1 of [Roll back](#roll-back)), recreate the database owned by the application role and restore the dump as a PostgreSQL administrator:

```bash
psql -X -v ON_ERROR_STOP=1 -d postgres -c 'DROP DATABASE IF EXISTS kanap WITH (FORCE)' -c 'CREATE DATABASE kanap OWNER kanap TEMPLATE template0'
pg_restore -d kanap kadratis.dump
```

Run `pg_restore` without `--no-owner`, and create the role `kanap_data_limited` first when you use data-scoped access: the [Restore](operations.md#restore) section of the Operations page explains both, and gives the checks to run after the restore. Then go back to the previous version and start the API (steps 3 and 4 of [Roll back](#roll-back)).

## Probes and stops { #probes-and-stops }

| Container | Probe | Settings |
|-----------|-------|----------|
| `migrate` | none | Runs once at each start of the API pod, however long it takes. |
| `api` | start-up: `GET /health` | Every 5 seconds, up to two minutes: the first start on a new database creates the organisation. |
| `api` | liveness: `GET /health` | Every 10 seconds. |
| `api` | readiness: `GET /health/ready` | Every 5 seconds, 3 seconds to answer. It answers `503` when the database does not answer or a migration is pending: the API then gets no traffic and is not restarted. |
| `web` | liveness and readiness: `GET /` | Every 10 and 5 seconds. |

[Monitoring](operations.md#monitoring) explains the answers of `/health` and `/health/ready`.

**Stops.** When a pod of the API or of the web container stops, it first waits 5 seconds (`preStopSeconds`), so that the service sends it no new connection. The API then finishes its requests in progress, its queued emails and its running background jobs. With the default values, each pod has 35 seconds in all. `SHUTDOWN_DRAIN_TIMEOUT_MS` in `env` lengthens the API's share, and the chart lengthens the pod's delay with it.

## Troubleshooting

| Symptom | Cause | What to do |
|---------|-------|------------|
| `helm install` stops with `config.<name> is required` or `secrets.<name> is required` | A required value is empty | Set it in the values file, or in your Secret with `existingSecret` |
| The API pod stays in `Init` or `Init:CrashLoopBackOff` | The migrations fail, or the database cannot be reached | Read `kubectl -n kadratis logs deployment/kadratis-api -c migrate`, and the [troubleshooting table](operations.md#troubleshooting) of the Operations page for the `[entrypoint]` messages |
| `ImagePullBackOff` | The nodes cannot reach `ghcr.io`, or the image tag does not exist | Open outbound access to `ghcr.io`. Check `image.api.tag` and `image.web.tag`: version 26.12.1 or later |
| The API pod runs but is not ready | `/health/ready` answers `503`: the database does not answer, or a migration is pending | Read `kubectl -n kadratis logs deployment/kadratis-api -c api` |
| `413` on an upload, or `504` on a long export | The limits of the ingress controller | Set the annotations of your controller for 80 MB and 300 seconds |
| Everyone shares one sign-in limit (`429` for many users) | The client address does not reach the API | Keep `RATE_LIMIT_TRUST_PROXY: "true"` and check that the ingress controller sends `X-Forwarded-For` |
| A changed value of your own Secret has no effect | The API reads its Secret when it starts | `kubectl -n kadratis rollout restart deployment/kadratis-api` |
