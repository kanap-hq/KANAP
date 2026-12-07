#!/usr/bin/env bash
# Acceptance run of the Kubernetes chart (infra/helm/kadratis) on a throwaway kind cluster.
#
# Creates the cluster, puts a test PostgreSQL, a test S3 store (RustFS) and an ingress-nginx
# controller in it, then checks, stopping at the first failure:
#   1. installation: the migrate container of the API pod completes, then the API becomes ready;
#   2. the administrator signs in through the ingress;
#   3. a file attached to a task is read back (scripts/smoke/recette.mjs, KANAP_WRITE=1);
#   4. a stopped API or web pod waits before the signal, then ends by itself before the kill,
#      and the API comes back ready on the migrated database;
#   5. helm uninstall leaves nothing of the release;
#   6. upgrade: the previous published version, installed on a new database with a Secret made
#      by hand (existingSecret), gets a witness (a task with a 5 MB attachment), then helm upgrade
#      to the images under test: the migrations run once, no request is served between the start
#      and the end of the migrations, the API is ready and the witness reads back the same;
#   7. rollback, as the manual says: the API is stopped, the database copy taken before the
#      upgrade is restored (no API pod runs from the stop to the end of the restore), helm rollback
#      to the previous images, the API is started again: its migrate container runs no migration,
#      the API serves the previous version and the witness reads back the same.
# The cluster is deleted at the end, on success or failure.
#
# Needs docker, kind, kubectl, helm, node, openssl, curl and git. Settings (environment variables):
#   KADRATIS_API_IMAGE, KADRATIS_WEB_IMAGE  images to test, pulled when not in the local Docker. Unset:
#                                           built from this checkout (kadratis-api:kube-recette, kadratis-web:kube-recette).
#   KADRATIS_FROM_API_IMAGE, KADRATIS_FROM_WEB_IMAGE  images of the version the upgrade starts from.
#                             Unset: ghcr.io/kanap-hq/kadratis-*:<version>, the last version tag before
#                             this commit (git describe --tags --abbrev=0 HEAD^), pulled anonymously.
#   KUBE_RECETTE_NODE_IMAGE   kind node image, i.e. the Kubernetes version. Unset: kind's default.
#   KUBE_RECETTE_PORT         port of the ingress on 127.0.0.1 (default 8096).
#   KUBE_RECETTE_NODE_MEMORY  memory limit of the kind node container (default 6g).
#   KUBE_RECETTE_LOG_DIR      where logs, kubeconfig and diagnostics go (default: a new temporary directory).
#   KIND, KUBECTL, HELM       the binaries (default: from PATH).
# Exit code 0 when every check passed, 1 otherwise.
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
HERE="$ROOT/scripts/onprem/kube-recette"
CHART="$ROOT/infra/helm/kadratis"
KIND="${KIND:-kind}"
KUBECTL="${KUBECTL:-kubectl}"
HELM="${HELM:-helm}"
PORT="${KUBE_RECETTE_PORT:-8096}"
NODE_MEMORY="${KUBE_RECETTE_NODE_MEMORY:-6g}"
LOG_DIR="${KUBE_RECETTE_LOG_DIR:-$(mktemp -d -t kube-recette.XXXXXX)}"
CLUSTER=kadratis-recette
NODE="$CLUSTER-control-plane"
NS=kadratis
DEPS_NS=kube-recette
API_PODS=app.kubernetes.io/instance=kadratis,app.kubernetes.io/component=api
BASE_URL="http://127.0.0.1:$PORT"
DEPENDENCY_IMAGES=(postgres:16 rustfs/rustfs:1.0.1 registry.k8s.io/ingress-nginx/controller:v1.15.1)

mkdir -p "$LOG_DIR"
export KUBECONFIG="$LOG_DIR/kubeconfig"
STARTED=$SECONDS
CREATED=""
SAMPLER=""
POLLER=""
WATCHER=""

