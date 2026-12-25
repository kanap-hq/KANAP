import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

/**
 * The open projects of a deadline of the "End of support" report (lot FS of 26.12.5): those linked to
 * the item itself (its technology, application or asset) and, for a technology or an operating
 * system, those linked to the servers the row counts. A project of an application the deadline only
 * touches takes no part, nor one of an asset a piece of hardware carries. Open: neither done nor
 * cancelled. A link to a technology names no version: the report shows the project, it never says the
 * deadline is dealt with.
 *
 * One query per family of link, on a batch of ids, never one per row.
 */

export const PROJECT_STATES = ['none', 'late', 'linked'] as const;
export type ProjectState = (typeof PROJECT_STATES)[number];
/** The states the `project` filter takes: those that call for something. */
export const PROJECT_FILTER_STATES = ['none', 'late'] as const;

export type DeadlineProject = {
  id: string;
  name: string;
  reference: string;
  status: string;
  /** YYYY-MM-DD */
  planned_end: string | null;
  /** How many of the row's servers it is linked to, when it comes from them only; null when it is linked to the item itself. */
  server_count: number | null;
};

type ProjectOwner = {
  key: string;
  type: 'technology' | 'operating_system' | 'application' | 'hardware';
  item_id: string | null;
  servers: Array<{ id: string }>;
};

/** `project`: `none`, `late`, or both comma separated; nothing: every deadline. Refused to a caller who does not read every project. */
export function projectStatesOf(value: unknown, projectsVisible: boolean): ProjectState[] {
  if (value === undefined || value === null || value === '') return [];
  if (typeof value !== 'string') throw new BadRequestException('project must be given once.');
  if (!projectsVisible) throw new BadRequestException('project needs the right to read every project.');
  const states = value.split(',').map((part) => part.trim());
  if (states.some((state) => !(PROJECT_FILTER_STATES as readonly string[]).includes(state))) {
    throw new BadRequestException(`project must be one of ${PROJECT_FILTER_STATES.join(', ')}.`);
  }
  if (new Set(states).size !== states.length) throw new BadRequestException('project names a value twice.');
  return states as ProjectState[];
}

/**
 * `none`: no open project. `late`: every open project has a planned end, after the deadline's date
 * (the end of extended support while it runs). A date already passed is never `late`, nor a deadline
 * with a project whose end is not planned.
 */
export function projectStateOf(row: { state: string; date: string }, projects: ReadonlyArray<Pick<DeadlineProject, 'planned_end'>>): ProjectState {
  if (projects.length === 0) return 'none';
  if (row.state === 'out_of_support') return 'linked';
  return projects.every((project) => project.planned_end !== null && project.planned_end > row.date) ? 'late' : 'linked';
}

type LinkedProject = Omit<DeadlineProject, 'server_count'> & { item_number: number };

const LINKS = {
  technology: { table: 'technology_projects', owner: 'technology_id' },
  application: { table: 'application_projects', owner: 'application_id' },
  asset: { table: 'asset_projects', owner: 'asset_id' },
} as const;

/** The open projects linked to each record of `ids`, in one query. */
async function openProjects(mg: EntityManager, tenantId: string, family: keyof typeof LINKS, ids: Array<string | null>): Promise<Map<string, LinkedProject[]>> {
  const out = new Map<string, LinkedProject[]>();
  const wanted = Array.from(new Set(ids.filter((id): id is string => !!id)));
  if (wanted.length === 0) return out;
  const { table, owner } = LINKS[family];
  const rows: Array<LinkedProject & { owner_id: string }> = await mg.query(
    `SELECT l.${owner} AS owner_id, p.id, p.name, p.item_number, 'PRJ-' || p.item_number AS reference, p.status,
            to_char(p.planned_end, 'YYYY-MM-DD') AS planned_end
       FROM ${table} l
       JOIN portfolio_projects p ON p.tenant_id = $1 AND p.id = l.project_id AND p.status NOT IN ('done', 'cancelled')
      WHERE l.tenant_id = $1 AND l.${owner} = ANY($2::uuid[])`,
    [tenantId, wanted],
  );
  for (const { owner_id, ...project } of rows) {
    if (!out.has(owner_id)) out.set(owner_id, []);
    out.get(owner_id)!.push(project);
  }
  return out;
}

/** The open projects of each row, by its key: the first planned end first, those without one last. */
export async function deadlineProjectsOf(mg: EntityManager, tenantId: string, rows: ReadonlyArray<ProjectOwner>): Promise<Map<string, DeadlineProject[]>> {
  const onServers = (row: ProjectOwner) => row.type === 'technology' || row.type === 'operating_system';
  const familyOf = (row: ProjectOwner) => (onServers(row) ? 'technology' : row.type === 'application' ? 'application' : 'asset');
  const idsOf = (family: keyof typeof LINKS) => rows.filter((row) => familyOf(row) === family).map((row) => row.item_id);
  const links = {
    technology: await openProjects(mg, tenantId, 'technology', idsOf('technology')),
    application: await openProjects(mg, tenantId, 'application', idsOf('application')),
    asset: await openProjects(mg, tenantId, 'asset', [
      ...idsOf('asset'),
      ...rows.filter(onServers).flatMap((row) => row.servers.map((server) => server.id)),
    ]),
  };
  return new Map(rows.map((row) => {
    const found = new Map<string, { project: LinkedProject; servers: number | null }>();
    for (const project of (row.item_id && links[familyOf(row)].get(row.item_id)) || []) found.set(project.id, { project, servers: null });
    for (const server of onServers(row) ? row.servers : []) {
      for (const project of links.asset.get(server.id) ?? []) {
        const known = found.get(project.id);
        if (!known) found.set(project.id, { project, servers: 1 });
        else if (known.servers !== null) known.servers += 1;
      }
    }
    const projects = Array.from(found.values())
      .sort((a, b) => (a.project.planned_end ?? '9999').localeCompare(b.project.planned_end ?? '9999') || a.project.item_number - b.project.item_number)
      .map(({ project: { item_number: _number, ...project }, servers }) => ({ ...project, server_count: servers }));
    return [row.key, projects];
  }));
}
