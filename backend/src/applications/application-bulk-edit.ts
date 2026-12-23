import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { applicationParticipantCondition, type ParticipationAccessScope } from '../auth/business-contributor-scope';
import { codedErrorOf, lockTenantCompanies } from './application-rules';
import { lockApplicationsForRemoval } from './application-company-removal';
import {
  BULK_MAX_ROWS,
  BULK_REFUSAL_NOT_FOUND,
  BulkEditField,
  BulkEditList,
  BulkEditOptions,
  BulkEditResult,
  bulkTooMany,
  parseBulkChanges,
  parseBulkConfirmation,
  parseBulkSelection,
  runBulkEdit,
} from '../common/bulk-edit/bulk-edit';

/**
 * "Change the selection" of the applications list (lot F2 of 26.11.8): one change on many
 * applications, each through the update of one application, in the request's transaction: the
 * PATCH's (`ApplicationsCrudService.update`) for the category, the lifecycle and the business and
 * cyber criticality, the owners' replacement of the application page (`ApplicationsOwnersService.bulkReplaceOwners`) for
 * the business and IT owners. Every rule of those updates holds for each application: the
 * categories, the lifecycle states and the classification catalog of the tenant, the classification
 * revision a new criticality raises, the audit row (the application's history) and the search index their
 * triggers maintain. The contract is the common one (`common/bulk-edit/bulk-edit.ts`).
 *
 * The fields: business owners, IT owners (a list of people that replaces the application's, as
 * the page saves it; empty, the role has nobody), companies (a list of companies that replaces the
 * application's, through the writer of the audience, `ApplicationsOwnersService.bulkReplaceCompanies`:
 * the departments of the companies removed go with them, those of the companies kept stay, and the
 * whole group stays only when every company stays; never empty, an application is used by one company
 * at least), category (one of the tenant's categories still
 * offered, never empty, as on the page; decision D15 of 26.11.9), lifecycle (one of the tenant's
 * states, never empty, as on the page), business criticality and cyber criticality (one of the
 * tenant's levels still offered, or empty).
 *
 * The rows: the chosen applications, or every application of the list's filters, quick search and
 * scope (`ApplicationsListService.listIds`, the list's own query), less those unticked. A Business
 * Contributor reaches only the applications they own, as the list shows them: a chosen application
 * outside them and an id that names nothing are both counted `not_found`, so the count says nothing
 * of the others. An application that already holds the value is `unchanged`, without a write.
 *
 * A refusal of the writer of the audience for one application (a company disabled that it does not
 * hold, gone since the count) is counted for it under the writer's code, in lower case without its
 * `APPLICATION_` prefix (`company_inactive`), and leaves it as it was; the others are written. Any
 * refusal that writer adds is reported the same way. A company whose removal takes something with it
 * (its interfaces, deployments or bindings, `application-company-removal.ts`) is never removed here: the change in bulk never
 * runs that thread, the application is refused (`company_removal_has_effects`) and its page does it.
 */

/** The codes of a refused application, which the screen and Kad word. */
export const APPLICATION_BULK_REFUSALS = [BULK_REFUSAL_NOT_FOUND, 'company_inactive', 'company_not_found', 'company_removal_has_effects'] as const;

/** The refusal code of the writer of the audience's coded error (`APPLICATION_COMPANY_INACTIVE` → `company_inactive`), else null. */
export function audienceRefusalCode(error: unknown): string | null {
  const code = codedErrorOf(error).code;
  return code && code.startsWith('APPLICATION_') ? code.slice('APPLICATION_'.length).toLowerCase() : null;
}

const OWNER_FIELDS = { owners_business: 'business', owners_it: 'it' } as const;
type OwnerField = keyof typeof OWNER_FIELDS;
type OwnerType = (typeof OWNER_FIELDS)[OwnerField];
const COLUMN_FIELDS = ['category', 'lifecycle', 'criticality', 'cyber_criticality'] as const;
type ColumnField = (typeof COLUMN_FIELDS)[number];

/** The values of the enum fields, the tenant's (`ApplicationsCrudService.bulkEditValues`). */
export type ApplicationBulkValues = Record<ColumnField, string[]>;

/**
 * The fields, with the tenant's values: its categories still offered, its lifecycle states, its
 * business and cyber criticality levels still offered.
 */