say() { printf '[kube-recette %3ss] %s\n' "$((SECONDS - STARTED))" "$*"; }

# Keeps what explains a failure, then stops.
fail() {
  say "FAILED: $*"
  if [[ -n "$CREATED" ]]; then
    "$KUBECTL" get pods,jobs -A -o wide > "$LOG_DIR/failure-pods.txt" 2>&1 || true
    "$KUBECTL" -n "$NS" get events --sort-by=.lastTimestamp > "$LOG_DIR/failure-events.txt" 2>&1 || true
    "$KUBECTL" -n "$NS" logs deployment/kadratis-api -c migrate > "$LOG_DIR/failure-migrate.log" 2>&1 || true
    "$KUBECTL" -n "$NS" logs deployment/kadratis-api -c api > "$LOG_DIR/failure-api.log" 2>&1 || true
    say "Diagnostics in $LOG_DIR (failure-*)."
  fi
  exit 1
}

cleanup() {
  local status=$?
  for pid in "$SAMPLER" "$POLLER" "$WATCHER"; do [[ -n "$pid" ]] && kill "$pid" 2> /dev/null || true; done
  rm -f "$LOG_DIR/images.tar"
  if [[ -n "$CREATED" ]]; then
    say "Deleting the cluster."
    "$KIND" delete cluster --name "$CLUSTER" > "$LOG_DIR/kind-delete.log" 2>&1 || say "kind delete cluster failed: see $LOG_DIR/kind-delete.log"
  fi
  if [[ -s "$LOG_DIR/memory.log" ]]; then
    say "Peak memory of the cluster node: $(peak_memory) (samples in $LOG_DIR/memory.log)."
  fi
  say "$([[ $status -eq 0 ]] && echo PASSED || echo "ended with code $status") in $((SECONDS - STARTED)) s. Logs: $LOG_DIR"
  exit "$status"
}
trap cleanup EXIT
trap 'fail "line $LINENO: $BASH_COMMAND"' ERR

# The highest "used" value of docker stats, in MiB.
peak_memory() {
  awk '{ v = $1; u = v; sub(/[0-9.]+/, "", u); sub(/[A-Za-z]+$/, "", v); v += 0;
         m = (u == "GiB") ? v * 1024 : (u == "KiB") ? v / 1024 : (u == "B") ? v / 1048576 : v;
         if (m > max) max = m } END { printf "%d MiB", max }' "$LOG_DIR/memory.log"
}

secret() { openssl rand -hex "${1:-16}"; }

# Waits for a rollout, or fails naming it.
rolled_out() {
  "$KUBECTL" -n "$1" rollout status "deployment/$2" --timeout "${3:-300s}" > /dev/null || fail "deployment $1/$2 not ready"
}

# Waits until no pod of the selector is left.
no_pods_left() {
  local _
  for _ in $(seq 60); do
    [[ -z "$("$KUBECTL" -n "$NS" get pods -l "$1" -o name)" ]] && return 0
    sleep 2
  done
  fail "pods $1 still there after 120 s"
}

# In the test PostgreSQL, as its superuser.
pg() { "$KUBECTL" -n "$DEPS_NS" exec deploy/postgres -- "$@"; }

# An empty database kanap, owned by kanap, with the extensions, as the init script of
# dependencies.yaml makes it.
new_database() {
  pg psql -v ON_ERROR_STOP=1 -q -U postgres -c "DROP DATABASE IF EXISTS kanap WITH (FORCE)" -c "CREATE DATABASE kanap OWNER kanap" > /dev/null
  pg psql -v ON_ERROR_STOP=1 -q -U postgres -d kanap -c "CREATE EXTENSION IF NOT EXISTS citext" -c "CREATE EXTENSION IF NOT EXISTS pgcrypto" \
    -c 'CREATE EXTENSION IF NOT EXISTS "uuid-ossp"' -c "CREATE EXTENSION IF NOT EXISTS pg_trgm" -c "CREATE EXTENSION IF NOT EXISTS unaccent" \
    -c "GRANT ALL ON SCHEMA public TO kanap" > /dev/null
}

