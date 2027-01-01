# Tests and CI

Read this page before you write, run or fix a test, or read a CI failure. The two test commands,
the rule that a new spec runs without registration and the browser check stay in `AGENTS.md`
("Tests and checks").

## The backend runner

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
- The runner gives each spec process a default `JWT_SECRET` of 32 characters or more when the
  shell and `backend/.env` leave it empty. A value in the shell or in `backend/.env` is the one
  the process receives.
- A new `backend/src/**/__tests__/*.spec.ts` runs in CI from its first commit, nothing to register
  (`backend/scripts/run-ci-tests.js`). Specs that open the database run on the database lanes; the
  others run in parallel on every free slot. The runner recognises them by their source:
  `NestFactory.create`, `createTestingModule`, `TypeOrmModule`, `.initialize()`, `data-source`, a
  call of a shared `runSpecs(` helper, or the race harness. A spec that opens the database only
  through another helper needs the `// @database-spec` marker.

## Database lanes

- With `--db-lanes N`, each lane has its own copy of the migrated database, `<db>_1` to `<db>_N`,
  where `<db>` is the database of `DATABASE_URL`. A lane runs its specs one at a time and reuses
  its copy, as the specs always shared `appdb`. CI makes the copies after the migrations
  (`CREATE DATABASE appdb_n TEMPLATE appdb OWNER app`) and runs 4 lanes. When the copies are
  missing, the runner says so in one line and runs the database specs in series.
- Lanes locally: the runner makes fresh copies on every run when `CI_ADMIN_DATABASE_URL` names a
  role that may create databases. A copy needs a template nobody is connected to, so point
  `DATABASE_URL` at a dedicated migrated database (the dev `appdb` has the API connected):
  `CI_ADMIN_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres`
  `DATABASE_URL=postgres://app:app@localhost:5432/appdb_ci npm run test:ci -- --db-lanes 4`.
- The race specs run on the copies, which are throwaway. So do the specs marked
  `// @throwaway-db-spec` (they call `assertThrowawayDatabase`,
  `src/common/__tests__/throwaway-database.ts`): like the race specs, they refuse a developer's
  `appdb`, and the runner leaves them out of a run on it.

## Exclusive specs

Exclusive specs touch what the whole PostgreSQL server shares. They run first, one at a time,
while no other lane runs a database spec. The runner finds them by pattern, in the code of the
spec and of the `__tests__` helpers it imports (it does not read their comments): roles,
databases, `ALTER SYSTEM`, `pg_reload_conf`, `CHECKPOINT`, `pg_terminate_backend`,
`pg_cancel_backend`, `pg_stat_reset`, and reads of `pg_stat_activity` or `pg_locks` that filter
neither on a `pid` nor on the current database.

Add `// @exclusive-db-spec: <reason>` when a spec depends on the whole server in a way no pattern
sees (an assertion that holds only when nothing else runs, a server-wide statement in application
code). When a spec fails only in parallel, find the cause first, and mark it only if it truly
needs the whole server. Advisory locks are safe on a copy: PostgreSQL keys them by database.

## What CI runs

- CI runs the backend and frontend suites in the cloud jobs, and builds both sides in on-premise
  mode. These jobs run in the merge queue only (`doc/agents/merge-queue.md`); on a PR only the
  stack order warning runs. A failing spec drops the PR from the queue.
- Each queue run checks only what the queued changes reach (`changed files` job,
  `.github/scripts/ci-changes.sh`): the backend suite for `backend/`, `infra/`, a Dockerfile or
  the frontend modules the backend specs import; only the six specs that read the user manual,
  plus the frontend build and tests (the locale dash test reads it), for `doc/help/docs/`; the
  frontend build and tests for `frontend/` and `backend/fixtures/`; the on-premise builds when
  either suite runs, except for the manual alone. A change under `.github/` runs everything. A
  test job that is not needed is skipped; the required check that gathers it still runs and
  passes. The script checks of `build (onprem)` (licenses, lockfiles, release, queue scripts,
  docs translation status) always run. A new spec that reads files outside its own tree must be
  added to the rules of `ci-changes.sh`.
