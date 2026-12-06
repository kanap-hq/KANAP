# Kadratis agent guide

Shared instructions for every coding agent (Claude Code, Codex, Grok, DeepSeek and others). This
file is public: no credentials, hosts or customer data; private notes stay in each tool's local
files. Read it whole. The pages of `doc/agents/` hold the details: each section says when.

## How agents work on this repository

- **Release sprints.** Work is organised by release (a week at most). The maintainer writes each
  release plan with Claude: what is in, what is out, the lots. A lot is one branch, one PR and
  one session (or one autopilot issue), with a short brief. A bounded task the maintainer gives
  directly is a lot too.
- **One owner per subject**, named by the plan until it runs in production. A lot that depends
  on work held elsewhere enters the release whole, with a written hand-over, or stays out. What
  a lot needs from someone else has an owner and a date, asked for when the release starts.
- **One session, one lot.** Work from the brief, in your own worktree from `origin/main`, end to
  end: analysis, code, tests, user docs if needed, local verification. The plan is the contract:
  take no other lot, and a lot that needs another one starts once that one has merged. Sessions
  write to each other only when the plan declares an interface or the maintainer asks them to
  align, on that subject alone; one of them holds it and reports to the maintainer.
- Brief contradicts the code or this file: say so first. A lot that turns out large (schema
  change, several modules, a product decision): stop and ask the maintainer.
- **A lot is delivered complete:** the other paths of the rule it changes, its review findings,
  the same defect on the pages it reaches, the checks it owes. An idea or defect outside the lot
  goes to the maintainer's tracker, or into the plan as a new lot.
- Helper agents only for a broad exploration, or the adversarial review of a migration, RLS or
  concurrency change.
- Read `CLAUDE.local.md` (gitignored) at session start when it exists. It points to the single
  project memory: keep no memory of your own.
- When you finish: say what you changed and verified (commands, results) and what you could
  not, then hand back.

## Core principles

- **Simplicity first.** Keep every change as simple and small as possible.
- **Find root causes.** No temporary fixes, no workarounds.
- **Verify before done.** Never call a task complete without proof: tests, logs, a check in the running app.
- **No premature migration.** Before adding a table, column or migration, prove that the existing
  schema and UI cannot already do it, and lead with that analysis.
- **Be decisive on mechanical work.** When the analysis is done, state the plan and do it. Keep
  option menus for genuine product or architecture choices.

## Repository map

- `backend/`: NestJS + TypeORM API (Node 24; `src/`, build `dist/`). `frontend/`: React + Vite +
  MUI. `marketing/`: public site and blog.
- `infra/`: Docker Compose stacks (dev: `doc/agents/local-stack.md`, servers:
  `compose.qa.yml`, `compose.prod.yml`, `compose.onprem.yml`).
- `doc/`: architecture, ADRs, on-premise design, API reference, `doc/agents/`; the MkDocs manual
  is `doc/help/docs/{en,fr,de,es}`.
- `.agents/skills/`: shared agent skills.

## Workflow with the maintainer

Before you open a PR, when one leaves the queue or when `main` is red: read `doc/agents/merge-queue.md`.

- The maintainer tests every change on the dev stack. **He approves one thing: the move to PR.**
  The rest is done unasked, reported in one line (dev stack, rebuild, merging `origin/main`,
  fixing a test, removing a finished worktree). Ask only for a
  product decision. A release, a QA or prod deploy, and anything sent or published outside the
  repository need his explicit go.
- Each subject starts from the latest `main` in its own branch and worktree: `git fetch origin`,
  then `git worktree add -b <branch> <dir> origin/main` (or `git switch -c`). A worktree made from
  an older branch is rebased on `origin/main` before its first commit. Never start from another
  subject's branch unless it needs that work.
- Commit on the lot's branch, put it on the dev stack (`CLAUDE.local.md` says how), say what
  to test. Nothing is pushed before the maintainer has validated on dev. Never push to `main`.
- Once validated ("send the PR"): open the PR as ready (`gh pr create`: problem, changes, testing
  notes, screenshots for UI); before that go, only as a draft. That is the session's last step:
  do not follow the PR or its CI: the merge queue and its keeper do.
