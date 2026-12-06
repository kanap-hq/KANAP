#!/usr/bin/env bash
# Acceptance run of the Kubernetes chart (infra/helm/kadratis) on a throwaway kind cluster.
#
# Creates the cluster, puts a test PostgreSQL, a test S3 store (RustFS) and an ingress-nginx
# controller in it, installs the chart, then checks, stopping at the first failure:
#   1. the migration step completes, then the API becomes ready;
#   2. the administrator signs in through the ingress;
#   3. a file attached to a task is read back (scripts/smoke/recette.mjs, KANAP_WRITE=1);
#   4. a stopped API or web pod waits before the signal, then ends by itself before the kill,
#      and the API comes back ready on the migrated database.
# The cluster is deleted at the end, on success or failure.
#
# Needs docker, kind, kubectl, helm, node, openssl and curl. Settings (environment variables):
#   KADRATIS_API_IMAGE, KADRATIS_WEB_IMAGE  images to test, present in the local Docker. Unset: built
#                                           from this checkout (kadratis-api:kube-recette, kadratis-web:kube-recette).
#   KUBE_RECETTE_NODE_IMAGE   kind node image, i.e. the Kubernetes version. Unset: kind's default.
#   KUBE_RECETTE_PORT         port of the ingress on 127.0.0.1 (default 8096).
#   KUBE_RECETTE_NODE_MEMORY  memory limit of the kind node container (default 6g).
#   KUBE_RECETTE_LOG_DIR      where logs, kubeconfig and diagnostics go (default: a new temporary directory).
#   KIND, KUBECTL, HELM       the binaries (default: from PATH).
# Exit code 0 when every check passed, 1 otherwise.
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
HERE="$ROOT/scripts/onprem/kube-recette"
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
BASE_URL="http://127.0.0.1:$PORT"
DEPENDENCY_IMAGES=(postgres:16 rustfs/rustfs:1.0.1 registry.k8s.io/ingress-nginx/controller:v1.15.1)

mkdir -p "$LOG_DIR"
export KUBECONFIG="$LOG_DIR/kubeconfig"
STARTED=$SECONDS
CREATED=""
SAMPLER=""

say() { printf '[kube-recette %3ss] %s\n' "$((SECONDS - STARTED))" "$*"; }

# Keeps what explains a failure, then stops.
fail() {
  say "FAILED: $*"
  if [[ -n "$CREATED" ]]; then
    "$KUBECTL" get pods,jobs -A -o wide > "$LOG_DIR/failure-pods.txt" 2>&1 || true
    "$KUBECTL" -n "$NS" get events --sort-by=.lastTimestamp > "$LOG_DIR/failure-events.txt" 2>&1 || true
    "$KUBECTL" -n "$NS" logs job/kadratis-migrate > "$LOG_DIR/failure-migrate.log" 2>&1 || true
    "$KUBECTL" -n "$NS" logs deployment/kadratis-api --all-containers > "$LOG_DIR/failure-api.log" 2>&1 || true
    say "Diagnostics in $LOG_DIR (failure-*)."
  fi
  exit 1
}

