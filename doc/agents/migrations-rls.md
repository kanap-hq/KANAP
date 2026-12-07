# Migrations, RLS and data access

Read this page before you write a migration, raw SQL, a row level security policy, a new
tenant-scoped table, or a function that maintains derived data. Then read `doc/architecture.md`
(sections "Multitenancy", "Request DB Context", "Current Coverage (RLS + tenant_id)", "RLS
Starter Pattern") and `doc/adr/0002-multitenancy-storage.md`. The rules of every query (a
`tenant_id` predicate everywhere, batches by entity ids) stay in `AGENTS.md`, "Multi-tenant
safety".

## Coverage and inspection

- The authoritative coverage list is the database:
  `SELECT relname, relforcerowsecurity FROM pg_class WHERE relrowsecurity ORDER BY 1`.
- In psql, `count(*)` on a FORCE RLS table returns 0 without `app.current_tenant`, even for the
  owner. Count per tenant (a `DO` block looping over tenants with `set_config`).
- Checks on tenant policies filter on the policies `TO PUBLIC` (`polroles = '{0}'`): the
  data-access policies target `kanap_data_limited` and sit on the same tables.

## Writing a migration

- Migrations run with **no** `app.current_tenant`. `FORCE ROW LEVEL SECURITY` also applies to the
  table owner, so a backfill must disable RLS around itself or it silently touches 0 rows
  (precedent: `1824000000000-audit-log-viewer-metadata-indexes.ts`).
- A migration file exports nothing but its migration class: TypeORM instantiates every export.
- Migrations are idempotent and self-healing: they may run on databases nobody can inspect. A
  migration that adds a constraint first repairs the rows that would violate it, deterministically
  (for example keep the earliest row by `created_at, id`), in its own transaction with RLS disabled
  around the repair. It is rerun-safe and logs the repaired counts. A spec runs it against a
  seeded dirty database (precedent: `1854160000000-link-and-reference-keys.ts`).
- A migration succeeds on its own on imperfect data: a release needs no manual step on any
  installation. A foreign key on rows naming a missing object: delete link rows, set a nullable
  column to NULL, and add the key `NOT VALID` on a NOT NULL column, validated once it is clean;
  log the counts (`backend/src/common/migration-reference-keys.ts`).
- A migration that drops tables or columns nothing uses any more counts what it deletes in its
  log and refuses `down()`: a backup precedes the upgrade (precedent:
  `1856470000000-drop-dormant-capex-tables.ts`). It never uses `CASCADE`, so an object it missed
  makes it fail.
- A new NOT NULL column or numbered reference (`item_number`) breaks raw seed inserts: update
  `backend/scripts/rls-self-test.ts` and `backend/src/ai/__tests__/ai-phase1.integration.spec.ts`.

## Updated-at triggers

- A migration that adds, drops or retypes a column of a table of
  `backend/src/common/updated-at.inventory.ts` calls `syncUpdatedAtTrigger`
  (`backend/src/common/updated-at-trigger.ts`) for that table, after `dropUpdatedAtTriggers` for a
  drop or a new type: the trigger's `WHEN` names the columns it compares.
- Faced with "cannot drop column ... because other objects depend on it", do not follow the
  `CASCADE` hint: it drops the trigger.
- A migration that places the date trigger of a table new to the inventory goes into `LATER` in
  `backend/src/common/__tests__/updated-at.migration.integration.spec.ts`, which says so otherwise.
- The entities never write `updated_at` (`update: false`); a record dated on purpose (a child row
  changed) goes through `touchUpdatedAt`, after the save.

## Budget line analytics

A migration that writes a budget line's analytics values (`*_item_analytics_values`) fires
triggers that read the lines and write `search_index` (`1853940000000`): run it per tenant with
`app.current_tenant` set. Updates of the values or dimensions themselves do not fire them.

## New tenant-scoped tables

A new tenant-scoped table is registered in `backend/src/common/tenant-isolation.inventory.ts` and
`backend/src/admin/tenants/tenant-purge.inventory.ts` (CI fails otherwise), with a policy named
`<table>_tenant_isolation` (USING and WITH CHECK). The tenant reset purges it automatically; it
goes into `TENANT_RESET_KEEP_TABLES` (`backend/src/admin/tenants/tenant-reset.inventory.ts`), with
a reason, only if a reset must keep it. A migration cannot INSERT into a table it has just put
under FORCE RLS: seed first, enable RLS after.

## Data-scoped access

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
- A data-access policy reads the mode through a subquery tested `IS NOT NULL`
  (`(SELECT 1 WHERE current_setting('app.da_mode', true) = 'limited') IS NOT NULL`): an equality
  is estimated at 0.5 % of the rows on every scoped table and turns the plans into nested loops.

## SECURITY DEFINER

A function that maintains data derived from a scoped table (totals, search index) is
`SECURITY DEFINER`, with `search_path` pinned. A later `CREATE OR REPLACE` of it resets it to
`SECURITY INVOKER`: repeat `SECURITY DEFINER` in the new definition. The inventory spec catches
the reset.