api_pod() { "$KUBECTL" -n "$NS" get pods -l "$API_PODS" -o jsonpath='{.items[0].metadata.name}'; }

# The witness of the upgrade: write, or read back and compare.
witness() {
  KANAP_URL="$BASE_URL" KANAP_EMAIL="$ADMIN_EMAIL" KANAP_PASSWORD="$ADMIN_PASSWORD" \
    node "$HERE/witness.mjs" "$1" "$LOG_DIR/witness.json" >> "$LOG_DIR/witness.log" 2>&1 || fail "witness $1 (see $LOG_DIR/witness.log)"
  say "Witness: $(tail -n 1 "$LOG_DIR/witness.log")"
}

check_prerequisites() {
  for tool in docker "$KIND" "$KUBECTL" "$HELM" node openssl curl git; do
    command -v "$tool" > /dev/null || fail "$tool not found"
  done
  if "$KIND" get clusters 2> /dev/null | grep -qx "$CLUSTER"; then
    fail "a kind cluster named $CLUSTER exists already: delete it first (kind delete cluster --name $CLUSTER)"
  fi
  if (exec 3<> "/dev/tcp/127.0.0.1/$PORT") 2> /dev/null; then
    fail "port $PORT of 127.0.0.1 is taken: set KUBE_RECETTE_PORT"
  fi
}

images() {
  if [[ -z "${KADRATIS_API_IMAGE:-}" ]]; then
    API_IMAGE=kadratis-api:kube-recette
    say "Building $API_IMAGE from $ROOT."
    docker build --target runtime --build-context "help-docs=$ROOT/doc/help/docs" -t "$API_IMAGE" "$ROOT/backend" \
      > "$LOG_DIR/build-api.log" 2>&1 || fail "API image build (see $LOG_DIR/build-api.log)"
  else
    API_IMAGE="$KADRATIS_API_IMAGE"
  fi
  if [[ -z "${KADRATIS_WEB_IMAGE:-}" ]]; then
    WEB_IMAGE=kadratis-web:kube-recette
    say "Building $WEB_IMAGE from $ROOT."
    docker build -t "$WEB_IMAGE" "$ROOT/frontend" > "$LOG_DIR/build-web.log" 2>&1 || fail "web image build (see $LOG_DIR/build-web.log)"
  else
    WEB_IMAGE="$KADRATIS_WEB_IMAGE"
  fi
  local from=""
  if [[ -z "${KADRATIS_FROM_API_IMAGE:-}" || -z "${KADRATIS_FROM_WEB_IMAGE:-}" ]]; then
    from="$(git -C "$ROOT" describe --tags --abbrev=0 --match 'v*' HEAD^ 2> /dev/null || true)"
    [[ -n "$from" ]] || fail "no version tag before this commit: set KADRATIS_FROM_API_IMAGE and KADRATIS_FROM_WEB_IMAGE"
  fi
  FROM_API_IMAGE="${KADRATIS_FROM_API_IMAGE:-ghcr.io/kanap-hq/kadratis-api:${from#v}}"
  FROM_WEB_IMAGE="${KADRATIS_FROM_WEB_IMAGE:-ghcr.io/kanap-hq/kadratis-web:${from#v}}"
  say "Images under test: $API_IMAGE, $WEB_IMAGE. Upgrade from: $FROM_API_IMAGE, $FROM_WEB_IMAGE."
  for image in "$API_IMAGE" "$WEB_IMAGE" "$FROM_API_IMAGE" "$FROM_WEB_IMAGE" "${DEPENDENCY_IMAGES[@]}"; do
    if [[ "$image" == *@* ]]; then fail "give $image by tag: kind loads images by name"; fi
    docker image inspect "$image" > /dev/null 2>&1 || docker pull -q "$image" >> "$LOG_DIR/pull.log" 2>&1 \
      || fail "cannot pull $image (see $LOG_DIR/pull.log)"
  done
}

