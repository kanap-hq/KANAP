import { NotFoundException } from '@nestjs/common';
import { resolveBusinessContributorScopeForUser } from '../../auth/business-contributor-scope';
import { PermissionLevel } from '../../permissions/permissions.service';
import { AiExecutionContextWithManager } from '../ai.types';
import { participantConditionForAiEntity, ParticipationScopedAiEntityType } from '../query/ai-query-scope.util';
import { aiImportAccess } from '../import/ai-import-access';
import type { AiPolicyService } from '../ai-policy.service';
import { taskRecordRight, type TaskRecord } from '../../tasks/record-tasks-access';

/**
 * The level each Plaid write needs: the level of the screen route that makes the same change
 * (lot D11). Every write needs `member` on its module, except the ones listed here, which the
 * screen opens to a contributor or reserves to an administrator. `ai-write-levels.spec.ts` holds
 * the table operation x family, compares it with the guards of the routes and breaks when a route
 * changes level.
 * - `update_business_record` on a project: `PATCH /portfolio/projects/:id` (contributor), within
 *   the fields the project page lets a contributor change (`CONTRIBUTOR_WRITABLE_FIELDS`).
 * - `update_entity_relations` on a project or a request: the Relations tab of both pages,
 *   `POST|DELETE /portfolio/{projects,requests}/:id/relations/:kind` (contributor).
 * - `change_incident_state` and `set_incident_confidentiality`: `POST /incidents/:id/reopen`,
 *   `/cancel` and `/confidentiality` (admin).
 */
const CONTRIBUTOR_WRITE_FAMILIES: Readonly<Record<string, readonly string[]>> = {
  create_business_record: ['incidents'],
  update_business_record: ['projects', 'incidents'],
  add_incident_note: ['incidents'],
  update_incident_links: ['incidents'],
  update_entity_relations: ['projects', 'requests'],
};

/**
 * The tools the screen reserves to an administrator, whatever the direction or the state of the
 * record. One level per tool keeps the tool list simple: a member or a contributor is not offered
 * it, and its approval is refused if the right went away in between.
 */
const ADMIN_WRITE_TOOLS: ReadonlySet<string> = new Set([
  'validate_roadmap',
  'change_incident_state',
  'set_incident_confidentiality',
]);

/**
 * The level each family of `delete_record` needs, as its delete route: tasks and contacts are
 * opened to their administrator only, a location to a member, a budget line to the budget
 * administrator (its bulk delete and its delete-check are reserved), a connection to an
 * infrastructure member, an interface to an applications administrator (the bulk delete the list
 * offers), a utility to an infrastructure administrator and a document to a Knowledge administrator (`DELETE /knowledge/:idOrRef`, with the
 * document's library write right checked by `KnowledgeService`). An unknown family keeps the
 * strictest level (admin), so a family added without its row is refused rather than opened.
 */
const DELETE_RECORD_FAMILIES: Readonly<Record<string, { resource: string; level: PermissionLevel }>> = {
  tasks: { resource: 'tasks', level: 'admin' },
  contacts: { resource: 'contacts', level: 'admin' },
  locations: { resource: 'locations', level: 'member' },
  budget_lines: { resource: 'budget', level: 'admin' },
  connections: { resource: 'infrastructure', level: 'member' },
  interfaces: { resource: 'applications', level: 'admin' },
  documents: { resource: 'knowledge', level: 'admin' },
  utilities: { resource: 'infrastructure', level: 'admin' },
};

/** The module a `delete_record` family belongs to, as the route of its screen. */
export function aiDeleteBusinessResource(family: unknown): string {
  return DELETE_RECORD_FAMILIES[String(family ?? '').trim()]?.resource ?? 'tasks';
}

/** The level a write tool needs on its module for one family (`entity_type`). */
export function aiWriteLevel(toolName: string, family: unknown): PermissionLevel {
  const normalized = String(family ?? '').trim();
  if (ADMIN_WRITE_TOOLS.has(toolName)) return 'admin';
  if (toolName === 'delete_record') return DELETE_RECORD_FAMILIES[normalized]?.level ?? 'admin';
  // The column mapping of an import needs what its import route needs; the family is the import.
  if (toolName === 'prepare_import_mapping') return aiImportAccess(normalized)?.level ?? 'admin';
  return CONTRIBUTOR_WRITE_FAMILIES[toolName]?.includes(normalized) ? 'contributor' : 'member';
}

/**
 * The fields a person who holds only `contributor` on the module may write, per tool and family.
 * The project page lets a contributor change the purpose only (its editor saves through
 * `PATCH /portfolio/projects/:id/integrated-documents/purpose`, contributor); the name, the
 * status and every other field of the page need `member` (`canManage`, ProjectWorkspacePage).
 * `PATCH /portfolio/projects/:id` itself accepts a contributor for every field: the stricter
 * rule of the page is kept until a product decision opens more (lot D11, brief: strictest level).
 */