cleanup() {
  local status=$?
  [[ -n "$SAMPLER" ]] && kill "$SAMPLER" 2>/dev/null || true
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

check_prerequisites() {
  for tool in docker "$KIND" "$KUBECTL" "$HELM" node openssl curl; do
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
  for image in "$API_IMAGE" "$WEB_IMAGE"; do
    docker image inspect "$image" > /dev/null 2>&1 || fail "image $image is not in the local Docker"
    if [[ "$image" == *@* ]]; then fail "give $image by tag: kind loads images by name"; fi
  done
  for image in "${DEPENDENCY_IMAGES[@]}"; do
    docker image inspect "$image" > /dev/null 2>&1 || docker pull -q "$image" > /dev/null || fail "cannot pull $image"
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
  (while sleep 2; do docker stats --no-stream --format '{{.MemUsage}}' "$NODE" 2> /dev/null >> "$LOG_DIR/memory.log" || true; done) &
  SAMPLER=$!
  say "Loading the images into the cluster."
  # One platform only: an image pulled for several platforms keeps only its own layers, and
  # `kind load docker-image` refuses the others.
  local platform
  platform="$(docker version --format '{{.Server.Os}}/{{.Server.Arch}}')"
  docker save --platform "$platform" -o "$LOG_DIR/images.tar" "$API_IMAGE" "$WEB_IMAGE" "${DEPENDENCY_IMAGES[@]}" \
    > "$LOG_DIR/kind-load.log" 2>&1 || fail "docker save (see $LOG_DIR/kind-load.log)"
  "$KIND" load image-archive --name "$CLUSTER" "$LOG_DIR/images.tar" >> "$LOG_DIR/kind-load.log" 2>&1 \
    || fail "kind load image-archive (see $LOG_DIR/kind-load.log)"
  rm -f "$LOG_DIR/images.tar"
}

dependencies() {
  say "Starting PostgreSQL, RustFS and the ingress controller."
  "$KUBECTL" create namespace "$DEPS_NS" > /dev/null
  DB_PASSWORD="$(secret)"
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
}

install_chart() {
  ADMIN_EMAIL=admin@kube-recette.test
  ADMIN_PASSWORD="Kr-$(secret 12)"
  # The restricted Pod Security level refuses any pod of the chart that would break it.
  "$KUBECTL" create namespace "$NS" > /dev/null
  "$KUBECTL" label namespace "$NS" pod-security.kubernetes.io/enforce=restricted pod-security.kubernetes.io/warn=restricted > /dev/null
  cat > "$LOG_DIR/values.yaml" <<EOF
image:
  api: { repository: "${API_IMAGE%:*}", tag: "${API_IMAGE##*:}", pullPolicy: Never }
  web: { repository: "${WEB_IMAGE%:*}", tag: "${WEB_IMAGE##*:}", pullPolicy: Never }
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
EOF
  # The secrets stay out of the log directory.
  say "Installing the chart (migration step, then API and web)."
  "$HELM" install kadratis "$ROOT/infra/helm/kadratis" -n "$NS" -f "$LOG_DIR/values.yaml" \
    --set-string "secrets.ADMIN_PASSWORD=$ADMIN_PASSWORD" --set-string "secrets.JWT_SECRET=$(secret 32)" \
    --set-string "secrets.DATABASE_URL=postgres://kanap:$DB_PASSWORD@postgres.$DEPS_NS:5432/kanap?sslmode=disable" \
    --set-string "secrets.AWS_ACCESS_KEY_ID=$S3_KEY" --set-string "secrets.AWS_SECRET_ACCESS_KEY=$S3_SECRET" \
    --wait --timeout 15m > "$LOG_DIR/helm-install.log" 2>&1 || fail "helm install (see $LOG_DIR/helm-install.log)"
  if grep -qi 'warning' "$LOG_DIR/helm-install.log"; then fail "helm install printed a warning (see $LOG_DIR/helm-install.log)"; fi
}

check_order() {
  "$KUBECTL" -n "$NS" logs job/kadratis-migrate > "$LOG_DIR/migrate.log" 2>&1 || fail "no log for the migration step"
  grep -q 'Migrations complete' "$LOG_DIR/migrate.log" || fail "the migration step did not complete (see $LOG_DIR/migrate.log)"
  local migrated ready
  migrated="$("$KUBECTL" -n "$NS" get job kadratis-migrate -o jsonpath='{.status.completionTime}')"
  rolled_out "$NS" kadratis-api
  rolled_out "$NS" kadratis-web
  ready="$("$KUBECTL" -n "$NS" get pods -l app.kubernetes.io/component=api \
    -o jsonpath='{.items[0].status.conditions[?(@.type=="Ready")].lastTransitionTime}')"
  [[ -n "$migrated" && -n "$ready" && ! "$ready" < "$migrated" ]] || fail "the API was ready ($ready) before the migration step ended ($migrated)"
  say "Migration step done at $migrated, API ready at $ready."
  "$KUBECTL" -n "$NS" logs deployment/kadratis-api > "$LOG_DIR/api.log" 2>&1 || true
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

check_prerequisites
images
create_cluster
dependencies
install_chart
check_order
sign_in_and_attach
stops
# The upgrade from the previous published version and the rollback go here (second run).
say "Every check passed."