- `build (onprem)` also runs `helm lint`, `helm template` and the values spec of the Kubernetes
  chart (`infra/helm/kadratis`) on every queue run. The acceptance run of the chart on a kind
  cluster (`scripts/onprem/kube-recette.sh`: install, upgrade from the last version tag,
  rollback) runs in the `kubernetes chart` job when `infra/helm/`, `scripts/onprem/kube-recette*`
  or `.github/` change, and `build (onprem)` fails when it was needed and did not pass. Each
  release runs it again on the published images (`release-images.yml`).
- `scripts/onprem/kube-bench.sh` measures the chart under load on a throwaway kind cluster (memory
  and CPU of the API container, response times, for each value of `API_WORKERS`). No CI job runs
  it: run it by hand when the sizing of the Kubernetes installation page needs new figures.
- The node tests of the sample data fixture (`backend/fixtures/fromage-co/__tests__/*.test.mjs`)
  and of `backend/scripts/lib` (`backend/scripts/lib/__tests__/*.test.mjs`) run in `build (onprem)`.
- The backend check runs as seven `backend tests (i/7)` shards in parallel, each with its own
  PostgreSQL, compilation, migrations and lanes: `run-ci-tests.js --shard i/n` runs part i, chosen
  by a hash of each spec's path (the slowest specs, `SLOW_SPECS`, are dealt over the parts and
  start first), and checks that each spec of its part runs once. The `backend (cloud)` job gathers them: it passes
  when every shard passed, or when `changes` says the backend is not reached and the shards were
  skipped, and fails otherwise. The specs that read the manual run in shard 1 only. The CI
  PostgreSQL is not durable (data in memory, `fsync`, `synchronous_commit` and
  `full_page_writes` off); a local run without `--shard` runs every spec, as before.
- The frontend check runs as a `frontend build` job and five `frontend tests (i/5)` shards in
  parallel (`vitest run --shard`, split by file); the `frontend (cloud)` job only gathers their
  results. To rerun one shard locally: `npm test -- --shard=2/5` in `frontend/`.
- The number of shards is the size of the `shard` list of each matrix in `ci.yml`. A full run has at
  most 15 jobs at once; the organisation is limited to 20 (GitHub Free). When one backend shard
  lasts much longer than the others, refresh `SLOW_SPECS` in `run-ci-tests.js` from the durations
  printed in the logs of a queue run.

## Test data

`seedTenantDefaults` (tenant creation, trial, reset, first start on-premise) gives a tenant the
four recommended dimensions (`analytics/recommended-dimensions.seed.ts`: `cost_pool`,
`it_tower`, `purpose`, `priority`), all optional; no dimension is the default. Tenants created before them keep
three required CAPEX dimensions (`ppe_type`, `investment_type`, `priority`): a spec that needs
them builds them with `ensureCapexDimensions`. Raw-SQL test tenants have neither.

## Frontend test traps

- Frontend tests are Vitest + Testing Library, `*.test.tsx` next to the code.
- jsdom has no `localStorage` here (stub it).
- A `useTranslation` mock that returns a new `t` on each render loops effects (hoist a stable `t`).
- MUI `Select` hides an empty-value `MenuItem` without `displayEmpty`, and its `aria-label` goes
  through `SelectDisplayProps`.
- French texts are shown with non-breaking spaces (`frenchSpacing`, `frontend/src/i18n/index.ts`):
  write French expectations with ` ` before `:` and inside guillemets, and ` ` before
  `;`, `!`, `?`.
- A hook placed after an early return changes the hook count between renders. Regression tests
  for it need a real `useQuery`, not a mock.

## Browser checks

- Browser automation in a hidden tab: CSS transitions do not advance, so colours read stale after
  a theme toggle. Finish them first: `el.getAnimations().forEach(a => a.finish())`.
- At a fractional display scale a 1 px border is 0.67 px, row heights are no longer whole numbers,
  and the browser writes a style length with six significant digits. A size or position read in
  the page is never compared exactly to a computed value: compare within half a pixel, or better,
  do not compare at all.
