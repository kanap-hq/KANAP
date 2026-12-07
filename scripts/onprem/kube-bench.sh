#!/usr/bin/env bash
# Load measure of the API deployed by the Kubernetes chart (infra/helm/kadratis), on a throwaway
# kind cluster: memory and processor of the API pod, and response times, at N virtual users, for
# one value of API_WORKERS after another, on the same database.
#
# Mounts the cluster as scripts/onprem/kube-recette.sh does (same test PostgreSQL, RustFS and
# ingress-nginx, from scripts/onprem/kube-recette/), installs the chart, loads the dataset of
# scripts/perf (generate-dataset.mjs, load-tenant.mjs: about seven minutes), then for each value of
# API_WORKERS: helm upgrade, a fresh start of the API pod, one minute at rest, then
# `bench.mjs load --vus N` on the budget list (default duration and ramp) through the ingress, as a
# person does. Every 5 s, beside the bench, the cgroups of the api and web containers are read on
# the kind node (memory.current, memory.peak, inactive_file, cpu.stat): the api container holds
# every API process of the pod. The cluster is deleted at the end, on success or failure.
#
# Needs docker, kind, kubectl, helm, node, psql, openssl, curl, git and systemd-run --user.
# Settings (environment variables):
#   KUBE_BENCH_OUT            where results go (default: a new temporary directory): bench JSON, pod
#                             samples, logs, summary.md.
#   KUBE_BENCH_SECRETS_DIR    where the bench credentials go, mode 600 (default ~/.cache/kadratis-kube-bench).
#   KUBE_BENCH_WORKERS        values of API_WORKERS, in order (default "1 4").
#   KUBE_BENCH_VUS            virtual users (default 50).
#   KUBE_BENCH_API_MEMORY     memory limit of the api container for every pass (default 2Gi: four
#                             processes at 0.4 GB each, as values.yaml counts, plus the supervisor).
#   KUBE_BENCH_PORT           port of the ingress on 127.0.0.1 (default 8097).
#   KUBE_BENCH_PG_PORT        port of the PostgreSQL port-forward on 127.0.0.1 (default 15433).
#   KUBE_BENCH_NODE_MEMORY    memory limit of the kind node container (default 6g).
#   KUBE_BENCH_MIN_AVAILABLE_MB  available memory the machine needs before the cluster is made
#                             (default 6144); below it the script waits 5 minutes, an hour at most.
#   KADRATIS_API_IMAGE, KADRATIS_WEB_IMAGE  images to measure. Unset: the published images of the
#                             last version tag of this checkout (git describe --tags --abbrev=0 HEAD).
#                             scripts/perf follows this checkout's routes: measure images built from it
#                             (kube-recette.sh builds kadratis-api:kube-recette and kadratis-web:kube-recette).
#   KIND, KUBECTL, HELM       the binaries (default: from PATH).
# Exit code 0 when every pass ran, 1 otherwise (an aborted bench counts as a failure).
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DEPS="$ROOT/scripts/onprem/kube-recette"
CHART="$ROOT/infra/helm/kadratis"
PERF="$ROOT/scripts/perf"
KIND="${KIND:-kind}"
KUBECTL="${KUBECTL:-kubectl}"
HELM="${HELM:-helm}"
PORT="${KUBE_BENCH_PORT:-8097}"
PG_PORT="${KUBE_BENCH_PG_PORT:-15433}"
NODE_MEMORY="${KUBE_BENCH_NODE_MEMORY:-6g}"
API_MEMORY="${KUBE_BENCH_API_MEMORY:-2Gi}"
WORKERS="${KUBE_BENCH_WORKERS:-1 4}"
VUS="${KUBE_BENCH_VUS:-50}"
MIN_AVAILABLE_MB="${KUBE_BENCH_MIN_AVAILABLE_MB:-6144}"
OUT="${KUBE_BENCH_OUT:-$(mktemp -d -t kube-bench.XXXXXX)}"
SECRETS_DIR="${KUBE_BENCH_SECRETS_DIR:-$HOME/.cache/kadratis-kube-bench}"
CLUSTER=kadratis-bench
NODE="$CLUSTER-control-plane"
NS=kadratis
DEPS_NS=kube-recette
APP_NAME=kadratis-api
BASE_URL="http://127.0.0.1:$PORT"
DEPENDENCY_IMAGES=(postgres:16 rustfs/rustfs:1.0.1 registry.k8s.io/ingress-nginx/controller:v1.15.1)
# Node processes run under a memory cap, away from the machine's other work.
CAPPED=(systemd-run --user --scope -q --slice=par-tests.slice -p MemoryMax=8G -p MemorySwapMax=0 -E NODE_OPTIONS=--max-old-space-size=6144 --)

