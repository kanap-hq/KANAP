#!/usr/bin/env bash
# Checks a web image built from frontend/Dockerfile. Started as an arbitrary user with no
# capabilities, on a read-only root file system with a tmpfs on /tmp (what a Kubernetes cluster
# may impose), it serves the app on port 80 with its security headers, proxies /api to
# KANAP_API_UPSTREAM, listens on KANAP_WEB_PORT when set, and refuses to start on an invalid
# value. Started as root with the capabilities of the compose files (an older setting), it still
# runs its workers as nginx. These containers have no network: every request is made from inside
# with the image's own wget, and the API address is 127.0.0.1:9, where nothing listens (502).
#
# Then the proxy to the API, on a network of its own with no way out: an API stand-in (the image's
# own nginx, answering with the path and the X-Forwarded-For it received) behind the image. The
# rendered configuration passes `nginx -t`; in the three blocks that reach the API (/api/, the
# budget file, /.well-known/oauth-), a request without X-Forwarded-For reaches the API with the
# address of the connection, and one with a list reaches it with that list, unchanged. Last, the
# stop: nginx is process 1, the image's stop signal is SIGQUIT (nginx finishes the requests in
# progress, where SIGTERM cuts them), and `docker stop` during a slow API answer returns once that
# answer is delivered, with exit 0. Each container and the network are removed at the end.
#
#   check-web-image.sh <image>    for example kadratis-web:ci
#
# Called by the `images` job of ci.yml and the `publish` job of release-images.yml.
set -euo pipefail

image=${1:?usage: check-web-image.sh <image>}
prefix="check-web-$$"
restricted=(--network none --user 12345:0 --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges)
no_api=(-e KANAP_API_UPSTREAM=127.0.0.1:9)
started=()

network="$prefix-net"

cleanup() {
  for name in "${started[@]}"; do docker rm -f "$name" >/dev/null 2>&1 || true; done
  docker network rm "$network" >/dev/null 2>&1 || true
}
trap cleanup EXIT

fail() {
  echo "check-web-image: $1" >&2
  if [ -n "${2:-}" ]; then docker logs "$2" 2>&1 | tail -20 >&2 || true; fi
  exit 1
}

# start <name> <docker run options...>: starts a container and waits until it answers on /.
start() {
  local name="$prefix-$1" port=$2
  shift 2
  started+=("$name")
  docker run -d --name "$name" "$@" "$image" >/dev/null
  for _ in $(seq 1 40); do
    if docker exec "$name" wget -Y off -q -O /dev/null "http://127.0.0.1:$port/" 2>/dev/null; then return 0; fi
    [ "$(docker inspect -f '{{.State.Running}}' "$name")" = true ] || fail "$name stopped" "$name"
    sleep 0.25
  done
  fail "$name does not answer on port $port" "$name"
}

# headers <name> <url>: the status line and the headers of a GET, from inside the container.
headers() {
  docker exec "$1" wget -Y off -S -q -O /dev/null "$2" 2>&1 || true
}

expect_status() {
  local name="$prefix-$1" url=$2 status=$3 out
  out=$(headers "$name" "$url")
  grep -q "HTTP/1.1 $status " <<<"$out" || fail "$url: expected $status, got: $(head -1 <<<"$out")" "$name"
}

