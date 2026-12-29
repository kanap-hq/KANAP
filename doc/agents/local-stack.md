# Local stack

Read this page before you start, rebuild or check the local Docker stack, open the app in a
browser, or call the local API or database from a script.

## Start and rebuild

- Start: `docker compose -f infra/docker-compose.yml up -d`. Rebuild after changes:
  `docker compose -f infra/docker-compose.yml up -d --build api web`. Dev uses a local
  `infra/docker-compose.yml` copied from `docker-compose.example.yml`.
- The dev containers are baked images with **no bind-mount**. `api` runs `npm run start:dev`
  (ts-node-dev on `src/`), `web` runs Vite.
- Quick backend-only change: `docker cp` the modified `.ts` into `/app/src/...` and the watcher
  respawns. Run `chmod 644` first: a `0600` file is unreadable for the container's `node` user.
  Copying into `/app/dist` has **no effect** in dev. QA and prod run `dist/` and need an image rebuild.
- Files written by sandboxed agent sessions can land with mode 600 (git does not track that bit)
  and make the dev containers fail with EACCES. After merging another agent's work, list them with
  `git ls-files -z | xargs -0 stat -c '%a %n' | awk '$1=="600"'` and `chmod 644` the hits before rebuilding.
- After a rebuild, check that the container runs the new source (for the web app,
  `curl localhost:5173/src/<path>`) before concluding anything from the browser.

## Open the app and call the API

- Open the app on a tenant subdomain: `http://<tenant-slug>.lvh.me`. The apex / `localhost` serves
  the marketing site.
- Scripts against the local API: the tenant comes from the `Host` header, and Node's `fetch`
  silently drops a custom `Host`. Call `http://<tenant-slug>.lvh.me/api/...` instead (curl honours
  `-H 'Host: ...'`).
- `POST /auth/login` allows 60 calls per minute per address, and 5 refused attempts per account
  and address in 15 minutes: a script over either limit gets a 429 and no token, which then
  surfaces as an "Invalid token" error. Log in once and reuse it.

## Database

- DB: `postgres://app:app@localhost:5432/appdb`. The `app` role is not superuser, so RLS applies:
  run `SET app.current_tenant = '<tenant uuid>'` before reading tenant tables.
- Reset DB: `bash infra/scripts/db-reset.sh`.

## Keycloak, for the OpenID Connect sign-in

- `bash infra/keycloak/start.sh` starts it on the network of the dev stack:
  `https://keycloak.lvh.me:8449`, the same address for the browser and the api container, with a
  certificate of a development authority made on the first run (`infra/keycloak/certs/`, gitignored).
  To try another version, change the tag and the digest in `infra/keycloak/compose.yml`.
- The realms and their accounts are in `infra/keycloak/realms/` (every password is `keycloak`, the
  client `kadratis` has the secret `kadratis-dev-secret`). They are imported again at each start.
- The api container needs three things, in the local files: `./keycloak/certs:/etc/kadratis-dev-ca:ro`
  in the volumes of `api` (`infra/docker-compose.yml`), then in `backend/env.dev`
  `NODE_EXTRA_CA_CERTS=/etc/kadratis-dev-ca/ca.pem` and `keycloak.lvh.me` in `SSRF_ALLOWED_HOSTS`
  (the server is at a private address, which the cloud mode refuses).
- A return address is accepted when the client lists it: add the workspace's own to `redirectUris`
  in the realm file, then start again.