- One PR per coherent lot, focused diffs, no bundling of validated PRs, no stacked PRs.
- Commits: imperative, scope prefix when useful (`backend: ...`), attribution footers only when
  the agent wrote the code.
- Guard every `cd` before git commands (`set -e` or `git -C <dir>`): a failed `cd` once ran a
  checkout and cherry-pick in the wrong tree.
- Never read a pass/fail status from `$?` after a pipe: use `cmd >/dev/null 2>&1; echo $?` or
  `${PIPESTATUS[0]}`.

## Leftovers

- Never leave a todo, backlog, progress or follow-up list in the repo, `planning/` or
  elsewhere. New subjects go to the maintainer's tracker, each one once (`CLAUDE.local.md` says
  where; external contributors use the PR description).
- A release leaves the tracker with fewer open entries than it found (counted at its start and
  after its final triage); a real defect is still fixed or written down.
- A planning document is a specification, a brief or a review. Once its lots are merged, say so
  in its first line (date, PR numbers) and stop editing it.

## Versions and releases

A version is `YY.M.N`, tagged `v26.10.1`; `main` is always releasable. Publishing
is the maintainer's decision, done with `scripts/release/release.mjs` (`prepare`, `publish`):
read `doc/releasing.md` before either. Only release PRs write `CHANGELOG.md`: every
other PR fills the `## Release notes` section of its description, or writes `None`.

## Local stack

Before you start, rebuild or script against it: read `doc/agents/local-stack.md`.

## Tests and checks

Before you write, run or fix a test: read `doc/agents/tests-and-ci.md`.

- Frontend: `npm test` in `frontend/`. Backend: `npm run test:ci` in `backend/`, plus focused
  suites (`test:rls`, ...; see `package.json`); `npm run typecheck:ci` type-checks only.