mkdir -p "$OUT"
(umask 077 && mkdir -p "$SECRETS_DIR")
# The image archive is about 3 GB: on disk, not in a memory-backed /tmp.
WORK="$(mktemp -d -p "${XDG_CACHE_HOME:-$HOME/.cache}" kube-bench-work.XXXXXX)"
export KUBECONFIG="$WORK/kubeconfig"
STARTED=$SECONDS
CREATED=""
SAMPLER=""
MACHINE=""
FORWARD=""

say() { printf '[kube-bench %4ss] %s\n' "$((SECONDS - STARTED))" "$*"; }

fail() {
  say "FAILED: $*"
  if [[ -n "$CREATED" ]]; then
    "$KUBECTL" get pods -A -o wide > "$OUT/failure-pods.txt" 2>&1 || true
    "$KUBECTL" -n "$NS" get events --sort-by=.lastTimestamp > "$OUT/failure-events.txt" 2>&1 || true
    "$KUBECTL" -n "$NS" logs deployment/kadratis-api -c api > "$OUT/failure-api.log" 2>&1 || true
  fi
  exit 1
}

cleanup() {
  local status=$?
  for pid in "$SAMPLER" "$MACHINE" "$FORWARD"; do [[ -n "$pid" ]] && kill "$pid" 2> /dev/null || true; done
  if [[ -n "$CREATED" ]]; then
    say "Deleting the cluster."
    "$KIND" delete cluster --name "$CLUSTER" > "$OUT/kind-delete.log" 2>&1 || say "kind delete cluster failed: see $OUT/kind-delete.log"
  fi
  rm -rf "$WORK"
  say "$([[ $status -eq 0 ]] && echo DONE || echo "ended with code $status") in $((SECONDS - STARTED)) s. Results: $OUT"
  exit "$status"
}
trap cleanup EXIT
trap 'fail "line $LINENO: $BASH_COMMAND"' ERR
trap 'fail "interrupted"' INT TERM

secret() { openssl rand -hex "${1:-16}"; }

rolled_out() {
  "$KUBECTL" -n "$1" rollout status "deployment/$2" --timeout "${3:-600s}" > /dev/null || fail "deployment $1/$2 not ready"
}

check_prerequisites() {
  for tool in docker "$KIND" "$KUBECTL" "$HELM" node psql openssl curl git systemd-run; do
    command -v "$tool" > /dev/null || fail "$tool not found"
  done
  if "$KIND" get clusters 2> /dev/null | grep -qx "$CLUSTER"; then
    fail "a kind cluster named $CLUSTER exists already: delete it first (kind delete cluster --name $CLUSTER)"
  fi
  for port in "$PORT" "$PG_PORT"; do
    if (exec 3<> "/dev/tcp/127.0.0.1/$port") 2> /dev/null; then fail "port $port of 127.0.0.1 is taken"; fi
  done
}

# The machine shares its memory with other work: wait for room before making the cluster.
wait_for_memory() {
  local tries=0 available
  while :; do
    available="$(free -m | awk '/^Mem:/ { print $7 }')"
    say "Available memory: $available MB (needs $MIN_AVAILABLE_MB)."
    (( available >= MIN_AVAILABLE_MB )) && return 0
    (( ++tries <= 12 )) || fail "less than $MIN_AVAILABLE_MB MB available after an hour"
    sleep 300
  done
}

