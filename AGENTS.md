# Kadratis agent guide

Shared instructions for every coding agent working on this repository (Claude Code, Codex, Grok,
DeepSeek and others). This file is public: it holds no credentials, hosts or customer data.
Tool-specific or private notes live in each tool's local files, never here.

## How agents work on this repository

- **Release sprints.** Work is organised by release (a few days, a week at most). The maintainer
  writes each release plan with Claude: what is in, what is out, and the lots. A lot is one
  branch, one PR and one session (or one issue for the autopilot), with a short brief.
- **One owner per subject.** The plan names who holds each subject until it runs in production.
  A lot that depends on work held elsewhere (operations, another ongoing piece of work) enters
  the release whole, with a written hand-over, or stays out of it. What a lot needs from someone
  else has an owner and a date, and is asked for when the release starts.
- **One session, one lot.** Work from the brief, in your own worktree from `origin/main`, end to
  end: analysis, code, tests, user docs if needed, local verification. Do not take on other lots
  and do not coordinate with other sessions by message: the plan is the contract, and a lot that
  needs another one starts once that one has merged. Two sessions write to each other only when
  the plan declares an interface between them or when the maintainer asks them to align, on that
  subject alone; one of them then holds the subject and reports to the maintainer. If the brief contradicts the code or this
  file, say so before going further. A bounded task the maintainer gives directly is a lot too.
- If a lot turns out to be large (schema change, several modules, a product decision), stop and
  ask the maintainer instead of improvising a large change.
- An idea or defect found while testing that lies outside the lot goes to the maintainer's
  tracker, or into the plan as a new lot when the maintainer puts it in the release. It does not
  grow the current lot.
- **A lot is delivered complete.** What finishes the work the lot started is done in the lot: the
  other paths of the rule it changes, the findings of its review, the same defect on the pages
  its change reaches, the checks it owes. If that would make the lot large or needs a product
  decision, ask the maintainer. The tracker receives only subjects the lot did not start.
- **To the end of the lot.** A session carries its lot through and ends once its PR is open. Use
  helper agents only for a broad exploration, or for the adversarial review of a migration, RLS or
  concurrency change.
- **Private context.** If `CLAUDE.local.md` exists at the repository root, read it at session start
  (it is gitignored, so most tools do not load it automatically). It points to the single project
  memory and explains how to record findings there. Do not keep a separate project memory of your own.
- When you finish: say what you changed and what you verified (commands and results), list what
  you could not verify, and hand back to the maintainer.

## Core principles

- **Simplicity first.** Make every change as simple as possible and touch as little code as possible.
- **Find root causes.** No temporary fixes, no workarounds.
- **Verify before done.** Never call a task complete without proof: tests, logs, a check in the running app.
- **No premature migration.** Before adding a table, column or migration, prove that the existing
  schema and UI cannot already do it, and lead with that analysis.
- **Be decisive on mechanical work.** When the analysis is done, state the plan and do it. Keep
  option menus for genuine product or architecture choices.

## Repository map

- `backend/`: NestJS + TypeORM API (Node 24 in the images and in CI). Source `backend/src/**`, build `backend/dist/`.
- `frontend/`: React + Vite + MUI app. Source `frontend/src/**`.
- `marketing/`: public marketing site and blog.
- `infra/`: Docker Compose stacks. Dev uses a local `docker-compose.yml` copied from
  `docker-compose.example.yml`; servers use `compose.qa.yml`, `compose.prod.yml`, `compose.onprem.yml`.
- `doc/`: architecture, ADRs, on-premise design, API reference. `doc/help/docs/{en,fr,de,es}` is the
  user manual (MkDocs).
- `.agents/skills/`: shared agent skills (see below).

## Workflow with the maintainer

- The maintainer tests every change personally on the local dev stack before it goes anywhere.
- **The maintainer approves one thing: the move to PR.** Everything on the way is done without
  asking and reported in one line: putting the branch on the dev stack, rebuilding it, merging
  `origin/main` into the branch, fixing a test, removing a finished worktree. Ask only for a
  product decision. Publishing a release, deploying to QA or prod, and anything sent or published
  outside the repository still need the maintainer's explicit go.