- A new `backend/src/**/__tests__/*.spec.ts` runs in CI from its first commit, nothing to register.
- UI changes are also verified in a browser, light **and** dark, at 150 % display scale:
  Chromium with `--force-device-scale-factor=1.5` (Playwright's `deviceScaleFactor` is not it).

## Multi-tenant safety (RLS)

Every query is scoped by `tenant_id`: tenant isolation depends on it.

- Never query activity logs, audit trails or any shared table without a `tenant_id` predicate.
- Batch by entity ids (`project_id = ANY($2)`), never N+1 loops.
- Before any schema, migration, policy or raw-SQL change: read `doc/agents/migrations-rls.md`,
  then the sections of `doc/architecture.md` it names.

## Cloud and on-premise modes

Kadratis runs as `multi-tenant` (cloud SaaS) and `single-tenant` (on-premise) from one branch, with
runtime feature flags. Any change touching billing, email, SSO, platform admin, tenant resolution
or subscriptions must work in both modes.

- Flags: `backend/src/config/features.ts`. Gates: `backend/src/common/feature-gates.ts`
  (`throwFeatureDisabled()`, `MultiTenantOnlyGuard`, ...). Frontend: `GET /api/config/public` →
  `useFeatures()` in `frontend/src/config/FeaturesContext.tsx`.
- A new gate needs: backend gate + config endpoint + frontend route/nav gate + an update of the
  Feature Gate Inventory in `doc/on-premise/technical-design.md`.
- A new environment variable goes into `backend/src/config/env-registry.ts` (labels in
  `env-registry.labels.json`), then `npm run env:generate` in `backend/` rewrites the generated
  files (a spec fails otherwise). A change of `frontend/src/settings/pages` reruns it too, after
  `WRITE_AI_SETTINGS_PAGES=1` has rewritten the server's mirror.

## Known traps

- TypeORM 0.3 drops `null` and `undefined` from find options (`{ fiscal_year: null }` matches every
  row). Use `IsNull()`.
- `queryRunner.query()` / `manager.query()` return `[rows, rowCount]` for an `UPDATE` or `DELETE`
  (even with `RETURNING`). Count with `WITH changed AS (UPDATE ... RETURNING 1) SELECT count(*)`.
- The JWT carries the user id in `sub`: use `req.user.sub`, not `req.user.id`.
- `spend_*` holds the budget lines of both natures (`spend_items.nature`): every query on them
  names the nature (`backend/src/spend/budget-nature.ts`). No code touches the dormant `capex_*` tables.
- Nest matches routes in declaration order: declare `@Get('export')` before `@Get(':id')`.
- Fire-and-forget notifications must never reject (an unhandled rejection exits Node). Mark them
  `@NeverRejects()` and never hand them the request's entity manager, which may be released first.
- A hook placed after an early return changes the hook count between renders.
- nginx `add_header ... always` also stamps error responses: a 404 for a missing chunk must not
  be marked `immutable`.
- Never `git add -A` in a tree with `node_modules` symlinks: add explicit paths.
- Never `git clean -x`, `-X` or `-fdx`: it deletes gitignored local files (`.env`,
  `CLAUDE.local.md`, `planning/`, agent settings). Remove build output by explicit path.

## Product rules

- Frozen or trial-expired tenants: **all** AI and agent features are off (chat, operate, scheduled
  ingestion). The state lives on `Subscription`, not `tenant.status`. Cloud only, no-op on-premise.
  Helper: `evaluateSubscriptionAccess` in `backend/src/billing/subscription-freeze.util.ts`.
- Settings UI uses plain language, never backend words (`cycle`, `ingestion`, raw enums).
- Agent ticket status changes (close, resolve, pending) are routine work: no stale-closure
  setting, TTL or special triage path.
- Lists show **names only** (no email sub-lines). Show business references (`T-4`), never raw
  UUIDs; do not invent one for a table without `item_number`.
- Every record page has a History tab (or a History button in its header when it has no tabs),
  served by the common record history route; a new record type declares its table, family and
  child tables in `backend/src/audit/record-history.inventory.ts`.
- The assistant and the MCP server follow every feature: a new or changed entity or operation
  ships with its read side in the assistant registry and MCP, and with its write side under
  approval in the assistant when the screen can do it. A PR that adds a screen without its
  assistant counterpart says why.
- The assistant shows a linked record only when the person may read that record's module. When
  it cannot read a family or a field, its tools say so: a missing read never becomes "none".
- Exported deliverables (PNG, print) carry the drawing and the date only, no context legend.
- Every export of data rows (CSV, Excel) is built by the API, on a route ending with `/export`
  (or marked `@ExportRoute()`) that writes the export's audit entry (who, what, parameters,
  format, row count). Chart images and printing stay in the browser.
- License and marketing copy leads with user benefits (no lock-in, self-hosting, control).

## UI and design

- Before writing any JSX, apply the skill `kanap-design-system`: sentence case, record History
  tabs, empty sections, help text, creation pages and the shared components are there.
- Reference implementation for a detail page: `frontend/src/pages/companies/CompanyWorkspacePage.tsx`.
- All user-facing text goes through i18n (`en`, `fr`, `de`, `es`), with the `extract` and
  `translate` skills.

## Documentation

- User manual: `doc/help/docs/{en,fr,de,es}`. Update the English page, then translate with
  `translate-docs`. A new or stale page: follow the `user-manual-maintainer` skill.
- `node scripts/docs/translation-status.mjs` reads from git history which translations are
  missing or stale. Commit a translation with its English change, or after it.
- Tone: clean, professional, human, short sentences. For docs, blog, marketing and UI copy: no
  em dashes (use a colon, a period or parentheses); no "not X, but Y" or "X, never Y"
  constructions, state the positive fact once; no two-beat punchlines; cut what says nothing.
- Update `doc/` when behaviour or endpoints change.

## Shared skills

Edit skills in `.agents/skills/`, the single source (`.claude/skills/` holds symlinks). Skills:
`kanap-design-system`, `extract`, `translate`, `translate-docs`, `user-manual-maintainer`,
`technology-catalog-curation`.

## Security

- Never commit secrets. Use `.env` files (`backend/.env`, `frontend/.env`) and the `*.example` files.
- This repository is public. Planning notes, operations docs and agent-private files are gitignored
  (`planning/`, `doc/planning/`, `doc/operations/`, `CLAUDE.local.md`, ...). Keep it that way.