# 1. Restricted, default port.
start restricted 80 "${restricted[@]}" "${no_api[@]}"
name="$prefix-restricted"
out=$(headers "$name" http://127.0.0.1/)
grep -q 'HTTP/1.1 200 ' <<<"$out" || fail "GET /: $(head -1 <<<"$out")" "$name"
for header in \
  "Content-Security-Policy: default-src 'self'" \
  'X-Content-Type-Options: nosniff' \
  'Referrer-Policy: strict-origin-when-cross-origin' \
  'Permissions-Policy: camera=(), microphone=(), geolocation=()' \
  'X-Frame-Options: SAMEORIGIN' \
  'Cache-Control: no-cache, must-revalidate'; do
  grep -qiF "$header" <<<"$out" || fail "GET /: header missing: $header" "$name"
done
if grep -qiE '^ *Server: nginx/' <<<"$out"; then fail 'GET /: the nginx version is shown' "$name"; fi
expect_status restricted http://127.0.0.1/oauth/authorize 200
grep -qiF 'X-Frame-Options: DENY' <<<"$(headers "$name" http://127.0.0.1/oauth/authorize)" || fail '/oauth/authorize: X-Frame-Options is not DENY' "$name"
expect_status restricted http://127.0.0.1/assets/missing-chunk.js 404
expect_status restricted http://127.0.0.1/api/health 502
uid=$(docker exec "$name" awk '/^Uid:/ { print $2 }' /proc/1/status)
[ "$uid" = 12345 ] || fail "nginx runs as uid $uid, not 12345" "$name"
if docker logs "$name" 2>&1 | grep -E '\[(emerg|alert|crit)\]|"user" directive'; then fail 'unexpected lines in the log' "$name"; fi
echo "Restricted start: GET / 200 with the security headers, /api/health 502 (no API), nginx as uid 12345."

# 2. Another port.
start port 8080 "${restricted[@]}" "${no_api[@]}" -e KANAP_WEB_PORT=8080
expect_status port http://127.0.0.1:8080/ 200
if docker exec "$prefix-port" wget -Y off -q -O /dev/null http://127.0.0.1:80/ 2>/dev/null; then fail 'port 80 still answers with KANAP_WEB_PORT=8080' "$prefix-port"; fi
echo 'KANAP_WEB_PORT=8080: answers on 8080 only.'

# 3. Started as root with the capabilities of the compose files: the workers run as nginx.
start root 80 --network none --user 0 --read-only --tmpfs /tmp --cap-drop ALL \
  --cap-add CHOWN --cap-add SETGID --cap-add SETUID --cap-add NET_BIND_SERVICE \
  --security-opt no-new-privileges "${no_api[@]}"
workers=$(docker exec "$prefix-root" ps -o user,args | grep -c '^nginx .*nginx: worker process' || true)
[ "$workers" -gt 0 ] || fail 'as root: no worker runs as nginx' "$prefix-root"
if docker logs "$prefix-root" 2>&1 | grep -E '\[(emerg|alert|crit)\]|"user" directive'; then fail 'as root: unexpected lines in the log' "$prefix-root"; fi
echo "Started as root: $workers workers run as nginx."

# 4. Invalid values: the container stops at once with a line that names the variable.
for setting in KANAP_WEB_PORT=http KANAP_WEB_PORT=70000 'KANAP_API_UPSTREAM=api:8080;' 'KANAP_API_UPSTREAM=api 8080'; do
  variable=${setting%%=*}
  name="$prefix-invalid"
  started+=("$name")
  docker run -d --name "$name" "${restricted[@]}" -e "$setting" "$image" >/dev/null
  code=$(timeout 20 docker wait "$name") || fail "$setting: the container did not stop" "$name"
  [ "$code" != 0 ] || fail "$setting: the container exited with 0" "$name"
  docker logs "$name" 2>&1 | grep -q "$variable" || fail "$setting: the log does not name $variable" "$name"
  docker rm -f "$name" >/dev/null
done
echo 'Invalid values: the container refuses to start and names the variable.'

# 5. The proxy to the API. The stand-in answers "<path> xff=[<X-Forwarded-For received>]", and
# /slow in about three seconds (limit_rate); it also serves as the client, so that the address of
# the connection is its own address on the network.
docker network create --internal "$network" >/dev/null
api="$prefix-api"
started+=("$api")
docker run -d --name "$api" --network "$network" --user 12345:0 --read-only --tmpfs /tmp --cap-drop ALL \
  --security-opt no-new-privileges --entrypoint sh "$image" -c '
printf "%s\n" "pid /tmp/api.pid;" "error_log /dev/stderr;" "events {}" "http {" \
  "  access_log off; client_body_temp_path /tmp/c; proxy_temp_path /tmp/p; fastcgi_temp_path /tmp/f; uwsgi_temp_path /tmp/u; scgi_temp_path /tmp/s;" \
  "  server { listen 8080; default_type text/plain;" \
  "    location = /slow { limit_rate 40; return 200 \"slow answer\\n\"; }" \
  "    location / { return 200 \"\$request_uri xff=[\$http_x_forwarded_for]\\n\"; } } }" >/tmp/api.conf
exec nginx -c /tmp/api.conf -g "daemon off;"' >/dev/null
for _ in $(seq 1 40); do
  docker exec "$api" wget -Y off -q -O /dev/null http://127.0.0.1:8080/ 2>/dev/null && break
  sleep 0.25
done
client=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$api")
[ -n "$client" ] || fail 'API stand-in: no address' "$api"
start proxy 80 --network "$network" --user 12345:0 --read-only --tmpfs /tmp --cap-drop ALL \
  --security-opt no-new-privileges -e "KANAP_API_UPSTREAM=$api:8080"
web="$prefix-proxy"
out=$(docker exec "$web" nginx -t 2>&1) || fail "nginx -t fails on the rendered configuration: $out" "$web"
echo "nginx -t on the rendered configuration: $(tail -1 <<<"$out")"
# fetch <path> [wget options...]: the stand-in's answer to a request sent through the image.
fetch() {
  local path=$1
  shift
  docker exec "$api" wget -Y off -q -O - "$@" "http://$web$path" 2>&1 || true
}
list='203.0.113.7, 198.51.100.2'
for path in /api/check /api/spend-items/budget-file/preflight /api/budget-lines/budget-file/import /.well-known/oauth-authorization-server; do
  upstream_path=${path#/api}
  got=$(fetch "$path")
  [ "$got" = "$upstream_path xff=[$client]" ] || fail "$path without X-Forwarded-For: the API got '$got', expected '$upstream_path xff=[$client]'" "$web"
  got=$(fetch "$path" --header "X-Forwarded-For: $list")
  [ "$got" = "$upstream_path xff=[$list]" ] || fail "$path with X-Forwarded-For: the API got '$got', expected '$upstream_path xff=[$list]'" "$web"
done
echo "X-Forwarded-For, in the three blocks that reach the API: the address of the connection ($client) when absent, the list unchanged when present."

# 6. The stop, during a slow API answer.
pid1=$(docker exec "$web" sh -c 'tr "\0" " " </proc/1/cmdline')
case $pid1 in "nginx: master process"*) ;; *) fail "process 1 is '$pid1', not the nginx master" "$web" ;; esac
signal=$(docker image inspect -f '{{.Config.StopSignal}}' "$image")
[ "$signal" = SIGQUIT ] || fail "the image's stop signal is '$signal', not SIGQUIT"
docker exec -d "$api" sh -c "wget -Y off -q -O /tmp/slow.out http://$web/api/slow; echo \$? >/tmp/slow.code"
# The signal goes once the request has reached the stand-in: a connection of the image to port
# 8080 (1F90), established (01), in its /proc/net/tcp. The earlier requests left none open.
upstream_open() {
  docker exec "$web" awk '$3 ~ /:1F90$/ && $4 == "01" { found = 1 } END { exit !found }' /proc/net/tcp /proc/net/tcp6 2>/dev/null
}
for _ in $(seq 1 40); do upstream_open && break; sleep 0.25; done
upstream_open || fail 'the slow request did not reach the API stand-in' "$web"
began=$(date +%s%N)
docker stop -t 10 "$web" >/dev/null
elapsed=$(( ($(date +%s%N) - began) / 1000000 ))
code=$(docker inspect -f '{{.State.ExitCode}}' "$web")
[ "$code" = 0 ] || fail "docker stop: exit $code after $elapsed ms, expected 0" "$web"
[ "$elapsed" -lt 8000 ] || fail "docker stop took $elapsed ms" "$web"
for _ in $(seq 1 20); do docker exec "$api" test -f /tmp/slow.code && break; sleep 0.25; done
got=$(docker exec "$api" sh -c 'echo "$(cat /tmp/slow.code) $(cat /tmp/slow.out)"' 2>&1 || true)
[ "$got" = '0 slow answer' ] || fail "the request in progress at the stop got '$got', expected '0 slow answer'" "$web"
echo "Stop: nginx is process 1, SIGQUIT; docker stop returned in $elapsed ms with exit 0, after the answer in progress was delivered."

docker image ls "$image"