- Work and commit on the lot's branch. To show it, put it on the maintainer's dev stack
  (`CLAUDE.local.md` says how), then say what to test and how. **Nothing is pushed or opened
  before the maintainer has validated on dev.** Never push to `main`.
- Once validated ("send the PR"): open the PR as ready, not as a draft (`gh pr create`: problem,
  changes, testing notes, screenshots for UI). That is the session's last step: the `auto-queue`
  workflow (`.github/workflows/auto-queue.yml`) puts the ready PRs opened by `kanap-it` into the
  merge queue, one at a time, in the order they were opened. Never open a ready PR before the
  maintainer's go: open it as a draft instead. Turning a queued PR back into a draft takes it
  out of the queue. The maintainer does not need to say "merge".
- From there the maintainer's queue keeper owns the PR: it requeues a PR dropped by a known flaky
  spec or by a failure that is not its own, and starts a short fix session on a conflict or a real
  failure. The session that opened the PR does not watch it.
- When `main` itself is red (the same spec failing for several PRs, untouched by them), a fix
  that only touches tests opens as a ready PR without waiting for the maintainer and goes to the
  front of the queue. A fix that needs product code waits for the maintainer like any other.
- CI runs in the merge queue only, one PR at a time. The queue tests each PR on `main` plus the
  PRs ahead of it, in the order they were added, and merges it when `backend (cloud)`,
  `frontend (cloud)` and `build (onprem)` pass on that combination. On a PR these three jobs are
  skipped and report as passed within seconds, so the PR can enter the queue right away. A push
  on `main` runs no CI. Every Monday, the `images` job builds the images on `main` to refresh
  their cache; it blocks nothing. The repository squashes, keeps `(#NNN)` in the subject and deletes the
  branch. Do not watch or poll CI. A merge needs no message: no news means it merged.
- A failed check or a conflict with `main` drops that PR from the queue, along with the queued
  PRs that contain it. Fix it, merge `origin/main` into the branch if it conflicts, and push:
  the `auto-queue` workflow sends it back to the queue by itself. Meanwhile the PRs behind it go
  ahead, except those that contain it.
- A failed queue run shows up on the PR as a failing `merge queue` check and a comment naming the
  failed jobs (`.github/workflows/queue-failure.yml`). That check is not required: the next push
  clears it. `bash .github/scripts/queue-stack.sh <n>` queues a PR by hand, when the workflow
  cannot (for a PR opened by another account, for instance).
- Minor and patch Dependabot PRs enter the queue by themselves, through the `kanap-queue` app
  (`.github/workflows/dependabot-queue.yml`). One that fails leaves the queue and stays open: an
  agent finds the cause, fixes it in a separate PR if needed, then queues it with `queue-stack.sh`
  (`auto-queue` leaves Dependabot PRs to their own workflow).
- One PR at a time per change: no bundling of validated PRs, the queue handles throughput.
- Releases and deploys to QA and prod are separate from merging and are the maintainer's
  decision (see "Versions and releases"); `main` is always releasable.
- One PR per coherent lot. Keep diffs focused.
- Start every new subject from the latest `main`, in its own branch and worktree:
  `git fetch origin`, then `git switch -c <branch> origin/main` (or `git worktree add -b <branch>
  <dir> origin/main`). A worktree created from an older local branch is rebased on `origin/main`
  before its first commit. Never start a subject from another subject's branch unless it needs
  that work.
- Avoid stacked PRs (a PR that contains the commits of another open PR). The repository
  squashes, so once the lower PR merges, the upper one still holds the original commits while
  `main` holds a new one, and the queue sees a conflict wherever both changed the same lines.
  Put dependent changes in one PR, or open the next PR once the previous one has merged, from
  the new `origin/main` (`git rebase --onto origin/main <head of the merged PR>` keeps only its
  own commits). When a stack is opened anyway, `auto-queue` queues a PR only after the PR below
  it, and the `stack order` job refuses a queued PR that contains a PR still open and not ahead
  of it in the queue. CI only runs for PRs targeting `main`.