images() {
  local version=""
  if [[ -z "${KADRATIS_API_IMAGE:-}" || -z "${KADRATIS_WEB_IMAGE:-}" ]]; then
    version="$(git -C "$ROOT" describe --tags --abbrev=0 --match 'v*' HEAD)"
  fi
  API_IMAGE="${KADRATIS_API_IMAGE:-ghcr.io/kanap-hq/kadratis-api:${version#v}}"
  WEB_IMAGE="${KADRATIS_WEB_IMAGE:-ghcr.io/kanap-hq/kadratis-web:${version#v}}"
  for image in "$API_IMAGE" "$WEB_IMAGE" "${DEPENDENCY_IMAGES[@]}"; do
    docker image inspect "$image" > /dev/null 2>&1 || docker pull -q "$image" >> "$OUT/pull.log" 2>&1 || fail "cannot pull $image"
  done
  for image in "$API_IMAGE" "$WEB_IMAGE"; do
    echo "$image $(docker image inspect --format '{{.Id}} {{.Created}}' "$image")"
  done > "$OUT/images.txt"
  say "Images: $API_IMAGE, $WEB_IMAGE."
}

create_cluster() {
  cat > "$WORK/kind-config.yaml" <<EOF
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
  "$KIND" create cluster --name "$CLUSTER" --config "$WORK/kind-config.yaml" --kubeconfig "$KUBECONFIG" --wait 120s \
    > "$OUT/kind-create.log" 2>&1 || fail "kind create cluster (see $OUT/kind-create.log)"
  docker update --memory "$NODE_MEMORY" --memory-swap "$NODE_MEMORY" "$NODE" > /dev/null
  say "Loading the images into the cluster."
  local platform
  platform="$(docker version --format '{{.Server.Os}}/{{.Server.Arch}}')"
  docker save --platform "$platform" -o "$WORK/images.tar" "$API_IMAGE" "$WEB_IMAGE" "${DEPENDENCY_IMAGES[@]}" > "$OUT/kind-load.log" 2>&1 \
    || fail "docker save (see $OUT/kind-load.log)"
  "$KIND" load image-archive --name "$CLUSTER" "$WORK/images.tar" >> "$OUT/kind-load.log" 2>&1 || fail "kind load image-archive (see $OUT/kind-load.log)"
  rm -f "$WORK/images.tar"
}

# The dependencies of the acceptance run, unchanged: PostgreSQL 16 (max_connections 100), RustFS,
# ingress-nginx.
dependencies() {
  say "Starting PostgreSQL, RustFS and the ingress controller."
  "$KUBECTL" create namespace "$DEPS_NS" > /dev/null
  PG_PASSWORD="$(secret)"
  DB_PASSWORD="$(secret)"
  DATABASE_URL="postgres://kanap:$DB_PASSWORD@postgres.$DEPS_NS:5432/kanap?sslmode=disable"
  S3_KEY="bench$(secret 6)"
  S3_SECRET="$(secret)"
  "$KUBECTL" -n "$DEPS_NS" create secret generic dependencies \
    --from-literal=POSTGRES_PASSWORD="$PG_PASSWORD" --from-literal=KANAP_DB_PASSWORD="$DB_PASSWORD" \
    --from-literal=RUSTFS_ACCESS_KEY="$S3_KEY" --from-literal=RUSTFS_SECRET_KEY="$S3_SECRET" > /dev/null
  "$KUBECTL" apply -f "$DEPS/dependencies.yaml" -f "$DEPS/ingress-nginx.yaml" > "$OUT/apply-dependencies.log"
  rolled_out "$DEPS_NS" postgres
  rolled_out "$DEPS_NS" rustfs
  rolled_out ingress-nginx ingress-nginx-controller
  "$KUBECTL" -n "$DEPS_NS" run make-bucket --image "$API_IMAGE" --image-pull-policy Never --restart Never --rm -i --quiet \
    --env S3_KEY="$S3_KEY" --env S3_SECRET="$S3_SECRET" --command -- node -e '
      const { S3Client, CreateBucketCommand } = require("@aws-sdk/client-s3");
      new S3Client({ endpoint: "http://rustfs:9000", region: "us-east-1", forcePathStyle: true,
        credentials: { accessKeyId: process.env.S3_KEY, secretAccessKey: process.env.S3_SECRET } })
        .send(new CreateBucketCommand({ Bucket: "kadratis" }))
        .then(() => console.log("bucket created"), (e) => { console.error(e.message); process.exit(1); });' \
    > "$OUT/make-bucket.log" 2>&1 || fail "bucket creation (see $OUT/make-bucket.log)"
  "$KUBECTL" create namespace "$NS" > /dev/null
  "$KUBECTL" label namespace "$NS" pod-security.kubernetes.io/enforce=restricted > /dev/null
}