create_cluster() {
  cat > "$LOG_DIR/kind-config.yaml" <<EOF
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
networking:
  apiServerAddress: "127.0.0.1"
  apiServerPort: 0
nodes:
  - role: control-plane
    extraPortMappings:
      - { containerPort: 80, hostPort: $PORT, listenAddress: "127.0.0.1", protocol: TCP }
EOF
  say "Creating the kind cluster $CLUSTER."
  CREATED=1
  "$KIND" create cluster --name "$CLUSTER" --config "$LOG_DIR/kind-config.yaml" --kubeconfig "$KUBECONFIG" \
    ${KUBE_RECETTE_NODE_IMAGE:+--image "$KUBE_RECETTE_NODE_IMAGE"} --wait 120s > "$LOG_DIR/kind-create.log" 2>&1 \
    || fail "kind create cluster (see $LOG_DIR/kind-create.log)"
  docker update --memory "$NODE_MEMORY" --memory-swap "$NODE_MEMORY" "$NODE" > /dev/null
  (trap - ERR; while sleep 2; do docker stats --no-stream --format '{{.MemUsage}}' "$NODE" 2> /dev/null >> "$LOG_DIR/memory.log" || true; done) &
  SAMPLER=$!
  say "Loading the images into the cluster."
  # One platform only: an image pulled for several platforms keeps only its own layers, and
  # `kind load docker-image` refuses the others.
  local platform
  platform="$(docker version --format '{{.Server.Os}}/{{.Server.Arch}}')"
  docker save --platform "$platform" -o "$LOG_DIR/images.tar" "$API_IMAGE" "$WEB_IMAGE" "$FROM_API_IMAGE" "$FROM_WEB_IMAGE" \
    "${DEPENDENCY_IMAGES[@]}" > "$LOG_DIR/kind-load.log" 2>&1 || fail "docker save (see $LOG_DIR/kind-load.log)"
  "$KIND" load image-archive --name "$CLUSTER" "$LOG_DIR/images.tar" >> "$LOG_DIR/kind-load.log" 2>&1 \
    || fail "kind load image-archive (see $LOG_DIR/kind-load.log)"
  rm -f "$LOG_DIR/images.tar"
}

dependencies() {
  say "Starting PostgreSQL, RustFS and the ingress controller."
  "$KUBECTL" create namespace "$DEPS_NS" > /dev/null
  DB_PASSWORD="$(secret)"
  DATABASE_URL="postgres://kanap:$DB_PASSWORD@postgres.$DEPS_NS:5432/kanap?sslmode=disable"
  S3_KEY="recette$(secret 6)"
  S3_SECRET="$(secret)"
  "$KUBECTL" -n "$DEPS_NS" create secret generic dependencies \
    --from-literal=POSTGRES_PASSWORD="$(secret)" --from-literal=KANAP_DB_PASSWORD="$DB_PASSWORD" \
    --from-literal=RUSTFS_ACCESS_KEY="$S3_KEY" --from-literal=RUSTFS_SECRET_KEY="$S3_SECRET" > /dev/null
  "$KUBECTL" apply -f "$HERE/dependencies.yaml" -f "$HERE/ingress-nginx.yaml" > "$LOG_DIR/apply-dependencies.log"
  rolled_out "$DEPS_NS" postgres
  rolled_out "$DEPS_NS" rustfs
  rolled_out ingress-nginx ingress-nginx-controller

  say "Creating the bucket."
  # With the S3 client of the API image: no other image needed.
  "$KUBECTL" -n "$DEPS_NS" run make-bucket --image "$API_IMAGE" --image-pull-policy Never --restart Never --rm -i --quiet \
    --env S3_KEY="$S3_KEY" --env S3_SECRET="$S3_SECRET" --command -- node -e '
      const { S3Client, CreateBucketCommand } = require("@aws-sdk/client-s3");
      new S3Client({ endpoint: "http://rustfs:9000", region: "us-east-1", forcePathStyle: true,
        credentials: { accessKeyId: process.env.S3_KEY, secretAccessKey: process.env.S3_SECRET } })
        .send(new CreateBucketCommand({ Bucket: "kadratis" }))
        .then(() => console.log("bucket created"), (e) => { console.error(e.message); process.exit(1); });' \
    > "$LOG_DIR/make-bucket.log" 2>&1 || fail "bucket creation (see $LOG_DIR/make-bucket.log)"

  # The restricted Pod Security level refuses any pod of the chart that would break it.
  "$KUBECTL" create namespace "$NS" > /dev/null
  "$KUBECTL" label namespace "$NS" pod-security.kubernetes.io/enforce=restricted pod-security.kubernetes.io/warn=restricted > /dev/null
}

