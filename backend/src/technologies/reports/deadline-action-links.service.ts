import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditService, type AuditSourceOptions } from '../../audit/audit.service';
import { applicationParticipantCondition, type ParticipationAccessScope } from '../../auth/business-contributor-scope';
import { moduleRightRequired, outsideParticipation } from '../../auth/module-right-required';
import { setOwnedLink, type OwnedRelationKind, type OwnedRelationLink } from '../../common/relations/owned-link';
import { parseTargetId } from '../../common/relations/relation-target';
import { taskIncidentVisibilitySql } from '../../incidents/incident-visibility';
import { assertTaskModifiable } from '../../tasks/task-data-access';
import { ACTION_RECORDS, ACTION_TYPES, deadlineAuditValue, deadlineTargetOf, type ActionReach, type ActionType, type DeadlineTarget } from './deadline-actions';

export type DeadlineActionOpts = {
  manager: EntityManager;
  tenantId: string;
  userId: string | null;
  /** The families the caller reads whole: they attach and detach those only. */
  reach: ActionReach;
  /** The caller edits the technologies and the assets, the applications. */
  writes: { infrastructure: boolean; applications: boolean };
  /** A Business Contributor edits only the applications they take part in. */
  applicationScope?: ParticipationAccessScope | null;
  /** Where the change comes from, when it is not the screen (the assistant). */
  audit?: AuditSourceOptions;
};

const DEADLINE_NOT_FOUND = 'Deadline not found.';
const NOT_FOUND: Record<ActionType, string> = {
  project: 'One or more projects were not found.',
  request: 'One or more requests were not found.',
  task: 'One or more tasks were not found.',
};
/** The module of each family: its read is asked to attach and to detach. */
export const ACTION_MODULES = { project: 'portfolio_projects', request: 'portfolio_requests', task: 'tasks' } as const;

/** The columns of `end_of_support_actions` that name each kind of deadline, and the table of its record. */
export const DEADLINE_COLUMNS = { version: 'technology_version_id', application: 'application_id', asset: 'asset_id' } as const;
const ITEMS = { version: 'technologies', application: 'applications', asset: 'assets' } as const;

/**
 * The link an attachment also makes with the item, so that both pages show each other: posted from
 * the record that owns it, the item for a project, the request or the task for theirs. A request and
 * a task name no technology.
 */
type ItemLink = { from: 'item' | 'action'; kind: OwnedRelationKind; link: Omit<OwnedRelationLink, 'notFound'> };
const ITEM_LINKS: Record<ActionType, Partial<Record<DeadlineTarget['kind'], ItemLink>>> = {
  project: {
    version: { from: 'item', kind: 'projects', link: { table: 'technology_projects', ownerColumn: 'technology_id', targetColumn: 'project_id' } },
    application: { from: 'item', kind: 'projects', link: { table: 'application_projects', ownerColumn: 'application_id', targetColumn: 'project_id' } },
    asset: { from: 'item', kind: 'projects', link: { table: 'asset_projects', ownerColumn: 'asset_id', targetColumn: 'project_id' } },
  },
  request: {
    application: { from: 'action', kind: 'applications', link: { table: 'portfolio_request_applications', ownerColumn: 'request_id', targetColumn: 'application_id' } },
    asset: { from: 'action', kind: 'assets', link: { table: 'portfolio_request_assets', ownerColumn: 'request_id', targetColumn: 'asset_id' } },
  },
  task: {
    application: { from: 'action', kind: 'applications', link: { table: 'task_applications', ownerColumn: 'task_id', targetColumn: 'application_id' } },
    asset: { from: 'action', kind: 'assets', link: { table: 'task_assets', ownerColumn: 'task_id', targetColumn: 'asset_id' } },
  },
};

/** The family an address or a body names, or 400. */
export function actionTypeOf(value: unknown): ActionType {
  if (!(ACTION_TYPES as readonly unknown[]).includes(value)) throw new BadRequestException(`type must be one of ${ACTION_TYPES.join(', ')}.`);
  return value as ActionType;
}

/**
 * Attaches a project, a request or a task to a deadline of the "End of support" report, or detaches
 * it. A deadline takes several of them, each of them several deadlines.
 *
 * Attaching also links the record to the item (`ITEM_LINKS`); detaching leaves that link, which may
 * be there for another reason. It takes the right that edits the item, and the read of the whole
 * family. The change is one audit row, read in the history of the item (`record_id`) and of the
 * record attached (its parent).
 */
@Injectable()
export class DeadlineActionLinksService {
  constructor(private readonly audit: AuditService) {}

