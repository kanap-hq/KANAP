import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

/**
 * The projects of a deadline of the "End of support" report. Two sets, open projects only (neither
 * done nor cancelled):
 * - its projects, those a person attached to it (`end_of_support_projects`): they alone decide the
 *   state, "no project" or "ends too late";
 * - the other open projects linked to the item (its technology, application or asset) and, for a
 *   technology or an operating system, to the servers the row counts. They say nothing of the
 *   deadline: a link names no version and no reason. A project of an application the deadline only
 *   touches takes no part, nor one of an asset a piece of hardware carries.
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
};

/** An open project linked to the item or its servers, not attached to the deadline. */
export type OtherProject = DeadlineProject & {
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
 * `none`: no open project attached. `late`: one of them has a planned end after the deadline's date
 * (the end of extended support while it runs): the work is over when the last one ends. A date
 * already passed is never `late`; a project whose end is not planned makes nothing late.
 */
export function projectStateOf(row: { state: string; date: string }, projects: ReadonlyArray<Pick<DeadlineProject, 'planned_end'>>): ProjectState {
  if (projects.length === 0) return 'none';
  if (row.state === 'out_of_support') return 'linked';
  return projects.some((project) => project.planned_end !== null && project.planned_end > row.date) ? 'late' : 'linked';
}

/** What a deadline names, from its key: a technology version, an application, or one date of a piece of hardware. */
export type DeadlineTarget =
  | { kind: 'version'; id: string }
  | { kind: 'application'; id: string }
  | { kind: 'asset'; id: string; milestone: 'end_of_life' | 'support_contract' };

const KEY_RE = /^(?:(technology|operating_system|application)|hardware:(end_of_life|support_contract)):([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i;

/** The deadline a row's `key` names, or null. */
export function deadlineTargetOf(key: unknown): DeadlineTarget | null {
  const match = typeof key === 'string' ? KEY_RE.exec(key) : null;
  if (!match) return null;
  const id = match[3].toLowerCase();
  if (match[2]) return { kind: 'asset', id, milestone: match[2].toLowerCase() as 'end_of_life' | 'support_contract' };
  return { kind: match[1].toLowerCase() === 'application' ? 'application' : 'version', id };
}

/** A deadline as `end_of_support_projects` stores it, whatever type the row has (a version keeps its projects if its family changes). */
const targetKey = (target: DeadlineTarget) => (target.kind === 'asset' ? `asset:${target.milestone}:${target.id}` : `${target.kind}:${target.id}`);

type LinkedProject = DeadlineProject & { item_number: number };

const LINKS = {
  technology: { table: 'technology_projects', owner: 'technology_id' },
  application: { table: 'application_projects', owner: 'application_id' },
  asset: { table: 'asset_projects', owner: 'asset_id' },
} as const;

/** The columns of an open project, and the join that keeps the open ones. */
const PROJECT_COLUMNS = `p.id, p.name, p.item_number, 'PRJ-' || p.item_number AS reference, p.status, to_char(p.planned_end, 'YYYY-MM-DD') AS planned_end`;
const OPEN_PROJECT = `JOIN portfolio_projects p ON p.tenant_id = $1 AND p.id = l.project_id AND p.status NOT IN ('done', 'cancelled')`;

/** The open projects attached to each deadline, by `targetKey`. */
async function attachedProjects(mg: EntityManager, tenantId: string, targets: DeadlineTarget[]): Promise<Map<string, LinkedProject[]>> {
  const out = new Map<string, LinkedProject[]>();
  if (targets.length === 0) return out;
  const idsOf = (kind: DeadlineTarget['kind']) => Array.from(new Set(targets.filter((target) => target.kind === kind).map((target) => target.id)));
  const rows: Array<LinkedProject & { target: string }> = await mg.query(
    `SELECT CASE WHEN l.technology_version_id IS NOT NULL THEN 'version:' || l.technology_version_id
                 WHEN l.application_id IS NOT NULL THEN 'application:' || l.application_id
                 ELSE 'asset:' || l.asset_milestone || ':' || l.asset_id END AS target,
            ${PROJECT_COLUMNS}
       FROM end_of_support_projects l
       ${OPEN_PROJECT}
      WHERE l.tenant_id = $1
        AND (l.technology_version_id = ANY($2::uuid[]) OR l.application_id = ANY($3::uuid[]) OR l.asset_id = ANY($4::uuid[]))`,
    [tenantId, idsOf('version'), idsOf('application'), idsOf('asset')],
  );
  for (const { target, ...project } of rows) {
    if (!out.has(target)) out.set(target, []);
    out.get(target)!.push(project);
  }
  return out;
}

/** The open projects linked to each record of `ids`, in one query. */
async function openProjects(mg: EntityManager, tenantId: string, family: keyof typeof LINKS, ids: Array<string | null>): Promise<Map<string, LinkedProject[]>> {
  const out = new Map<string, LinkedProject[]>();
  const wanted = Array.from(new Set(ids.filter((id): id is string => !!id)));
  if (wanted.length === 0) return out;
  const { table, owner } = LINKS[family];
  const rows: Array<LinkedProject & { owner_id: string }> = await mg.query(
    `SELECT l.${owner} AS owner_id, ${PROJECT_COLUMNS}
       FROM ${table} l
       ${OPEN_PROJECT}
      WHERE l.tenant_id = $1 AND l.${owner} = ANY($2::uuid[])`,
    [tenantId, wanted],
  );
  for (const { owner_id, ...project } of rows) {
    if (!out.has(owner_id)) out.set(owner_id, []);
    out.get(owner_id)!.push(project);
  }
  return out;
}

/** The first planned end first, those without one last. */
const byPlannedEnd = (a: LinkedProject, b: LinkedProject) =>
  (a.planned_end ?? '9999').localeCompare(b.planned_end ?? '9999') || a.item_number - b.item_number;

/** The projects of each row, by its key: those attached to it, and the other open ones linked to its item or its servers. */
export async function deadlineProjectsOf(mg: EntityManager, tenantId: string, rows: ReadonlyArray<ProjectOwner>): Promise<Map<string, { projects: DeadlineProject[]; other_projects: OtherProject[] }>> {
  const onServers = (row: ProjectOwner) => row.type === 'technology' || row.type === 'operating_system';
  const familyOf = (row: ProjectOwner) => (onServers(row) ? 'technology' : row.type === 'application' ? 'application' : 'asset');
  const idsOf = (family: keyof typeof LINKS) => rows.filter((row) => familyOf(row) === family).map((row) => row.item_id);
  const targets = new Map(rows.map((row) => [row.key, deadlineTargetOf(row.key)!]));
  const attached = await attachedProjects(mg, tenantId, Array.from(targets.values()));
  const links = {
    technology: await openProjects(mg, tenantId, 'technology', idsOf('technology')),
    application: await openProjects(mg, tenantId, 'application', idsOf('application')),
    asset: await openProjects(mg, tenantId, 'asset', [
      ...idsOf('asset'),
      ...rows.filter(onServers).flatMap((row) => row.servers.map((server) => server.id)),
    ]),
  };
  const shown = ({ item_number: _number, ...project }: LinkedProject): DeadlineProject => project;
  return new Map(rows.map((row) => {
    const own = attached.get(targetKey(targets.get(row.key)!)) ?? [];
    const ownIds = new Set(own.map((project) => project.id));
    const found = new Map<string, { project: LinkedProject; servers: number | null }>();
    for (const project of (row.item_id && links[familyOf(row)].get(row.item_id)) || []) found.set(project.id, { project, servers: null });
    for (const server of onServers(row) ? row.servers : []) {
      for (const project of links.asset.get(server.id) ?? []) {
        const known = found.get(project.id);
        if (!known) found.set(project.id, { project, servers: 1 });
        else if (known.servers !== null) known.servers += 1;
      }
    }
    return [row.key, {
      projects: [...own].sort(byPlannedEnd).map(shown),
      other_projects: Array.from(found.values())
        .filter(({ project }) => !ownIds.has(project.id))
        .sort((a, b) => byPlannedEnd(a.project, b.project))
        .map(({ project, servers }) => ({ ...shown(project), server_count: servers })),
    }];
  }));
}