# values_file <file> <API image> <web image> [existing Secret]: the settings of a release.
values_file() {
  cat > "$1" <<EOF
image:
  api: { repository: "${2%:*}", tag: "${2##*:}", pullPolicy: Never }
  web: { repository: "${3%:*}", tag: "${3##*:}", pullPolicy: Never }
existingSecret: "${4:-}"
config:
  DEPLOYMENT_MODE: single-tenant
  ADMIN_EMAIL: $ADMIN_EMAIL
  APP_BASE_URL: $BASE_URL
  CORS_ORIGINS: $BASE_URL
  S3_ENDPOINT: http://rustfs.$DEPS_NS:9000
  S3_BUCKET: kadratis
env:
  RATE_LIMIT_TRUST_PROXY: "true"
  S3_FORCE_PATH_STYLE: "true"
  S3_REGION: us-east-1
ingress:
  className: nginx
  # ingress-nginx lets 1 MB and 60 s through by default; the web container allows 80 MB and 300 s.
  annotations:
    nginx.ingress.kubernetes.io/proxy-body-size: 80m
    nginx.ingress.kubernetes.io/proxy-read-timeout: "300"
    nginx.ingress.kubernetes.io/proxy-send-timeout: "300"
EOF
}

# helm_release <log name> <helm arguments...>: runs helm, fails on an error or a warning.
helm_release() {
  local log="$LOG_DIR/helm-$1.log"
  shift
  "$HELM" "$@" > "$log" 2>&1 || fail "helm $1 (see $log)"
  if grep -qi 'warning' "$log"; then fail "helm $1 printed a warning (see $log)"; fi
}

install_chart() {
  ADMIN_EMAIL=admin@kube-recette.test
  ADMIN_PASSWORD="Kr-$(secret 12)"
  values_file "$LOG_DIR/values.yaml" "$API_IMAGE" "$WEB_IMAGE"
  # The secrets stay out of the log directory.
  say "Installing the chart (migrate container, then API, and web)."
  helm_release install install kadratis "$CHART" -n "$NS" -f "$LOG_DIR/values.yaml" \
    --set-string "secrets.ADMIN_PASSWORD=$ADMIN_PASSWORD" --set-string "secrets.JWT_SECRET=$(secret 32)" \
    --set-string "secrets.DATABASE_URL=$DATABASE_URL" \
    --set-string "secrets.AWS_ACCESS_KEY_ID=$S3_KEY" --set-string "secrets.AWS_SECRET_ACCESS_KEY=$S3_SECRET" \
    --wait --timeout 15m
}