- The repository keeps no translation manifest: `node scripts/docs/translation-status.mjs` reads
  from git history which manual translations are missing or stale (the English page changed in a
  later commit than the translation). Commit a translation with its English change, or after it.
- Commits: imperative mood, short scope prefix when useful (`backend: ...`, `frontend: ...`,
  `master data: ...`). Attribution footers only when the agent actually wrote the code.
- Guard every `cd` before git commands (`set -e` or `git -C <dir>`): a failed `cd` once ran a
  checkout and cherry-pick in the wrong tree.
- Never read a pass/fail status from `$?` after a pipe (`tail` and `grep` steal it). Use
  `cmd >/dev/null 2>&1; echo $?` or `${PIPESTATUS[0]}`.

## Leftovers

- Never leave a todo, backlog, progress or follow-up list in this repository, in `planning/`
  or anywhere else. A piece of work ends finished (see "A lot is delivered complete"). The new
  subjects it found on the way (a defect that lies outside it, an idea, a question) go to the
  maintainer's tracker, each one once: agents working for the maintainer find its location in
  `CLAUDE.local.md`, external contributors put them in the pull request description.
- A release leaves the tracker with fewer open entries than it found: it closes more than it
  writes. The count is taken when the release starts and after its final triage. A real defect
  is still fixed or written down; the count is not held by leaving it out.
- A planning document is a specification, a brief or a review. Once its lots are merged,
  say so in its first line (date, PR numbers) and stop editing it.

## Versions and releases

- A version is `YY.M.N` (`26.10.1`, `26.10.2`, then `26.11.1`; no leading zero), tagged `v26.10.1`:
  `main` when the maintainer says "publish", plus a release commit (both `package.json` at the
  version, a new entry at the top of `CHANGELOG.md`). Fixes come from `main` only, as a new version.
- QA and prod run versions only. `stable` is the latest published version.
- Exception: marketing content (blog articles, site pages under `marketing/`) may be deployed
  from `main` between two versions. Only the `marketing` container is rebuilt from `main`; `api`
  and `web` stay on the deployed tag.
- Maintainer says "publish", merge queue empty: `node scripts/release/release.mjs prepare <version>`
  (`--since <ref>` for the first one), write the entry from the PR notes draft, rerun with
  `--commit`. The `Release <version>` PR it queues is the exception to "nothing is pushed before
  the maintainer has validated on dev": its content was validated PR by PR.
- First step of the QA deploy: `release.mjs publish <version>` (tag on the release PR's merge
  commit, GitHub release, `stable` moved to the tag). QA, then prod, deploy that tag.
- Only release PRs write `CHANGELOG.md`. Every other PR fills the `## Release notes` section of its
  description, or writes `None`. Notes describe the behaviour in neutral words.
- Both commands take `--dry-run`. Details and reruns: `doc/releasing.md`.

## Local stack

- Start: `docker compose -f infra/docker-compose.yml up -d`. Rebuild after changes:
  `docker compose -f infra/docker-compose.yml up -d --build api web`.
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
- Open the app on a tenant subdomain: `http://<tenant-slug>.lvh.me`. The apex / `localhost` serves
  the marketing site.
- Scripts against the local API: the tenant comes from the `Host` header, and Node's `fetch`
  silently drops a custom `Host`. Call `http://<tenant-slug>.lvh.me/api/...` instead (curl honours
  `-H 'Host: ...'`). `POST /auth/login` allows 60 calls per minute per address, and 5 refused
  attempts per account and address in 15 minutes: a script over either limit gets a 429 and no
  token, which then surfaces as an "Invalid token" error. Log in once and reuse it.
- DB: `postgres://app:app@localhost:5432/appdb`. The `app` role is not superuser, so RLS applies:
  run `SET app.current_tenant = '<tenant uuid>'` before reading tenant tables.
- Reset DB: `bash infra/scripts/db-reset.sh`.

## Tests and checks

