#!/usr/bin/env bash
# Starts the development Keycloak (compose.yml) in HTTPS, with a certificate signed by a development
# certificate authority made on the first run (certs/, never committed). KEYCLOAK_VERSION picks another
# version. The realms are imported again at each start: a change made in the console is lost.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p certs
if [ ! -f certs/server.pem ]; then
  openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -keyout certs/ca.key -out certs/ca.pem \
    -subj "/CN=Kadratis development CA" -addext "basicConstraints=critical,CA:TRUE" 2>/dev/null
  openssl req -newkey rsa:2048 -nodes -keyout certs/server.key -out certs/server.csr -subj "/CN=keycloak.lvh.me" 2>/dev/null
  openssl x509 -req -in certs/server.csr -CA certs/ca.pem -CAkey certs/ca.key -CAcreateserial -days 825 -out certs/server.pem \
    -extfile <(printf 'subjectAltName=DNS:keycloak.lvh.me\nextendedKeyUsage=serverAuth\n') 2>/dev/null
  # Throwaway key: the container's user reads it.
  chmod 644 certs/server.key certs/server.pem certs/ca.pem
fi
docker compose -f compose.yml up -d --force-recreate keycloak
for _ in $(seq 1 60); do
  if curl -fsS --cacert certs/ca.pem https://keycloak.lvh.me:8449/realms/kadratis/.well-known/openid-configuration >/dev/null 2>&1; then
    echo "Keycloak is ready: https://keycloak.lvh.me:8449 (admin / admin), realms kadratis and other"
    exit 0
  fi
  sleep 1
done
echo "Keycloak did not start in a minute: docker compose -f infra/keycloak/compose.yml logs" >&2
exit 1