# The migrate container of the API pod ran once and completed. Sets MIGRATIONS (executed),
# MIGRATED_FROM and MIGRATED_TO (its start and end, epoch seconds); its log in <name>-migrate.log.
migration_of() {
  local name=$1 pod status code from to restarts log="$LOG_DIR/$1-migrate.log"
  pod="$(api_pod)"
  "$KUBECTL" -n "$NS" logs "$pod" -c migrate > "$log" 2>&1 || fail "no log for the migrate container of $pod"
  [[ "$(grep -c 'Migrations complete' "$log")" == 1 ]] || fail "$name: the migrate container did not complete once (see $log)"
  MIGRATIONS="$(sed -n 's/.*Migrations complete (\([0-9]*\) executed).*/\1/p' "$log")"
  status="$("$KUBECTL" -n "$NS" get pod "$pod" -o jsonpath='{.status.initContainerStatuses[0].state.terminated.exitCode} {.status.initContainerStatuses[0].state.terminated.startedAt} {.status.initContainerStatuses[0].state.terminated.finishedAt} {.status.initContainerStatuses[0].restartCount}')"
  read -r code from to restarts <<< "$status"
  [[ "$code" == 0 && "$restarts" == 0 ]] || fail "$name: the migrate container of $pod ended with code $code after $restarts restarts (see $log)"
  MIGRATED_FROM="$(date -d "$from" +%s)"
  MIGRATED_TO="$(date -d "$to" +%s)"
}

check_order() {
  rolled_out "$NS" kadratis-api
  rolled_out "$NS" kadratis-web
  migration_of install
  local ready
  ready="$("$KUBECTL" -n "$NS" get pods -l "$API_PODS" \
    -o jsonpath='{.items[0].status.conditions[?(@.type=="Ready")].lastTransitionTime}')"
  if [[ -z "$ready" ]] || (( $(date -d "$ready" +%s) < MIGRATED_TO )); then
    fail "the API was ready ($ready) before the migrate container ended"
  fi
  say "Migrate container: $MIGRATIONS migrations, ended $((MIGRATED_TO - MIGRATED_FROM)) s after its start; API ready at $ready."
  "$KUBECTL" -n "$NS" logs deployment/kadratis-api -c api > "$LOG_DIR/api.log" 2>&1 || true
}

sign_in_and_attach() {
  say "Signing in through the ingress and attaching a file (scripts/smoke/recette.mjs)."
  KANAP_URL="$BASE_URL" KANAP_EMAIL="$ADMIN_EMAIL" KANAP_PASSWORD="$ADMIN_PASSWORD" KANAP_WRITE=1 \
    node "$ROOT/scripts/smoke/recette.mjs" > "$LOG_DIR/smoke.log" 2>&1 || fail "smoke checks (see $LOG_DIR/smoke.log)"
  grep -E 'Login|Attach file|Download attachment' "$LOG_DIR/smoke.log" || true
}

# Deletes the pod of a component and times its end: at least the preStop wait (it ran), less than
# the stop delay (the container ended by itself, before the kill).
stop_pod() {
  local component=$1 pod wait grace start elapsed
  pod="$("$KUBECTL" -n "$NS" get pods -l "app.kubernetes.io/component=$component" -o jsonpath='{.items[0].metadata.name}')"
  wait="$("$KUBECTL" -n "$NS" get pod "$pod" -o jsonpath='{.spec.containers[0].lifecycle.preStop.exec.command[1]}')"
  grace="$("$KUBECTL" -n "$NS" get pod "$pod" -o jsonpath='{.spec.terminationGracePeriodSeconds}')"
  start=$SECONDS
  "$KUBECTL" -n "$NS" delete pod "$pod" --timeout "$((grace + 30))s" > /dev/null || fail "deleting the $component pod"
  elapsed=$((SECONDS - start))
  [[ -n "$wait" && $elapsed -ge $wait && $elapsed -lt $grace ]] \
    || fail "the $component pod ended in $elapsed s: expected the preStop wait ($wait s) at least and less than its stop delay ($grace s)"
  say "The $component pod ended in $elapsed s (preStop wait $wait s, stop delay $grace s)."
}

stops() {
  stop_pod api
  stop_pod web
  rolled_out "$NS" kadratis-api
  rolled_out "$NS" kadratis-web
  curl -fsS -o /dev/null "$BASE_URL/api/health/ready" || fail "the API is not ready through the ingress after its restart"
  say "API and web are back, ready through the ingress."
}