  async set(key: string, action: { type: ActionType; id: string }, add: boolean, opts: DeadlineActionOpts): Promise<{ ok: true; changed: boolean }> {
    const target = deadlineTargetOf(key);
    if (!target) throw new BadRequestException('Unknown deadline.');
    const { type } = action;
    const resource = target.kind === 'application' ? 'applications' : 'infrastructure';
    if (!opts.writes[resource]) throw moduleRightRequired(resource, 'member');
    if (!opts.reach.reads[type]) throw moduleRightRequired(ACTION_MODULES[type], 'reader', `Attaching a ${type} needs the right to read every ${type}.`);
    const id = parseTargetId(action.id);
    const { manager: mg, tenantId } = opts;
    const item = await this.itemOf(mg, tenantId, target);
    if (target.kind === 'application' && opts.applicationScope) await this.assertTakesPart(mg, tenantId, target.id, opts.applicationScope);
    const audit = { log: (entry: Parameters<AuditService['log']>[0], to: { manager: EntityManager }) => this.audit.log({ ...entry, ...opts.audit }, to) };
    const record = ACTION_RECORDS[type];

    if (add) {
      const params: unknown[] = [tenantId, id];
      const visible = type === 'task' ? taskIncidentVisibilitySql('r', opts.reach.viewer, params) : '';
      const [known]: Array<{ open: boolean }> = await mg.query(
        `SELECT ${record.open} AS open FROM ${record.table} r WHERE r.tenant_id = $1 AND r.id = $2${visible}`, params);
      if (!known) throw new BadRequestException(NOT_FOUND[type]);
      if (!known.open) {
        throw new BadRequestException({ code: 'DEADLINE_ACTION_CLOSED', message: `A ${type} that is closed cannot be attached to a deadline.` });
      }
      const own = ITEM_LINKS[type][target.kind];
      if (own) {
        if (type === 'task') await assertTaskModifiable(mg, id);
        // Locks the record that owns the link, then links it unless it already is.
        const fromItem = own.from === 'item';
        await setOwnedLink({
          manager: mg,
          userId: opts.userId,
          kind: own.kind,
          targetId: fromItem ? id : item.id,
          add: true,
          allowed: true,
          loadOwner: async () => ({ id: fromItem ? item.id : id, tenantId }),
          owner: { table: fromItem ? ITEMS[target.kind] : record.table, idColumn: 'id' },
          ownerNotFound: fromItem ? DEADLINE_NOT_FOUND : NOT_FOUND[type],
          link: { ...own.link, notFound: fromItem ? NOT_FOUND[type] : DEADLINE_NOT_FOUND },
          audit,
          otherEnd: audit,
        });
      }
    }

    const milestone = target.kind === 'asset' ? target.milestone : null;
    const [{ n }]: Array<{ n: number }> = await mg.query(
      add
        ? `WITH c AS (INSERT INTO end_of_support_actions (tenant_id, ${record.column}, ${DEADLINE_COLUMNS[target.kind]}, asset_milestone)
                      VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING 1)
           SELECT count(*)::int AS n FROM c`
        : `WITH c AS (DELETE FROM end_of_support_actions
                       WHERE tenant_id = $1 AND ${record.column} = $2 AND ${DEADLINE_COLUMNS[target.kind]} = $3 AND asset_milestone IS NOT DISTINCT FROM $4 RETURNING 1)
           SELECT count(*)::int AS n FROM c`,
      [tenantId, id, target.id, milestone],
    );
    if (Number(n) === 0) return { ok: true, changed: false };
    const named = (kind: DeadlineTarget['kind']) => (target.kind === kind ? target.id : null);
    const written = deadlineAuditValue(type, id, {
      item_id: item.id, version: item.version, technology_version_id: named('version'), application_id: named('application'), asset_id: named('asset'), asset_milestone: milestone,
    });
    await audit.log({
      table: 'end_of_support_actions',
      recordId: item.id,
      action: add ? 'create' : 'delete',
      before: add ? null : written,
      after: add ? written : null,
      userId: opts.userId,
      parent: { table: record.table, id },
    }, { manager: mg });
    return { ok: true, changed: true };
  }

  private async assertTakesPart(mg: EntityManager, tenantId: string, applicationId: string, scope: ParticipationAccessScope): Promise<void> {
    const rows: unknown[] = await mg.query(
      `SELECT 1 FROM applications a WHERE a.tenant_id = $1 AND a.id = $2 AND ${applicationParticipantCondition('a', '$3')}`,
      [tenantId, applicationId, scope.userId],
    );
    if (rows.length === 0) throw outsideParticipation('applications', 'You do not take part in this application.');
  }

  /** The technology of a version, with its label; the application or the asset itself. 404 when it is gone. */
  private async itemOf(mg: EntityManager, tenantId: string, target: DeadlineTarget): Promise<{ id: string; version: string | null }> {
    const rows: Array<{ id: string; version: string | null }> = target.kind === 'version'
      ? await mg.query(`SELECT technology_id AS id, label AS version FROM technology_versions WHERE tenant_id = $1 AND id = $2`, [tenantId, target.id])
      : await mg.query(`SELECT id, NULL AS version FROM ${ITEMS[target.kind]} WHERE tenant_id = $1 AND id = $2`, [tenantId, target.id]);
    if (!rows[0]) throw new NotFoundException(DEADLINE_NOT_FOUND);
    return rows[0];
  }
}