export function applicationBulkFields(values: ApplicationBulkValues): BulkEditField[] {
  return [
    { name: 'owners_business', value: 'id_list', optional: true },
    { name: 'owners_it', value: 'id_list', optional: true },
    { name: 'companies', value: 'id_list', optional: false },
    { name: 'category', value: 'enum', values: values.category, optional: false },
    { name: 'lifecycle', value: 'enum', values: values.lifecycle, optional: false },
    { name: 'criticality', value: 'enum', values: values.criticality, optional: true },
    { name: 'cyber_criticality', value: 'enum', values: values.cyber_criticality, optional: true },
  ];
}

/** An application as the change reaches it: its values before the change (`changed_rows`, Kad's card). */
export type ApplicationBulkRow = {
  id: string;
  category: string;
  lifecycle: string;
  criticality: string | null;
  cyber_criticality: string | null;
  owners: Array<{ user_id: string; owner_type: OwnerType }>;
  /** Its companies (ids) and the whole group flag, read when the change names the companies. */
  companies: string[];
  all_companies: boolean;
};

export type ApplicationBulkDeps = {
  manager: EntityManager;
  tenantId: string;
  /** A Business Contributor's: the applications they own only. */
  accessScope?: ParticipationAccessScope;
  /** The values the enum fields accept, the tenant's (`ApplicationsCrudService.bulkEditValues`). */
  values: () => Promise<ApplicationBulkValues>;
  /** The ids of the list's filters, with the person's scope (`ApplicationsListService.listIds`). */
  listIds: (query: Record<string, unknown>) => Promise<{ ids: string[]; total: number }>;
  /** The update of one application (the PATCH's), on the request's manager. */
  update: (id: string, patch: Record<string, unknown>) => Promise<void>;
  /** The owners' replacement of one application (the page's), on the request's manager. */
  replaceOwners: (id: string, owners: Array<{ user_id: string; owner_type: OwnerType }>) => Promise<void>;
  /** The companies' replacement of one application, by the writer of the audience, on the request's manager. */
  replaceCompanies: (id: string, companyIds: string[]) => Promise<void>;
  /** Options of the common contract (Kad's card asks the ids of the applications that would change). */
  options?: BulkEditOptions;
};

const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join(',') === [...b].sort().join(',');

/**
 * The body of `POST /applications/bulk-update`: the selection (`ids`, or `all` with `filters` and
 * `exclude_ids`), `changes`, and `dry_run`, or the `as_of`, `expected_rows` and `fingerprint` of the
 * dry run.
 */