- Frontend: `npm test` in `frontend/` (Vitest + Testing Library, `*.test.tsx` next to the code).
- Backend: `npm run test:ci` in `backend/`, plus focused suites (`test:rls`,
  `test:tenant-isolation`, `test:master-data`, `test:portfolio`, ...; see `package.json`).
  `npm run typecheck:ci` type-checks only.
- `test:ci` first empties `backend/ci-dist/` (gitignored) and runs `tsc -p tsconfig.ci.json`
  once. That call type-checks the sources, the specs and the database scripts and emits
  JavaScript with source maps. A type error stops the run. Each spec then runs as
  `node ci-dist/backend/<path>.js`. `--no-compile` reuses the last output (CI compiles in its
  own step), `--compile-only` (`npm run build:ci`) only compiles, `--jobs N` sets how many specs
  run at once and `--db-lanes N` the number of database lanes (below).
- A spec still runs alone from its source: `npx ts-node src/.../__tests__/x.spec.ts`. A spec
  that reads source files, fixtures or scripts resolves them with `backendPath()`
  (`src/common/__tests__/backend-root.ts`), not `__dirname`: the compiled tree holds no `.ts`
  file and no fixture.
- The runner gives each spec process a default `JWT_SECRET` of 32 characters or more when the shell and `backend/.env` leave it empty. A value in the shell or in `backend/.env` is the one the process receives.
- CI runs the backend and frontend suites in the cloud jobs, and builds both sides in on-premise
  mode. These jobs run in the merge queue only (see "Workflow with the maintainer"); on a PR only
  the stack order warning runs. A failing spec drops the PR from the queue.
- Each queue run checks only what the queued changes reach (`changed files` job,
  `.github/scripts/ci-changes.sh`): the backend suite for `backend/`, `infra/`, a Dockerfile or
  the frontend modules the backend specs import; only the six specs that read the user manual,
  plus the frontend build and tests (the locale dash test reads it), for `doc/help/docs/`; the
  frontend build and tests for `frontend/` and `backend/fixtures/`; the on-premise builds when
  either suite runs, except for the manual alone. A change under `.github/` runs everything. A test job
  that is not needed is skipped; the required check that gathers it still runs and passes. The script checks of
  `build (onprem)` (licenses, lockfiles, release, queue scripts, docs translation status) always run. A new
  spec that reads files outside its own tree must be added to the rules of `ci-changes.sh`.
- The node tests of the sample data fixture (`backend/fixtures/fromage-co/__tests__/*.test.mjs`) and of
  `backend/scripts/lib` (`backend/scripts/lib/__tests__/*.test.mjs`) run in `build (onprem)`.
- The backend check runs as three `backend tests (i/3)` shards in parallel, each with its own
  PostgreSQL, compilation, migrations and lanes: `run-ci-tests.js --shard i/n` runs part i, chosen
  by a hash of each spec's path (the slowest specs, `SLOW_SPECS`, are dealt over the parts), and
  checks that each spec of its part runs once. The `backend (cloud)` job gathers them: it passes
  when every shard passed, or when `changes` says the backend is not reached and the shards were
  skipped, and fails otherwise. The specs that read the manual run in shard 1 only. The CI
  PostgreSQL is not durable (data in memory, `fsync`, `synchronous_commit` and
  `full_page_writes` off); a local run without `--shard` runs every spec, as before.
- The frontend check runs as a `frontend build` job and three `frontend tests (i/3)` shards in
  parallel (`vitest run --shard`, split by file); the `frontend (cloud)` job only gathers their
  results. To rerun one shard locally: `npm test -- --shard=2/3` in `frontend/`.
- A new `backend/src/**/__tests__/*.spec.ts` runs in CI from its first commit, nothing to register
  (`backend/scripts/run-ci-tests.js`). Specs that boot Nest or TypeORM (`NestFactory.create`,
  `createTestingModule`, `TypeOrmModule`, `.initialize()`, `data-source`, or a `// @database-spec`
  marker) run on the database lanes; the others run in parallel on every free slot.