export const CONTRIBUTOR_WRITABLE_FIELDS: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  create_business_record: {
    incidents: [
      'title', 'category', 'severity', 'status', 'started_at', 'detected_at', 'resolved_at', 'closed_at',
      'reporter_user_id', 'owner_user_id', 'description', 'source_ref', 'personal_data_affected',
      'authority_notification_required', 'confidential', 'authority_notified_at', 'notified_parties',
    ],
  },
  update_business_record: {
    projects: ['purpose'],
    // The incident screen's PATCH accepts every field of the family at contributor level
    // (`IncidentFieldsSchema`); the status rules and the confidentiality refusals are checked
    // before the preview by the family itself.
    incidents: [
      'title', 'category', 'severity', 'status', 'started_at', 'detected_at', 'resolved_at', 'closed_at',
      'reporter_user_id', 'owner_user_id', 'description', 'source_ref', 'personal_data_affected',
      'authority_notification_required', 'confidential', 'authority_notified_at', 'notified_parties',
    ],
  },
};

/**
 * What the Relations tab of a project or a request needs besides the module of the record, per
 * relation: the read of the linked family (`PROJECT_RELATION_READS`, `REQUEST_RELATION_READS`),
 * and the right to modify business processes for a process link (`assertProcessWrite`). The tab
 * shows no section of a family the person does not read, and the routes refuse its links.
 */
const RELATION_TARGET_REQUIREMENTS: Readonly<Record<string, Readonly<Record<string, { resource: string; level: PermissionLevel }>>>> = {
  projects: {
    applications: { resource: 'applications', level: 'reader' },
    assets: { resource: 'infrastructure', level: 'reader' },
    budget_lines: { resource: 'budget', level: 'reader' },
    business_processes: { resource: 'business_processes', level: 'member' },
  },
  requests: {
    applications: { resource: 'applications', level: 'reader' },
    assets: { resource: 'infrastructure', level: 'reader' },
    budget_lines: { resource: 'budget', level: 'reader' },
    business_processes: { resource: 'business_processes', level: 'member' },
  },
};