uninstall() {
  say "Uninstalling the release."
  helm_release uninstall uninstall kadratis -n "$NS" --wait --timeout 5m
  no_pods_left app.kubernetes.io/instance=kadratis
  local left
  left="$("$KUBECTL" -n "$NS" get all,secrets,configmaps,ingresses,jobs -l app.kubernetes.io/instance=kadratis -o name)"
  [[ -z "$left" ]] || fail "helm uninstall left: $left"
  say "Nothing of the release is left."
}

# Every 0.2 s, the answer of /api/health/ready through the ingress: "<epoch ms> <HTTP status>",
# the time being the request's start. Each request runs on its own: one that hangs until its
# 2 s timeout while the API is down leaves no gap in which a short migration goes unseen. Stopped,
# the poller waits for the requests in flight.
start_poller() {
  (trap - ERR; set +e; trap 'wait; exit 0' TERM
    while :; do
      printf '%s %s\n' "$(date +%s%3N)" "$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE_URL/api/health/ready")" &
      sleep 0.2
    done >> "$LOG_DIR/upgrade-requests.log") &
  POLLER=$!
}

stop_poller() {
  kill "$POLLER" 2> /dev/null || true
  wait "$POLLER" 2> /dev/null || true
  POLLER=""
}

# No request answered 200 between the start and the end of the migrate container (its times are
# whole seconds: the window runs to the end of its last second). Answers before and after it prove
# that the requests went through.
check_no_service_during_migration() {
  local counts before during served after
  counts="$(awk -v from=$((MIGRATED_FROM * 1000)) -v to=$(((MIGRATED_TO + 1) * 1000)) '
    $1 < from && $2 == 200 { before++; last = $1 }
    $1 >= from && $1 < to { during++; if ($2 == 200) served++ }
    $1 >= to && $2 == 200 { after++; if (!first) first = $1 }
    END { printf "%d %d %d %d %.1f %.1f", before, during, served, after, (from - last) / 1000, (first - to) / 1000 }' \
    < <(sort -n "$LOG_DIR/upgrade-requests.log"))"
  read -r before during served after GAP_BEFORE GAP_AFTER <<< "$counts"
  (( before > 0 && after > 0 && during > 0 )) \
    || fail "upgrade: requests not seen on both sides of the migrations ($before before, $during during, $after after; see $LOG_DIR/upgrade-requests.log)"
  (( served == 0 )) || fail "upgrade: $served requests answered 200 while the migrations ran (see $LOG_DIR/upgrade-requests.log)"
  say "Upgrade: $during requests during the migrations, none served; last answer of the previous version ${GAP_BEFORE} s before their start, first of the new one about ${GAP_AFTER} s after their end."
}

upgrade() {
  say "Upgrade: installing $FROM_API_IMAGE on a new database, with a Secret made by hand (existingSecret)."
  new_database
  ADMIN_PASSWORD="Kr-$(secret 12)"
  "$KUBECTL" -n "$NS" create secret generic kadratis-own --from-literal=ADMIN_PASSWORD="$ADMIN_PASSWORD" \
    --from-literal=JWT_SECRET="$(secret 32)" --from-literal=DATABASE_URL="$DATABASE_URL" \
    --from-literal=AWS_ACCESS_KEY_ID="$S3_KEY" --from-literal=AWS_SECRET_ACCESS_KEY="$S3_SECRET" > /dev/null
  values_file "$LOG_DIR/values-previous.yaml" "$FROM_API_IMAGE" "$FROM_WEB_IMAGE" kadratis-own
  helm_release install-previous install kadratis "$CHART" -n "$NS" -f "$LOG_DIR/values-previous.yaml" --wait --timeout 15m
  witness write
  PREVIOUS_VERSION="$(served_version)"
  [[ -n "$PREVIOUS_VERSION" ]] || fail "upgrade: no version in /api/config/public of the previous release"
  say "Copying the database before the upgrade (pg_dump in the PostgreSQL pod)."
  pg pg_dump -U postgres -Fc -f /tmp/before-upgrade.dump kanap

  say "Upgrading to $API_IMAGE, $WEB_IMAGE."
  values_file "$LOG_DIR/values-upgrade.yaml" "$API_IMAGE" "$WEB_IMAGE" kadratis-own
  start_poller
  sleep 2
  helm_release upgrade upgrade kadratis "$CHART" -n "$NS" -f "$LOG_DIR/values-upgrade.yaml" --wait --timeout 15m
  sleep 2
  stop_poller
  migration_of upgrade
  say "Upgrade: the migrate container ran once ($MIGRATIONS migrations, $((MIGRATED_TO - MIGRATED_FROM)) s), the API is ready."
  check_no_service_during_migration
  witness read
}