install_chart() {
  ADMIN_EMAIL=admin@kube-bench.test
  ADMIN_PASSWORD="Kb-$(secret 12)"
  USER_PASSWORD="Kb-$(secret 12)"
  # The chart's resources, but an explicit memory limit, the same for every pass. Rate limits off:
  # the bench signs in 50 people from one address. No mail server, no AI key: nothing leaves.
  cat > "$OUT/values.yaml" <<EOF
image:
  api: { repository: "${API_IMAGE%:*}", tag: "${API_IMAGE##*:}", pullPolicy: Never }
  web: { repository: "${WEB_IMAGE%:*}", tag: "${WEB_IMAGE##*:}", pullPolicy: Never }
config:
  DEPLOYMENT_MODE: single-tenant
  ADMIN_EMAIL: $ADMIN_EMAIL
  APP_BASE_URL: $BASE_URL
  # The bench's event-loop probe sends this origin.
  CORS_ORIGINS: $BASE_URL,http://perf.lvh.me
  S3_ENDPOINT: http://rustfs.$DEPS_NS:9000
  S3_BUCKET: kadratis
env:
  RATE_LIMIT_TRUST_PROXY: "true"
  RATE_LIMIT_ENABLED: "false"
  S3_FORCE_PATH_STYLE: "true"
  S3_REGION: us-east-1
  DB_APP_NAME: $APP_NAME
  EMAIL_OVERRIDE: bench@kube-bench.invalid
  API_WORKERS: "${WORKERS%% *}"
api:
  resources:
    requests: { cpu: 250m, memory: 512Mi }
    limits: { memory: $API_MEMORY }
ingress:
  className: nginx
  annotations:
    nginx.ingress.kubernetes.io/proxy-body-size: 80m
    nginx.ingress.kubernetes.io/proxy-read-timeout: "300"
    nginx.ingress.kubernetes.io/proxy-send-timeout: "300"
EOF
  say "Installing the chart."
  "$HELM" install kadratis "$CHART" -n "$NS" -f "$OUT/values.yaml" \
    --set-string "secrets.ADMIN_PASSWORD=$ADMIN_PASSWORD" --set-string "secrets.JWT_SECRET=$(secret 32)" \
    --set-string "secrets.DATABASE_URL=$DATABASE_URL" \
    --set-string "secrets.AWS_ACCESS_KEY_ID=$S3_KEY" --set-string "secrets.AWS_SECRET_ACCESS_KEY=$S3_SECRET" \
    --wait --timeout 15m > "$OUT/helm-install.log" 2>&1 || fail "helm install (see $OUT/helm-install.log)"
  curl -fsS -o /dev/null "$BASE_URL/api/health/ready" || fail "the API is not ready through the ingress"
}