export async function bulkUpdateApplications(body: unknown, deps: ApplicationBulkDeps): Promise<BulkEditResult<ApplicationBulkRow>> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('A body is required.');
  const input = body as Record<string, unknown>;
  const selection = parseBulkSelection(input);
  const changes = parseBulkChanges(input.changes, applicationBulkFields(await deps.values()));
  const confirmation = parseBulkConfirmation(input, selection.all);
  const { manager, tenantId } = deps;
  const columns = COLUMN_FIELDS.filter((column) => column in changes);
  const ownerFields = (Object.keys(OWNER_FIELDS) as OwnerField[]).filter((field) => field in changes);
  const owners = (field: OwnerField) => (changes[field] as string[] | null) ?? [];
  const companies = 'companies' in changes ? ((changes.companies as string[] | null) ?? []) : null;

  const list: BulkEditList<ApplicationBulkRow> = {
    async reach(chosen, asOf) {
      let ids = chosen.ids;
      if (chosen.all) {
        const excluded = new Set(chosen.excluded);
        // The list's own query. The cap counts the applications left once the unticked ones are out,
        // as the budget lines do: the first ids past the cap plus the unticked ones are enough to
        // tell. Ids beyond them (the list caps its answer at 10,000) leave more than the cap anyway.
        const { __classificationExport: _internal, page: _page, sort: _sort, ...query } = chosen.filters;
        const found = await deps.listIds({ ...query, limit: String(BULK_MAX_ROWS + excluded.size + 1) });
        if (found.total > found.ids.length) throw bulkTooMany(found.total - excluded.size);
        ids = found.ids.filter((id) => !excluded.has(id.toLowerCase()));
        if (ids.length > BULK_MAX_ROWS) throw bulkTooMany(ids.length);
      }
      if (ids.length === 0) return [];
      // The lock order of the update of one application: the tenant's row (its catalog, its companies), then
      // the application. Without it, a change in bulk holding applications would wait for the
      // catalog an update of one of them holds. The catalog's mode (`lockClassificationCatalog`):
      // the tenant's other inserts do not wait for the change.
      if (columns.length > 0 || companies) await lockTenantCompanies(manager, tenantId);
      if (companies) await lockApplicationsForRemoval(manager, tenantId, ids);
      const params: unknown[] = [tenantId, ids];
      let where = '';
      if (deps.accessScope) {
        params.push(deps.accessScope.userId);
        where += ` AND ${applicationParticipantCondition('a', `$${params.length}`)}`;
      }
      if (asOf) {
        params.push(asOf);
        where += ` AND a.created_at <= $${params.length}::timestamptz`;
      }
      // In id order, held until the end of the request: the update of one application locks it the same way.
      const rows: Array<Omit<ApplicationBulkRow, 'owners' | 'companies'>> = await manager.query(
        `SELECT a.id::text AS id, a.category, a.lifecycle, a.criticality, a.cyber_criticality, a.all_companies
           FROM applications a
          WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[])${where}
          ORDER BY a.id
            FOR UPDATE OF a`,
        params,
      );
      const held = new Map<string, ApplicationBulkRow['owners']>();
      if (ownerFields.length > 0 && rows.length > 0) {
        const found: Array<{ application_id: string; user_id: string; owner_type: OwnerType }> = await manager.query(
          `SELECT application_id::text AS application_id, user_id::text AS user_id, owner_type
             FROM application_owners
            WHERE tenant_id = $1 AND application_id = ANY($2::uuid[])
            ORDER BY created_at, id`,
          [tenantId, rows.map((row) => row.id)],
        );
        for (const owner of found) {
          const list = held.get(owner.application_id) ?? [];
          list.push({ user_id: owner.user_id, owner_type: owner.owner_type });
          held.set(owner.application_id, list);
        }
      }
      const companiesHeld = new Map<string, string[]>();
      if (companies && rows.length > 0) {
        const found: Array<{ application_id: string; company_id: string }> = await manager.query(
          `SELECT application_id::text AS application_id, company_id::text AS company_id
             FROM application_companies
            WHERE tenant_id = $1 AND application_id = ANY($2::uuid[])
            ORDER BY created_at, id`,
          [tenantId, rows.map((row) => row.id)],
        );
        for (const link of found) companiesHeld.set(link.application_id, [...(companiesHeld.get(link.application_id) ?? []), link.company_id]);
      }
      return rows.map((row) => ({ ...row, owners: held.get(row.id) ?? [], companies: companiesHeld.get(row.id) ?? [] }));
    },

    async apply(app) {
      const patch: Record<string, unknown> = {};
      for (const column of columns) {
        if ((app[column] ?? null) !== changes[column]) patch[column] = changes[column];
      }
      const ownersChange = ownerFields.some((field) => !sameIds(
        app.owners.filter((owner) => owner.owner_type === OWNER_FIELDS[field]).map((owner) => owner.user_id),
        owners(field),
      ));
      // The whole group holds every company: the same list keeps it.
      const companiesChange = companies !== null && !sameIds(app.companies, companies);
      if (Object.keys(patch).length === 0 && !ownersChange && !companiesChange) return 'unchanged';
      if (Object.keys(patch).length > 0) await deps.update(app.id, patch);
      if (ownersChange) {
        // The roles not in the change keep their people, as the page replaces one role.
        const changed = new Set(ownerFields.map((field) => OWNER_FIELDS[field]));
        await deps.replaceOwners(app.id, [
          ...app.owners.filter((owner) => !changed.has(owner.owner_type)),
          ...ownerFields.flatMap((field) => owners(field).map((user_id) => ({ user_id, owner_type: OWNER_FIELDS[field] }))),
        ]);
      }
      if (companiesChange) await deps.replaceCompanies(app.id, companies!);
      return 'changed';
    },

    refusal(error) {
      // Gone since it was reached: as an application that names nothing.
      if (error instanceof NotFoundException) return BULK_REFUSAL_NOT_FOUND;
      return error instanceof BadRequestException || error instanceof ConflictException ? audienceRefusalCode(error) : null;
    },
  };
  return runBulkEdit(manager, list, selection, confirmation, changes, deps.options);
}