# The version the API reports through the ingress (/api/config/public).
served_version() {
  curl -fsS "$BASE_URL/api/config/public" \
    | node -e 'let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => console.log(JSON.parse(s).version || ""))'
}

# Every second, the API pods of the release, into <name>: started by start_api_watch, read after
# stop_api_watch.
start_api_watch() {
  : > "$1"
  (trap - ERR; set +e
    while :; do "$KUBECTL" -n "$NS" get pods -l "$API_PODS" -o name >> "$1" 2> /dev/null; sleep 1; done) &
  WATCHER=$!
}

stop_api_watch() {
  kill "$WATCHER" 2> /dev/null || true
  wait "$WATCHER" 2> /dev/null || true
  WATCHER=""
}

# As the manual says: migrations only go forward, so a rollback puts back the copy taken before the
# upgrade, with the API stopped from before the restore until the previous images are in place.
rollback() {
  say "Rollback: stopping the API."
  "$KUBECTL" -n "$NS" scale deployment/kadratis-api --replicas 0 > /dev/null
  no_pods_left "$API_PODS"
  start_api_watch "$LOG_DIR/rollback-api-pods.log"
  say "Rollback: restoring the copy taken before the upgrade."
  new_database
  pg pg_restore -U postgres -d kanap --exit-on-error /tmp/before-upgrade.dump > "$LOG_DIR/pg-restore.log" 2>&1 \
    || fail "pg_restore (see $LOG_DIR/pg-restore.log)"
  stop_api_watch
  [[ ! -s "$LOG_DIR/rollback-api-pods.log" ]] \
    || fail "rollback: an API pod ran between the stop and the end of the restore (see $LOG_DIR/rollback-api-pods.log)"
  say "Rollback: no API pod ran during the restore. helm rollback to the previous images."
  helm_release rollback rollback kadratis 1 -n "$NS"
  # Helm may leave the replicas at 0 after the change made by kubectl.
  "$KUBECTL" -n "$NS" scale deployment/kadratis-api --replicas 1 > /dev/null
  rolled_out "$NS" kadratis-api
  rolled_out "$NS" kadratis-web
  local image served
  image="$("$KUBECTL" -n "$NS" get deployment kadratis-api -o jsonpath='{.spec.template.spec.containers[0].image}')"
  [[ "$image" == "$FROM_API_IMAGE" ]] || fail "rollback: the API runs $image, not $FROM_API_IMAGE"
  migration_of restore
  [[ "$MIGRATIONS" == 0 ]] || fail "rollback: the migrate container ran $MIGRATIONS migrations on the restored database (see $LOG_DIR/restore-migrate.log)"
  curl -fsS -o /dev/null "$BASE_URL/api/health/ready" || fail "rollback: the API is not ready through the ingress"
  served="$(served_version)"
  [[ "$served" == "$PREVIOUS_VERSION" ]] || fail "rollback: the API serves version $served, not $PREVIOUS_VERSION"
  say "Rollback: $image ready on the restored database, no migration run, version $served served."
  witness read
}

check_prerequisites
images
create_cluster
dependencies
install_chart
check_order
sign_in_and_attach
stops
uninstall
upgrade
rollback
say "Every check passed."