load_dataset() {
  say "Generating and loading the dataset (scripts/perf)."
  # Through the ingress and the web container a request gets 300 s: the 5,000-row monthly budget
  # file takes longer in one piece, so the budget files go in parts of 1,000 rows.
  "${CAPPED[@]}" node "$PERF/generate-dataset.mjs" --out "$WORK/dataset" > "$OUT/generate-dataset.log" 2>&1 \
    || fail "generate-dataset (see $OUT/generate-dataset.log)"
  "${CAPPED[@]}" node "$PERF/load-tenant.mjs" --base-url "$BASE_URL/api" --email "$ADMIN_EMAIL" --password "$ADMIN_PASSWORD" \
    --user-password "$USER_PASSWORD" --budget-chunk-rows 1000 --data "$WORK/dataset" --results "$OUT/load-tenant" > "$OUT/load-tenant.log" 2>&1 \
    || fail "load-tenant (see $OUT/load-tenant.log)"
  say "Dataset loaded: $(tail -n 1 "$OUT/load-tenant.log")"
  "$KUBECTL" -n "$DEPS_NS" exec deploy/postgres -- psql -U postgres -d kanap -At -F ' ' \
    -c "SELECT 'max_connections', current_setting('max_connections')" \
    -c "SELECT 'database_size_mb', pg_database_size('kanap') / 1048576" \
    -c "SELECT 'spend_items_' || nature, count(*) FROM spend_items GROUP BY nature" \
    -c "SELECT 'spend_versions', count(*) FROM spend_versions" \
    -c "SELECT 'spend_amounts', count(*) FROM spend_amounts" \
    -c "SELECT 'users', count(*) FROM users" > "$OUT/dataset-size.txt" 2>&1 || true
}

# The bench reads the database (pg_stat_activity, as superuser) through a port-forward on 127.0.0.1.
bench_config() {
  "$KUBECTL" -n "$DEPS_NS" port-forward --address 127.0.0.1 svc/postgres "$PG_PORT:5432" > "$WORK/port-forward.log" 2>&1 &
  FORWARD=$!
  local members
  members="$(for i in $(seq 7 40); do printf '{"email":"perf.user%03d@perf.invalid","password":"%s"},' "$i" "$USER_PASSWORD"; done)"
  (umask 077 && cat > "$SECRETS_DIR/bench-config.json" <<EOF
{ "baseUrl": "$BASE_URL/api",
  "admin": { "email": "$ADMIN_EMAIL", "password": "$ADMIN_PASSWORD" },
  "members": [${members%,}],
  "pg": { "host": "127.0.0.1", "port": $PG_PORT, "user": "postgres", "password": "$PG_PASSWORD", "database": "kanap", "appName": "$APP_NAME" },
  "container": "$NODE" }
EOF
  )
}

# The cgroup directory, on the kind node, of the first container of a component's running pod.
container_cgroup() {
  local id
  id="$("$KUBECTL" -n "$NS" get pods -l "app.kubernetes.io/instance=kadratis,app.kubernetes.io/component=$1" \
    --field-selector=status.phase=Running -o jsonpath='{.items[0].status.containerStatuses[0].containerID}')"
  id="${id#containerd://}"
  [[ -n "$id" ]] || fail "no running $1 container"
  docker exec "$NODE" sh -c "find /sys/fs/cgroup -type d -name '*$id*' | head -n 1"
}

# Every 5 s: epoch ms, then for the api and the web container memory.current, memory.peak,
# inactive_file (bytes) and cpu usage_usec.
start_sampler() {
  local api web
  api="$(container_cgroup api)"
  web="$(container_cgroup web)"
  [[ -n "$api" && -n "$web" ]] || fail "container cgroups not found on the node"
  (trap - ERR INT TERM; set +e
    while :; do
      line="$(docker exec "$NODE" sh -c "for d in $api $web; do printf '%s %s %s %s ' \$(cat \$d/memory.current \$d/memory.peak) \$(awk '/^inactive_file /{print \$2}' \$d/memory.stat) \$(awk '/^usage_usec /{print \$2}' \$d/cpu.stat); done" 2> /dev/null)"
      [[ -n "$line" ]] && printf '%s %s\n' "$(date +%s%3N)" "$line" >> "$1"
      sleep 5
    done) &
  SAMPLER=$!
}

# Every 30 s, the machine the cluster shares: epoch ms, available memory and swap in use (MB),
# load average over one minute. Says whether the machine ran short during a pass.
start_machine_sampler() {
  (trap - ERR INT TERM; set +e
    while :; do
      printf '%s %s %s\n' "$(date +%s%3N)" "$(free -m | awk '/^Mem:/ { a = $7 } /^Swap:/ { s = $3 } END { print a, s }')" "$(cut -d ' ' -f 1 /proc/loadavg)" >> "$1"
      sleep 30
    done) &
  MACHINE=$!
}