/** The rights a relation write needs on the linked family, as the Relations tab of the record. */
export function aiRelationTargetRequirement(
  toolName: string,
  family: unknown,
  relation: unknown,
): { resource: string; level: PermissionLevel } | null {
  // The relation as the relation writes read it (`getRelationConfig`).
  const key = String(relation ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (toolName === 'prepare_import_mapping') {
    // The application links import reads the applications it names, as its route does.
    const alsoReads = aiImportAccess(family)?.alsoReads;
    return alsoReads ? { resource: alsoReads, level: 'reader' } : null;
  }
  if (toolName === 'update_technology_links') {
    // A technology link to an application needs the application read, as the technology's
    // Applications tab does; the servers stay under the infrastructure write.
    return String(family ?? '').trim() === 'technologies' && key === 'applications'
      ? { resource: 'applications', level: 'reader' }
      : null;
  }
  if (toolName === 'update_technology_people') {
    // The support-contact picker reads the contacts list: naming a contact needs that read, as the
    // Operations tab's ContactSelect does. Owners are named from the users lookup, open to
    // infrastructure readers.
    return String(family ?? '').trim() === 'technologies' && key === 'support_contacts'
      ? { resource: 'contacts', level: 'reader' }
      : null;
  }
  if (toolName !== 'update_entity_relations') return null;
  return RELATION_TARGET_REQUIREMENTS[String(family ?? '').trim()]?.[key] ?? null;
}

/** The modules a contributor may change through Plaid, in plain words, for the refusals. */
export const CONTRIBUTOR_PLAIN_SCOPES: Readonly<Record<string, string>> = {
  incidents: 'incidents (their fields, their status up to closure, setting the confidentiality, the journal and the links)',
  portfolio_projects: 'projects (their purpose and their links to applications, assets, budget lines and business processes)',
  portfolio_requests: 'requests (their links to applications, assets, budget lines and business processes)',
};

/** A contributor family whose module is not a participation-scoped family (`WRITE_SCOPED_FAMILIES`). */
const CONTRIBUTOR_FAMILY_RESOURCES: Readonly<Record<string, string>> = {
  incidents: 'incidents',
};

/**
 * Every (module, level) a write tool may need, for the tools offered to the person: the modules
 * of the tool at `member`, and the modules of its contributor families at `contributor`.
 * `delete_record` names one family per resource, with the level of that family's delete route.
 * An administrator-only tool has one requirement per resource at `admin`, so a member or a
 * contributor is never offered it.
 */
export function aiWriteRequirements(
  toolName: string,
  resources: readonly string[],
): Array<{ resource: string; level: PermissionLevel }> {
  if (ADMIN_WRITE_TOOLS.has(toolName)) {
    return resources.map((resource) => ({ resource, level: 'admin' as PermissionLevel }));
  }
  if (toolName === 'prepare_import_mapping') {
    // Offered to anyone who prepares changes with Kad. The call still refuses a family the person
    // may not import, before the file is read, and names that right. `resources` is unused:
    // the import's own level stays on `aiWriteLevel`, checked when the tool is called.
    void resources;
    return [{ resource: 'ai_chat', level: 'member' }];
  }
  if (toolName === 'delete_record') {
    return resources.map((resource) => DELETE_RECORD_FAMILIES[resource]
      ? { resource: DELETE_RECORD_FAMILIES[resource].resource, level: DELETE_RECORD_FAMILIES[resource].level }
      : { resource, level: 'admin' as PermissionLevel });
  }
  const requirements = resources.map((resource) => ({ resource, level: 'member' as PermissionLevel }));
  for (const family of CONTRIBUTOR_WRITE_FAMILIES[toolName] ?? []) {
    const scoped = WRITE_SCOPED_FAMILIES[family as ParticipationScopedAiEntityType];
    if (scoped && resources.includes(scoped.resource)) {
      requirements.push({ resource: scoped.resource, level: 'contributor' });
      continue;
    }
    const resource = CONTRIBUTOR_FAMILY_RESOURCES[family];
    if (resource && resources.includes(resource)) {
      requirements.push({ resource, level: 'contributor' });
    }
  }
  return requirements;
}

/**
 * The families a Business Contributor writes in their participation scope only, as the screen
 * (`resolveForAccess` / `ensureTaskAccess`): the module of the scope and the table of the record.
 */
export const WRITE_SCOPED_FAMILIES: Readonly<Record<ParticipationScopedAiEntityType, { resource: string; table: string; label: string }>> = {
  applications: { resource: 'applications', table: 'applications', label: 'Application' },
  projects: { resource: 'portfolio_projects', table: 'portfolio_projects', label: 'Project' },
  requests: { resource: 'portfolio_requests', table: 'portfolio_requests', label: 'Request' },
  tasks: { resource: 'tasks', table: 'tasks', label: 'Task' },
};

/**
 * Refuses a write on a project, a request, an application or a task outside the person's
 * participation scope, as the screen refuses it (404, the record reads as missing). The scope is
 * the one of the screen route at `level`: a Business Contributor is limited unless another role
 * gives the module at that level (`resolveBusinessContributorScopeForUser`). Applications keep the
 * reader scope Plaid resolves them in (their screen route checks no scope). Checked at the preview
 * and again when it runs: a scope that changed in between refuses the run.
 */
export async function assertRecordInWriteScope(
  context: AiExecutionContextWithManager,
  family: unknown,
  recordId: string | null | undefined,
  level: PermissionLevel,
): Promise<void> {
  const normalized = String(family ?? '').trim() as ParticipationScopedAiEntityType;
  const scoped = WRITE_SCOPED_FAMILIES[normalized];
  if (!scoped || !recordId) return;
  const scope = await resolveBusinessContributorScopeForUser({
    manager: context.manager,
    userId: context.userId,
    tenantId: context.tenantId,
  }, scoped.resource, normalized === 'applications' ? 'reader' : level);
  if (!scope) return;
  const rows: unknown[] = await context.manager.query(
    `SELECT 1 FROM ${scoped.table} x
      WHERE x.tenant_id = $1 AND x.id = $2
        AND ${participantConditionForAiEntity(normalized, 'x', '$3')}
      LIMIT 1`,
    [context.tenantId, recordId, scope.userId],
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new NotFoundException(`${scoped.label} not found.`);
  }
}

/** The record a task is written on, as the assistant names it (`relation_type`) or as the task stores it. */
const TASK_TARGET_RECORDS: Record<string, TaskRecord> = {
  project: 'project', contract: 'contract', budget_line: 'spend_item', spend_item: 'spend_item', incident: 'incident',
};

/**
 * The right on the record a task is created on (`write`) or given to (`read`), the one of the
 * record's screen (`tasks/record-tasks-access.ts`). Asked before the record is searched, so that a
 * refusal names none, and again when the preview runs. Nothing for a task of no record.
 */
export async function assertTaskTargetRight(
  policy: Pick<AiPolicyService, 'assertBusinessPermission'>,
  context: AiExecutionContextWithManager,
  target: string | null | undefined,
  action: 'read' | 'write',
): Promise<void> {
  const record = target ? TASK_TARGET_RECORDS[target] : undefined;
  if (!record) return;
  const { resource, level } = taskRecordRight(record, action);
  await policy.assertBusinessPermission(context, resource, level, context.manager);
}