- Database lanes: with `--db-lanes N`, each lane has its own copy of the migrated database,
  `<db>_1` to `<db>_N`, where `<db>` is the database of `DATABASE_URL`. A lane runs its specs one
  at a time and reuses its copy, as the specs always shared `appdb`. CI makes the copies after
  the migrations (`CREATE DATABASE appdb_n TEMPLATE appdb OWNER app`) and runs 4 lanes. When the
  copies are missing, the runner says so in one line and runs the database specs in series.
- Lanes locally: the runner makes fresh copies on every run when `CI_ADMIN_DATABASE_URL` names a
  role that may create databases. A copy needs a template nobody is connected to, so point
  `DATABASE_URL` at a dedicated migrated database (the dev `appdb` has the API connected):
  `CI_ADMIN_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres`
  `DATABASE_URL=postgres://app:app@localhost:5432/appdb_ci npm run test:ci -- --db-lanes 4`.
  The race specs run on the copies, which are throwaway. So do the specs marked `// @throwaway-db-spec`
  (they call `assertThrowawayDatabase`, `src/common/__tests__/throwaway-database.ts`): like the race
  specs, they refuse a developer's `appdb`, and the runner leaves them out of a run on it.
- Exclusive specs touch what the whole PostgreSQL server shares. They run first, one at a time,
  while no other lane runs a database spec. The runner finds them by pattern, in the code of the
  spec and of the `__tests__` helpers it imports (it does not read their comments): roles,
  databases, `ALTER SYSTEM`, `pg_reload_conf`, `CHECKPOINT`, `pg_terminate_backend`, `pg_cancel_backend`, `pg_stat_reset`, and reads of
  `pg_stat_activity` or `pg_locks` that filter neither on a `pid` nor on the current database.
  Add `// @exclusive-db-spec: <reason>` when a spec depends on the whole server in a way no
  pattern sees (an assertion that holds only when nothing else runs, a server-wide statement in
  application code). When a spec fails only in parallel, find the cause first, and mark it only
  if it truly needs the whole server. Advisory locks are safe on a copy: PostgreSQL keys them by
  database.
- Frontend test traps: jsdom has no `localStorage` here (stub it); a `useTranslation` mock that
  returns a new `t` on each render loops effects (hoist a stable `t`); MUI `Select` hides an
  empty-value `MenuItem` without `displayEmpty`, and its `aria-label` goes through `SelectDisplayProps`.
  French texts are shown with non-breaking spaces (`frenchSpacing`, `frontend/src/i18n/index.ts`): write French expectations with `\u00a0` before `:` and inside guillemets, and `\u202f` before `;`, `!`, `?`.
- Browser automation in a hidden tab: CSS transitions do not advance, so colours read stale after a
  theme toggle. Finish them first: `el.getAnimations().forEach(a => a.finish())`.
- UI changes are also verified in a browser, in light **and** dark mode.
- Screens are also checked at a fractional display scale (150% is common): launch Chromium with
  `--force-device-scale-factor=1.5`. Playwright's `deviceScaleFactor` option does not reproduce it:
  borders stay at 1 px.

## Multi-tenant safety (RLS)

Every query must be scoped by `tenant_id`. This is critical for tenant isolation.