stop_sampler() {
  kill "$SAMPLER" "$MACHINE" 2> /dev/null || true
  wait "$SAMPLER" "$MACHINE" 2> /dev/null || true
  SAMPLER=""
  MACHINE=""
}

# Until the API answers 200 through the ingress (two minutes at most); every answer goes to <log>.
ready_through_ingress() {
  local _ code
  for _ in $(seq 60); do
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$BASE_URL/api/health/ready" || true)"
    echo "$(date +%s%3N) $code" >> "$1"
    [[ "$code" == 200 ]] && return 0
    sleep 2
  done
  fail "the API is not ready through the ingress (see $1)"
}

measure() {
  local workers=$1 pass="w$1" pod resources started bench_from bench_to
  say "Pass API_WORKERS=$workers: helm upgrade, then a fresh API pod."
  "$HELM" upgrade kadratis "$CHART" -n "$NS" --reuse-values --set-string "env.API_WORKERS=$workers" --wait --timeout 15m \
    > "$OUT/helm-upgrade-$pass.log" 2>&1 || fail "helm upgrade (see $OUT/helm-upgrade-$pass.log)"
  "$KUBECTL" -n "$NS" rollout restart deployment/kadratis-api > /dev/null
  rolled_out "$NS" kadratis-api
  ready_through_ingress "$OUT/ready-$pass.log"
  pod="$("$KUBECTL" -n "$NS" get pods -l app.kubernetes.io/component=api --field-selector=status.phase=Running -o jsonpath='{.items[0].metadata.name}')"
  resources="$("$KUBECTL" -n "$NS" get pod "$pod" -o jsonpath='{.spec.containers[0].resources}')"
  started="$(date +%s%3N)"
  start_sampler "$OUT/pod-$pass.tsv"
  start_machine_sampler "$OUT/machine-$pass.tsv"
  say "API pod $pod ready, resources $resources. One minute at rest."
  sleep 60
  bench_from="$(date +%s%3N)"
  say "Bench: $VUS virtual users on the budget list."
  "${CAPPED[@]}" node "$PERF/bench.mjs" load --config "$SECRETS_DIR/bench-config.json" --vus "$VUS" \
    --out "$OUT/load-${VUS}vu-$pass.json" > "$OUT/bench-$pass.log" 2>&1 || fail "bench (see $OUT/bench-$pass.log)"
  bench_to="$(date +%s%3N)"
  sleep 10
  stop_sampler
  "$KUBECTL" -n "$NS" logs "$pod" -c api > "$OUT/api-$pass.log" 2>&1 || true
  cat > "$OUT/pass-$pass.json" <<EOF
{ "workers": $workers, "vus": $VUS, "pod": "$pod", "resources": $resources, "readyAt": $started,
  "benchFrom": $bench_from, "benchTo": $bench_to,
  "apiRestarts": $("$KUBECTL" -n "$NS" get pod "$pod" -o jsonpath='{.status.containerStatuses[0].restartCount}'),
  "apiLastTermination": "$("$KUBECTL" -n "$NS" get pod "$pod" -o jsonpath='{.status.containerStatuses[0].lastState.terminated.reason}')",
  "postgresRestarts": $("$KUBECTL" -n "$DEPS_NS" get pods -l app=postgres -o jsonpath='{.items[0].status.containerStatuses[0].restartCount}') }
EOF
  say "Pass API_WORKERS=$workers: $(grep -m 1 '] requests [0-9]*, errors' "$OUT/bench-$pass.log" || true)"
  if grep -q '"aborted":{' "$OUT/load-${VUS}vu-$pass.json"; then fail "the bench stopped early: error rate over its threshold"; fi
}

check_prerequisites
images
wait_for_memory
create_cluster
dependencies
install_chart
load_dataset
bench_config
for workers in $WORKERS; do measure "$workers"; done
node "$ROOT/scripts/onprem/kube-bench/summarize.mjs" "$OUT" > "$OUT/summary.md" || fail "summary"
say "Summary in $OUT/summary.md."
