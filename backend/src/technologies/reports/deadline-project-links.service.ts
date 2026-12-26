import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditService, type AuditSourceOptions } from '../../audit/audit.service';
import { moduleRightRequired } from '../../auth/module-right-required';
import { setOwnedLink, type OwnedRelationLink } from '../../common/relations/owned-link';
import { parseTargetId } from '../../common/relations/relation-target';
import { deadlineTargetOf, type DeadlineTarget } from './deadline-projects';

export type DeadlineProjectOpts = {
  manager: EntityManager;
  tenantId: string;
  userId: string | null;
  /** The caller reads every project (a Business Contributor does not). */
  readsProjects: boolean;
  /** The caller edits the technologies and the assets, the applications. */
  writes: { infrastructure: boolean; applications: boolean };
  /** Where the change comes from, when it is not the screen (the assistant). */
  audit?: AuditSourceOptions;
};

const PROJECT_NOT_FOUND = 'One or more projects were not found.';
const DEADLINE_NOT_FOUND = 'Deadline not found.';

/** The record a deadline belongs to, and the link its Relations tab writes. */
const ITEMS = {
  version: { table: 'technologies', link: { table: 'technology_projects', ownerColumn: 'technology_id', targetColumn: 'project_id', notFound: PROJECT_NOT_FOUND } },
  application: { table: 'applications', link: { table: 'application_projects', ownerColumn: 'application_id', targetColumn: 'project_id', notFound: PROJECT_NOT_FOUND } },
  asset: { table: 'assets', link: { table: 'asset_projects', ownerColumn: 'asset_id', targetColumn: 'project_id', notFound: PROJECT_NOT_FOUND } },
} as const satisfies Record<DeadlineTarget['kind'], { table: string; link: OwnedRelationLink }>;

/** The column of `end_of_support_projects` that names each kind of deadline. */
const COLUMNS = { version: 'technology_version_id', application: 'application_id', asset: 'asset_id' } as const;

/**
 * Attaches a project to a deadline of the "End of support" report, or detaches it. A deadline takes
 * several projects, a project several deadlines.
 *
 * Attaching also links the project to the item as its Relations tab does (`setOwnedLink`), so that
 * both pages show each other; detaching leaves that link, which may be there for another reason.
 * It takes the right that edits the item, and the read of every project. The change is one audit row,
 * read in the history of the item (`record_id`) and of the project (its parent).
 */
@Injectable()
export class DeadlineProjectLinksService {
  constructor(private readonly audit: AuditService) {}

  async set(key: string, projectId: string, add: boolean, opts: DeadlineProjectOpts): Promise<{ ok: true; changed: boolean }> {
    const target = deadlineTargetOf(key);
    if (!target) throw new BadRequestException('Unknown deadline.');
    const resource = target.kind === 'application' ? 'applications' : 'infrastructure';
    if (!opts.writes[resource]) throw moduleRightRequired(resource, 'member');
    if (!opts.readsProjects) throw moduleRightRequired('portfolio_projects', 'reader', 'Attaching a project needs the right to read every project.');
    const project = parseTargetId(projectId);
    const { manager: mg, tenantId } = opts;
    const item = await this.itemOf(mg, tenantId, target);
    const audit = { log: (entry: Parameters<AuditService['log']>[0], to: { manager: EntityManager }) => this.audit.log({ ...entry, ...opts.audit }, to) };

    if (add) {
      const open: unknown[] = await mg.query(
        `SELECT 1 FROM portfolio_projects WHERE tenant_id = $1 AND id = $2 AND status NOT IN ('done', 'cancelled')`, [tenantId, project]);
      if (open.length === 0) {
        const known: unknown[] = await mg.query(`SELECT 1 FROM portfolio_projects WHERE tenant_id = $1 AND id = $2`, [tenantId, project]);
        throw new BadRequestException(known.length
          ? { code: 'DEADLINE_PROJECT_CLOSED', message: 'A project that is done or cancelled cannot be attached to a deadline.' }
          : PROJECT_NOT_FOUND);
      }
      // Locks the item, then links it to the project unless it already is.
      await setOwnedLink({
        manager: mg,
        userId: opts.userId,
        kind: 'projects',
        targetId: project,
        add: true,
        allowed: true,
        loadOwner: async () => ({ id: item.id, tenantId }),
        owner: { table: ITEMS[target.kind].table, idColumn: 'id' },
        ownerNotFound: DEADLINE_NOT_FOUND,
        link: ITEMS[target.kind].link,
        audit,
        otherEnd: audit,
      });
    }

    const milestone = target.kind === 'asset' ? target.milestone : null;
    const [{ n }]: Array<{ n: number }> = await mg.query(
      add
        ? `WITH c AS (INSERT INTO end_of_support_projects (tenant_id, project_id, ${COLUMNS[target.kind]}, asset_milestone)
                      VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING 1)
           SELECT count(*)::int AS n FROM c`
        : `WITH c AS (DELETE FROM end_of_support_projects
                       WHERE tenant_id = $1 AND project_id = $2 AND ${COLUMNS[target.kind]} = $3 AND asset_milestone IS NOT DISTINCT FROM $4 RETURNING 1)
           SELECT count(*)::int AS n FROM c`,
      [tenantId, project, target.id, milestone],
    );
    if (Number(n) === 0) return { ok: true, changed: false };
    const written = {
      project_id: project,
      ...(target.kind === 'version' ? { technology_id: item.id, technology_version_id: target.id, version: item.version } : { [COLUMNS[target.kind]]: item.id }),
      ...(milestone ? { asset_milestone: milestone } : {}),
    };
    await audit.log({
      table: 'end_of_support_projects',
      recordId: item.id,
      action: add ? 'create' : 'delete',
      before: add ? null : written,
      after: add ? written : null,
      userId: opts.userId,
      parent: { table: 'portfolio_projects', id: project },
    }, { manager: mg });
    return { ok: true, changed: true };
  }

  /** The technology of a version, with its label; the application or the asset itself. 404 when it is gone. */
  private async itemOf(mg: EntityManager, tenantId: string, target: DeadlineTarget): Promise<{ id: string; version: string | null }> {
    const rows: Array<{ id: string; version: string | null }> = target.kind === 'version'
      ? await mg.query(`SELECT technology_id AS id, label AS version FROM technology_versions WHERE tenant_id = $1 AND id = $2`, [tenantId, target.id])
      : await mg.query(`SELECT id, NULL AS version FROM ${ITEMS[target.kind].table} WHERE tenant_id = $1 AND id = $2`, [tenantId, target.id]);
    if (!rows[0]) throw new NotFoundException(DEADLINE_NOT_FOUND);
    return rows[0];
  }
}