- Never query activity logs, audit trails or any shared table without a `tenant_id` predicate.
- Batch by entity ids (`project_id = ANY($2)`), never N+1 loops.
- Read before any schema, migration or raw-SQL change: `doc/architecture.md` (sections
  "Multitenancy", "Request DB Context", "Current Coverage (RLS + tenant_id)", "RLS Starter
  Pattern") and `doc/adr/0002-multitenancy-storage.md`. The authoritative coverage list is the
  database: `SELECT relname, relforcerowsecurity FROM pg_class WHERE relrowsecurity ORDER BY 1`.
- Migrations run with **no** `app.current_tenant`. `FORCE ROW LEVEL SECURITY` also applies to the
  table owner, so a backfill must disable RLS around itself or it silently touches 0 rows
  (precedent: `1824000000000-audit-log-viewer-metadata-indexes.ts`).
- A migration that adds, drops or retypes a column of a table of `backend/src/common/updated-at.inventory.ts`
  calls `syncUpdatedAtTrigger` (`backend/src/common/updated-at-trigger.ts`) for that table, after
  `dropUpdatedAtTriggers` for a drop or a new type: the trigger's `WHEN` names the columns it compares.
  Faced with "cannot drop column ... because other objects depend on it", do not follow the `CASCADE`
  hint: it drops the trigger. The entities never write `updated_at` (`update: false`); a record
  dated on purpose (a child row changed) goes through `touchUpdatedAt`, after the save.
- A migration that writes a budget line's analytics values (`*_item_analytics_values`) fires
  triggers that read the lines and write `search_index` (`1853940000000`): run it per tenant with
  `app.current_tenant` set. Updates of the values or dimensions themselves do not fire them.
- A new tenant-scoped table is registered in `backend/src/common/tenant-isolation.inventory.ts`
  and `backend/src/admin/tenants/tenant-purge.inventory.ts` (CI fails otherwise), with a policy
  named `<table>_tenant_isolation` (USING and WITH CHECK). The tenant reset purges it automatically;
  it goes into `TENANT_RESET_KEEP_TABLES` (`backend/src/admin/tenants/tenant-reset.inventory.ts`),
  with a reason, only if a reset must keep it. A migration cannot INSERT into a table it
  has just put under FORCE RLS: seed first, enable RLS after.
- In psql, `count(*)` on a FORCE RLS table returns 0 without `app.current_tenant`, even for the
  owner. Count per tenant (a `DO` block looping over tenants with `set_config`).
- Migrations are idempotent and self-healing: they may run on databases nobody can inspect. A
  migration that adds a constraint first repairs the rows that would violate it, deterministically
  (for example keep the earliest row by `created_at, id`), in its own transaction with RLS disabled
  around the repair. It is rerun-safe and logs the repaired counts. A spec runs it against a
  seeded dirty database (precedent: `1853640000000-capex-versions-unique-year.ts`).
- A migration succeeds on its own on imperfect data: a release needs no manual step on any
  installation. A foreign key on rows naming a missing object: delete link rows, set a nullable
  column to NULL, and add the key `NOT VALID` on a NOT NULL column, validated once it is clean;
  log the counts (`backend/src/common/migration-reference-keys.ts`).
- Only `data_access_apply` makes a transaction take the limited role `kanap_data_limited`, always
  inside a transaction, and only from the call points listed in
  `backend/src/data-access/data-access-paths.inventory.ts`.
- Every table belongs to the application role: the grants of `kanap_data_limited` and the default
  privileges cover only the tables it owns.
- A table that references a budget line (or, from lot 5 of data-scoped access, a contract) gets
  its data-access policies in the policy rows of the migration that defines
  `data_access_expected_policies()` and `data_access_sync_policies()`, or an exclusion with a
  reason in `backend/src/data-access/data-access-tables.inventory.ts`. The inventory spec fails
  otherwise. A migration that changes the policy set copies the TS builders of the previous one
  and redefines both functions with the complete list of rows.
- A function that maintains data derived from a scoped table (totals, search index) is
  `SECURITY DEFINER`, with `search_path` pinned. A later `CREATE OR REPLACE` of it resets it to
  `SECURITY INVOKER`: repeat `SECURITY DEFINER` in the new definition. The inventory spec catches
  the reset.
- A migration file exports nothing but its migration class: TypeORM instantiates every export.
- A data-access policy reads the mode through a subquery tested `IS NOT NULL`
  (`(SELECT 1 WHERE current_setting('app.da_mode', true) = 'limited') IS NOT NULL`): an equality
  is estimated at 0.5 % of the rows on every scoped table and turns the plans into nested loops.
- Checks on tenant policies filter on the policies `TO PUBLIC` (`polroles = '{0}'`): the
  data-access policies target `kanap_data_limited` and sit on the same tables.

## Cloud and on-premise modes

Kadratis runs as `multi-tenant` (cloud SaaS) and `single-tenant` (on-premise) from one branch, with
runtime feature flags. Any change touching billing, email, SSO, platform admin, tenant resolution
or subscriptions must work in both modes.

- Flags: `backend/src/config/features.ts` (single source of truth).
- A new environment variable gets its entry in `backend/src/config/env-registry.ts` (with its
  descriptions in `env-registry.labels.json`), then `npm run env:generate` in `backend/` rewrites
  `infra/.env.onprem.example`, the example block of the on-premise configuration pages and the
  two generated manual pages, `on-premise/configuration-reference.md` and `settings-map.md`. A spec
  fails otherwise. A change of the settings pages registry (`frontend/src/settings/pages`) also
  reruns it, after `WRITE_AI_SETTINGS_PAGES=1` has rewritten the server's mirror.
- Gates: `backend/src/common/feature-gates.ts` (`throwFeatureDisabled()`, `MultiTenantOnlyGuard`, ...).
- Frontend: `GET /api/config/public` → `useFeatures()` in `frontend/src/config/FeaturesContext.tsx`.
- A new gate needs: backend gate + config endpoint + frontend route/nav gate + an update of the
  Feature Gate Inventory in `doc/on-premise/technical-design.md`.

## Known traps

- TypeORM 0.3 drops `null` and `undefined` from find options (`{ fiscal_year: null }` matches every
  row). Use `IsNull()`.
- `queryRunner.query()` / `manager.query()` return `[rows, rowCount]` for an `UPDATE` or `DELETE`, even
  with `RETURNING`: `.length` is always 2. Count with `WITH changed AS (UPDATE ... RETURNING 1) SELECT count(*)`.
- The JWT payload carries the user id in `sub`: use `req.user.sub`, not `req.user.id`.
- `spend_*` holds the budget lines of both natures (`spend_items.nature`, `opex` or `capex`): every query on
  them names the nature (`backend/src/spend/budget-nature.ts`). No code reads or writes the dormant `capex_*` tables.
- Nest matches routes in declaration order: declare `@Get('export')` before `@Get(':id')`.
- Fire-and-forget notifications must never reject (an unhandled rejection exits Node). Mark them
  `@NeverRejects()` and never hand them the request's entity manager, which may be released first.
- A new NOT NULL column or numbered reference (`item_number`) breaks raw seed inserts: update
  `backend/scripts/rls-self-test.ts` and `backend/src/ai/__tests__/ai-phase1.integration.spec.ts`.
- `seedTenantDefaults` (tenant creation, trial, reset, first start on-premise) gives a tenant the
  four recommended dimensions (`analytics/recommended-dimensions.seed.ts`: the default named as the
  cost pool, `it_tower`, `purpose`, `priority`), all optional. Tenants created before them keep
  three required CAPEX dimensions (`ppe_type`, `investment_type`, `priority`): a spec that needs
  them builds them with `ensureCapexDimensions`. Raw-SQL test tenants have neither.
- nginx `add_header ... always` also stamps error responses: a 404 for a missing chunk must not
  be marked `immutable`.
- A hook placed after an early return changes the hook count between renders. Regression tests for
  it need a real `useQuery`, not a mock.
- At a fractional display scale a 1 px border is 0.67 px, row heights are no longer whole numbers,
  and the browser writes a style length with six significant digits. A size or position read in the
  page is never compared exactly to a computed value: compare within half a pixel, or better, do not
  compare at all.
- Never `git add -A` in a tree with `node_modules` symlinks: add explicit paths.
- Never `git clean -x`, `-X` or `-fdx`: it deletes gitignored local files (`.env` files,
  `CLAUDE.local.md`, `planning/`, local agent settings) that git cannot restore. Remove build
  output by explicit path instead.

## Product rules

- Frozen or trial-expired tenants: **all** AI and agent features are off (chat, operate, scheduled
  ingestion). The state lives on `Subscription`, not `tenant.status`. Cloud only, no-op on-premise.
  Helper: `evaluateSubscriptionAccess` in `backend/src/billing/subscription-freeze.util.ts`.
- Settings and configuration UI use plain language, never backend words (`cycle`, `ingestion`, raw
  enums). Every field about an external system gets a "where to find this value" hint.
- Agent ticket status changes (close, resolve, pending) are routine work: no dedicated stale-closure
  setting, TTL or special triage path.
- Workspace empty or secondary sections stay about one line. No large always-visible drop zones.
- User-facing lists show **names only** (no email sub-lines). Sentence case everywhere.
- Show business references (`T-4`, `PRJ-3`, `DOC-12`), never raw UUIDs. Do not invent new
  references for tables that have no `item_number`.
- Every record page has a History tab, or a History button in its header when it has no tab row,
  served by the common record history route; a new record type declares its table, its family and
  its child tables in the history inventory (`backend/src/audit/record-history.inventory.ts`).
- The assistant and the MCP server follow every feature: a new or changed entity or operation
  ships with its read side in the assistant registry and MCP, and with its write side under
  approval in the assistant when the screen can do it. A PR that adds a screen without its
  assistant counterpart says why.
- The assistant shows a linked record only when the person may read that record's module, as the
  screen does.
- When the assistant cannot read a family or a field, its tools say so, so that the answer never
  turns a missing read into "none".
- Exported deliverables (PNG, print) carry the drawing and the date only, no context legend.
- Every export of data rows (CSV, Excel) is built by the API, on a route whose path ends with
  `/export` (or marked `@ExportRoute()`), which writes the export's audit entry: who, what,
  parameters, format, row count. The browser never builds an export file. Chart images and
  printing stay in the browser: they render the screen.
- License and marketing copy leads with user benefits (no lock-in, self-hosting, control), not the
  license itself.
- The interface shows only the actions the person can take: a creation address opened without the right to create leads to the access denied page, and an existing record the person may only read opens with read-only fields. A new creation address goes into `CREATE_ROUTE_REQUIREMENTS` (`frontend/src/components/createRouteRequirements.ts`).

## UI and design

- Before writing any JSX, apply the design system skill `.agents/skills/kanap-design-system`
  ("Refined Density"). The full charter is in its `references/` folder.
- Reference implementation for a detail page: the companies workspace
  (`frontend/src/pages/companies/CompanyWorkspacePage.tsx`, with its test).
- All user-facing text goes through i18n (`en`, `fr`, `de`, `es`). Use the `extract` and
  `translate` skills.

## Documentation

- User manual: `doc/help/docs/{en,fr,de,es}`. Update the English page, then translate with the
  `translate-docs` skill. `user-manual-maintainer` finds manuals made stale by code changes.
- Tone: clean, professional, human. Short sentences, no filler.
- Prose rules for docs, blog, marketing and UI copy: no em dashes (use a colon, a period or
  parentheses); no "not X, but Y" or "X, never Y" constructions, state the positive fact once; no
  two-beat punchlines; cut anything that carries no information.
- A new manual page also needs a `doc/help/mkdocs.yml` nav entry (with fr/de/es labels), the Help
  button mapping in `frontend/src/utils/docUrls.ts`, a row in `doc/help/_process/doc-update-map.tsv`
  and an inventory entry. Find stale pages with
  `python3 .agents/skills/user-manual-maintainer/scripts/stale_doc_check.py --base origin/main`.
- Update `doc/` when behaviour or endpoints change.

## Shared skills

`.agents/skills/` is the single source. `.claude/skills/` contains symlinks to it. Edit the
files under `.agents/skills/`, never a copy.

| Skill | Use |
|---|---|
| `kanap-design-system` | Any UI work |
| `extract` | Move hard-coded UI strings into locale files |
| `translate` | fr/de/es locale JSON |
| `translate-docs` | fr/de/es user manual pages |
| `user-manual-maintainer` | Keep `doc/help` in line with the product |
| `technology-catalog-curation` | Refresh the Kadratis-maintained technology catalog before a release |

## Security

- Never commit secrets. Use `.env` files (`backend/.env`, `frontend/.env`) and the `*.example` files.
- This repository is public. Planning notes, operations docs and agent-private files are gitignored
  (`planning/`, `doc/planning/`, `doc/operations/`, `CLAUDE.local.md`, ...). Keep it that way.
