import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { taskIncidentVisibilitySql, type IncidentViewer } from '../../incidents/incident-visibility';

/**
 * What deals with a deadline of the "End of support" report: the projects, requests and tasks a
 * person attached to it (`end_of_support_actions`), followed to what they became, at each read:
 * - a project counts while it is open, until its planned end;
 * - a task counts while it is open, until its due date. Converted into a request, the request takes
 *   over; the request rejected, the task counts again if it is still open;
 * - a request counts from its creation, with the delivery date it asks for, until it is rejected.
 *   Converted, its projects take over, however the conversion was made.
 * They alone decide the state of the deadline. What is closed counts for nothing.
 *
 * Apart from them, the open projects and requests only linked to the item (its technology,
 * application or asset) and, for a technology or an operating system, to the servers the row counts.
 * They say nothing of the deadline: a link names no version and no reason. Those of an application
 * the deadline only touches take no part, nor those of an asset a piece of hardware carries.
 *
 * For a technology or an operating system, the servers of the row that nothing attached is linked to
 * (`uncovered_servers`): a request or a project converted from one brings its links with it.
 *
 * What the caller may not read is counted (`hidden_actions`), never named, and never becomes "none".
 *
 * One query per family, on a batch of ids, never one per row.
 */

export const ACTION_TYPES = ['project', 'request', 'task'] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

/**
 * `none`: nothing open deals with the deadline. `requested`: a request, not a project yet nor a
 * task. `late`: one of them ends after the deadline's date. `planned`: a project or a task, in time
 * as far as its dates say. `hidden`: only what the caller may not read.
 */
export const ACTION_STATES = ['none', 'requested', 'late', 'planned', 'hidden'] as const;
export type ActionState = (typeof ACTION_STATES)[number];
/** What the `handling` filter takes: the states that call for something, and `uncovered`, a deadline dealt with that leaves servers out. */
export const ACTION_FILTER_STATES = ['none', 'requested', 'late', 'uncovered'] as const;
export type ActionFilter = (typeof ACTION_FILTER_STATES)[number];

export type DeadlineAction = {
  type: ActionType;
  id: string;
  name: string;
  /** PRJ-n, REQ-n or T-n. */
  reference: string;
  status: string;
  /** Planned end of a project, target delivery date of a request, due date of a task. YYYY-MM-DD */
  end: string | null;
  /** The request or the task attached to the deadline, when this one came out of it: null when it is attached itself. Its id and reference are null for a caller who may not read it. */
  source: { type: ActionType; id: string | null; reference: string | null } | null;
  /** How many of the row's servers it is linked to; null for an application or a piece of hardware, dealt with as a whole. */
  server_count: number | null;
};

/** An open project or request linked to the item or its servers, not attached to the deadline. */
export type OtherAction = Omit<DeadlineAction, 'source' | 'server_count'> & {
  /** How many of the row's servers it is linked to, when it comes from them only; null when it is linked to the item itself. */
  server_count: number | null;
};

/** The families the caller reads whole (a participation-limited person reads none whole), and who looks at the tasks of an incident. */
export type ActionReach = { reads: Record<ActionType, boolean>; viewer: IncidentViewer | null };

/** The report shows the actions to a caller who reads one family at least. */
export const readsSomeAction = (reach: ActionReach | null | undefined): reach is ActionReach => !!reach && ACTION_TYPES.some((type) => reach.reads[type]);

export type ServerRef = { id: string; name: string; reference: string | null };

type ActionOwner = {
  key: string;
  type: 'technology' | 'operating_system' | 'application' | 'hardware';
  item_id: string | null;
  servers: ReadonlyArray<ServerRef>;
};

/** `handling`: one of `ACTION_FILTER_STATES`, or several comma separated; nothing: every deadline. Refused to a caller who reads no family of actions. */
export function actionFiltersOf(value: unknown, actionsVisible: boolean): ActionFilter[] {
  if (value === undefined || value === null || value === '') return [];
  if (typeof value !== 'string') throw new BadRequestException('handling must be given once.');
  if (!actionsVisible) throw new BadRequestException('handling needs the right to read every project, request or task.');
  const states = value.split(',').map((part) => part.trim());
  if (states.some((state) => !(ACTION_FILTER_STATES as readonly string[]).includes(state))) {
    throw new BadRequestException(`handling must be one of ${ACTION_FILTER_STATES.join(', ')}.`);
  }
  if (new Set(states).size !== states.length) throw new BadRequestException('handling names a value twice.');
  return states as ActionFilter[];
}

/** Whether a deadline is one of those `filters` names; none named: every one. */
export function matchesActionFilters(row: { action_state: ActionState | null; uncovered_servers: ReadonlyArray<unknown> | null }, filters: readonly ActionFilter[]): boolean {
  return filters.length === 0 || filters.some((filter) => (filter === 'uncovered'
    ? row.action_state !== 'none' && (row.uncovered_servers?.length ?? 0) > 0
    : row.action_state === filter));
}

/**
 * The state of a deadline (`ACTION_STATES`). The last one to end decides: the work is over then. The
 * date is the deadline's (the end of extended support while it runs); one already passed is never
 * `late`, and what has no date makes nothing late.
 */
export function actionStateOf(row: { state: string; date: string }, actions: ReadonlyArray<Pick<DeadlineAction, 'type' | 'end'>>, hidden = 0): ActionState {
  if (row.state !== 'out_of_support' && actions.some(({ end }) => end !== null && end > row.date)) return 'late';
  if (actions.some(({ type }) => type !== 'request')) return 'planned';
  if (actions.length > 0) return 'requested';
  return hidden > 0 ? 'hidden' : 'none';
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

/** A deadline as `end_of_support_actions` stores it, whatever type the row has (a version keeps its actions if its family changes). */
const targetKey = (target: DeadlineTarget) => (target.kind === 'asset' ? `asset:${target.milestone}:${target.id}` : `${target.kind}:${target.id}`);

/**
 * How each family is read: its table (alias `r`), its name, its reference, its date, and when it is
 * open. A converted request and a rejected one are not.
 */
export const ACTION_RECORDS = {
  project: { table: 'portfolio_projects', column: 'project_id', name: 'r.name', prefix: 'PRJ-', end: 'r.planned_end', open: `r.status NOT IN ('done', 'cancelled')` },
  request: { table: 'portfolio_requests', column: 'request_id', name: 'r.name', prefix: 'REQ-', end: 'r.target_delivery_date', open: `r.status NOT IN ('rejected', 'converted')` },
  task: { table: 'tasks', column: 'task_id', name: 'r.title', prefix: 'T-', end: 'r.due_date', open: `r.status NOT IN ('done', 'cancelled')` },
} as const satisfies Record<ActionType, unknown>;

/** The columns of one of `ACTION_RECORDS`, alias `r`. */
export function actionColumns(type: ActionType): string {
  const { name, prefix, end, open } = ACTION_RECORDS[type];
  return `r.id, '${type}' AS type, ${name} AS name, r.item_number, '${prefix}' || r.item_number AS reference, r.status, to_char(${end}, 'YYYY-MM-DD') AS "end", ${open} AS open`;
}

type RecordRow = Omit<DeadlineAction, 'source' | 'server_count'> & { item_number: number; open: boolean };
type Found = Map<string, RecordRow & { readable: boolean }>;

const unique = (ids: ReadonlyArray<string | null>) => Array.from(new Set(ids.filter((id): id is string => !!id)));
const grouped = (rows: ReadonlyArray<{ from: string; to: string }>) => {
  const out = new Map<string, string[]>();
  for (const { from, to } of rows) out.set(from, [...(out.get(from) ?? []), to]);
  return out;
};

/** The records of one family, by id. A task of an incident the caller may not read is there, unreadable. */
async function recordsOf(mg: EntityManager, tenantId: string, type: ActionType, ids: string[], reach: ActionReach): Promise<Found> {
  if (ids.length === 0) return new Map();
  const params: unknown[] = [tenantId, ids];
  const visible = type === 'task' ? taskIncidentVisibilitySql('r', reach.viewer, params) : '';
  const rows: Array<RecordRow & { visible: boolean }> = await mg.query(
    `SELECT ${actionColumns(type)}, (TRUE${visible}) AS visible FROM ${ACTION_RECORDS[type].table} r WHERE r.tenant_id = $1 AND r.id = ANY($2::uuid[])`, params);
  return new Map(rows.map(({ visible: seen, ...row }) => [row.id, { ...row, readable: seen && reach.reads[type] }]));
}

type Attached = {
  actions: Array<Omit<DeadlineAction, 'server_count'>>;
  hidden: number;
  /** Every one of them, read or not (`type:id`); null when one is kept from this caller altogether: its links are too. */
  all: Array<{ type: ActionType; id: string }> | null;
};

/** What deals with each deadline, by `targetKey`: the records attached to it, followed to what they became. */
async function attachedActions(mg: EntityManager, tenantId: string, targets: DeadlineTarget[], reach: ActionReach): Promise<Map<string, Attached>> {
  if (targets.length === 0) return new Map();
  const idsOf = (kind: DeadlineTarget['kind']) => unique(targets.filter((target) => target.kind === kind).map((target) => target.id));
  const links: Array<{ target: string; project_id: string | null; request_id: string | null; task_id: string | null }> = await mg.query(
    `SELECT CASE WHEN l.technology_version_id IS NOT NULL THEN 'version:' || l.technology_version_id
                 WHEN l.application_id IS NOT NULL THEN 'application:' || l.application_id
                 ELSE 'asset:' || l.asset_milestone || ':' || l.asset_id END AS target,
            l.project_id, l.request_id, l.task_id
       FROM end_of_support_actions l
      WHERE l.tenant_id = $1
        AND (l.technology_version_id = ANY($2::uuid[]) OR l.application_id = ANY($3::uuid[]) OR l.asset_id = ANY($4::uuid[]))`,
    [tenantId, idsOf('version'), idsOf('application'), idsOf('asset')],
  );
  if (links.length === 0) return new Map();

  const taskIds = unique(links.map((link) => link.task_id));
  const requestsOfTask = grouped(taskIds.length === 0 ? [] : await mg.query(
    `SELECT origin_task_id AS "from", id AS "to" FROM portfolio_requests WHERE tenant_id = $1 AND origin_task_id = ANY($2::uuid[])`, [tenantId, taskIds]));
  const requestIds = unique([...links.map((link) => link.request_id), ...Array.from(requestsOfTask.values()).flat()]);
  const projectsOfRequest = grouped(requestIds.length === 0 ? [] : await mg.query(
    `SELECT request_id AS "from", project_id AS "to" FROM portfolio_request_projects WHERE tenant_id = $1 AND request_id = ANY($2::uuid[])`, [tenantId, requestIds]));
  const found: Record<ActionType, Found> = {
    task: await recordsOf(mg, tenantId, 'task', taskIds, reach),
    request: await recordsOf(mg, tenantId, 'request', requestIds, reach),
    project: await recordsOf(mg, tenantId, 'project', unique([...links.map((link) => link.project_id), ...Array.from(projectsOfRequest.values()).flat()]), reach),
  };

  type Resolved = { type: ActionType; id: string; source: { type: ActionType; id: string } | null };
  const follow = ({ type, id, source }: Resolved): Resolved[] => {
    const next = (to: ActionType, ids: string[]) => ids.flatMap((child) => follow({ type: to, id: child, source: source ?? { type, id } }));
    const live = type === 'task' ? (requestsOfTask.get(id) ?? []).filter((request) => found.request.get(request)?.status !== 'rejected') : [];
    if (live.length > 0) return next('request', live);
    if (type === 'request' && found.request.get(id)?.status === 'converted') return next('project', projectsOfRequest.get(id) ?? []);
    const record = found[type].get(id);
    // Attached and absent: a task row level security keeps from this caller. Whether it is open is not known.
    return record && !record.open ? [] : [{ type, id, source }];
  };

  const byTarget = new Map<string, Map<string, Resolved>>();
  for (const link of links) {
    const type: ActionType = link.project_id ? 'project' : link.request_id ? 'request' : 'task';
    if (!byTarget.has(link.target)) byTarget.set(link.target, new Map());
    const own = byTarget.get(link.target)!;
    for (const one of follow({ type, id: (link.project_id ?? link.request_id ?? link.task_id)!, source: null })) {
      // Attached itself and come out of a request too: shown once, as attached.
      const known = own.get(`${one.type}:${one.id}`);
      if (!known || (known.source && !one.source)) own.set(`${one.type}:${one.id}`, one);
    }
  }
  const sourceOf = (source: Resolved['source']): DeadlineAction['source'] => {
    if (!source) return null;
    const record = found[source.type].get(source.id);
    return record?.readable ? { type: source.type, id: record.id, reference: record.reference } : { type: source.type, id: null, reference: null };
  };
  return new Map(Array.from(byTarget, ([target, own]) => {
    const all = Array.from(own.values());
    const readable = all.flatMap((one) => {
      const record = found[one.type].get(one.id);
      return record?.readable ? [{ record, source: sourceOf(one.source) }] : [];
    });
    return [target, {
      actions: readable.sort((a, b) => byEnd(a.record, b.record)).map(({ record, source }) => ({ ...shown(record), source })),
      hidden: all.length - readable.length,
      all: all.every((one) => found[one.type].has(one.id)) ? all : null,
    }];
  }));
}

/** The first end first, what has none last. */
const byEnd = (a: RecordRow, b: RecordRow) =>
  (a.end ?? '9999').localeCompare(b.end ?? '9999') || ACTION_TYPES.indexOf(a.type) - ACTION_TYPES.indexOf(b.type) || a.item_number - b.item_number;

const shown = ({ id, type, name, reference, status, end }: RecordRow): Omit<DeadlineAction, 'source' | 'server_count'> => ({ type, id, name, reference, status, end });

/** The links of each family to the item of a deadline. A request names no technology. */
const LINKS = {
  technology: { owner: 'technology_id', tables: [['project', 'technology_projects']] },
  application: { owner: 'application_id', tables: [['project', 'application_projects'], ['request', 'portfolio_request_applications']] },
  asset: { owner: 'asset_id', tables: [['project', 'asset_projects'], ['request', 'portfolio_request_assets']] },
} as const satisfies Record<string, { owner: string; tables: ReadonlyArray<readonly ['project' | 'request', string]> }>;

/** The open projects and requests linked to each record of `ids`, of the families the caller reads. */
async function linkedActions(mg: EntityManager, tenantId: string, family: keyof typeof LINKS, ids: Array<string | null>, reach: ActionReach): Promise<Map<string, RecordRow[]>> {
  const out = new Map<string, RecordRow[]>();
  const wanted = unique(ids);
  if (wanted.length === 0) return out;
  const { owner, tables } = LINKS[family];
  for (const [type, table] of tables) {
    if (!reach.reads[type]) continue;
    const record = ACTION_RECORDS[type];
    const rows: Array<RecordRow & { owner_id: string }> = await mg.query(
      `SELECT l.${owner} AS owner_id, ${actionColumns(type)}
         FROM ${table} l
         JOIN ${record.table} r ON r.tenant_id = $1 AND r.id = l.${record.column} AND ${record.open}
        WHERE l.tenant_id = $1 AND l.${owner} = ANY($2::uuid[])`,
      [tenantId, wanted],
    );
    for (const { owner_id, ...row } of rows) out.set(owner_id, [...(out.get(owner_id) ?? []), row]);
  }
  return out;
}

const ASSET_LINKS = { project: 'asset_projects', request: 'portfolio_request_assets', task: 'task_assets' } as const satisfies Record<ActionType, string>;

/** The servers each attached record is linked to, by `type:id`. */
async function serversOfActions(mg: EntityManager, tenantId: string, actions: ReadonlyArray<{ type: ActionType; id: string }>, serverIds: string[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  if (serverIds.length === 0) return out;
  for (const type of ACTION_TYPES) {
    const ids = unique(actions.filter((action) => action.type === type).map((action) => action.id));
    if (ids.length === 0) continue;
    const { column } = ACTION_RECORDS[type];
    const rows: Array<{ id: string; asset_id: string }> = await mg.query(
      `SELECT ${column} AS id, asset_id FROM ${ASSET_LINKS[type]} WHERE tenant_id = $1 AND ${column} = ANY($2::uuid[]) AND asset_id = ANY($3::uuid[])`, [tenantId, ids, serverIds]);
    for (const { id, asset_id } of rows) out.set(`${type}:${id}`, (out.get(`${type}:${id}`) ?? new Set()).add(asset_id));
  }
  return out;
}

export type DeadlineActions = {
  actions: DeadlineAction[];
  hidden_actions: number;
  other_actions: OtherAction[];
  /**
   * The row's servers that nothing attached is linked to, read or not: all of them when nothing is
   * attached. Null for an application or a piece of hardware, and when it cannot be known.
   */
  uncovered_servers: ServerRef[] | null;
};

/** What deals with each row, by its key, and the other open projects and requests linked to its item or its servers. */
export async function deadlineActionsOf(mg: EntityManager, tenantId: string, rows: ReadonlyArray<ActionOwner>, reach: ActionReach): Promise<Map<string, DeadlineActions>> {
  const onServers = (row: ActionOwner) => row.type === 'technology' || row.type === 'operating_system';
  const familyOf = (row: ActionOwner) => (onServers(row) ? 'technology' : row.type === 'application' ? 'application' : 'asset');
  const idsOf = (family: keyof typeof LINKS) => rows.filter((row) => familyOf(row) === family).map((row) => row.item_id);
  const targets = new Map(rows.map((row) => [row.key, deadlineTargetOf(row.key)!]));
  const attached = await attachedActions(mg, tenantId, Array.from(targets.values()), reach);
  const links = {
    technology: await linkedActions(mg, tenantId, 'technology', idsOf('technology'), reach),
    application: await linkedActions(mg, tenantId, 'application', idsOf('application'), reach),
    asset: await linkedActions(mg, tenantId, 'asset', [
      ...idsOf('asset'),
      ...rows.filter(onServers).flatMap((row) => row.servers.map((server) => server.id)),
    ], reach),
  };
  const nothing: Attached = { actions: [], hidden: 0, all: [] };
  const attachedTo = (row: ActionOwner) => attached.get(targetKey(targets.get(row.key)!)) ?? nothing;
  const dealt = rows.filter((row) => onServers(row) && attachedTo(row) !== nothing);
  const covered = await serversOfActions(
    mg, tenantId, dealt.flatMap((row) => attachedTo(row).all ?? attachedTo(row).actions), unique(dealt.flatMap((row) => row.servers.map((server) => server.id))));
  return new Map(rows.map((row) => {
    const { actions, hidden, all } = attachedTo(row);
    const serversOf = ({ type, id }: { type: ActionType; id: string }) => row.servers.filter((server) => covered.get(`${type}:${id}`)?.has(server.id));
    const reached = new Set((all ?? []).flatMap(serversOf).map((server) => server.id));
    const ownIds = new Set(actions.map((action) => action.id));
    const found = new Map<string, { record: RecordRow; servers: number | null }>();
    for (const record of (row.item_id && links[familyOf(row)].get(row.item_id)) || []) found.set(record.id, { record, servers: null });
    for (const server of onServers(row) ? row.servers : []) {
      for (const record of links.asset.get(server.id) ?? []) {
        const known = found.get(record.id);
        if (!known) found.set(record.id, { record, servers: 1 });
        else if (known.servers !== null) known.servers += 1;
      }
    }
    return [row.key, {
      actions: actions.map((action) => ({ ...action, server_count: onServers(row) ? serversOf(action).length : null })),
      uncovered_servers: onServers(row) && all ? row.servers.filter((server) => !reached.has(server.id)) : null,
      hidden_actions: hidden,
      other_actions: Array.from(found.values())
        .filter(({ record }) => !ownIds.has(record.id))
        .sort((a, b) => byEnd(a.record, b.record))
        .map(({ record, servers }) => ({ ...shown(record), server_count: servers })),
    }];
  }));
}

/** A deadline whose task goes: the request that came out of it, and what the row names. */
export type HandedDeadline = {
  request_id: string;
  item_id: string;
  technology_version_id: string | null;
  version: string | null;
  application_id: string | null;
  asset_id: string | null;
  asset_milestone: string | null;
};

/**
 * Before the tasks of a deleted record go: the requests that came out of them take their place on
 * the deadlines, which would otherwise forget the work under way. Reads `origin_task_id`: called
 * before it is emptied. Returns what was attached, for its audit rows.
 */
export async function handDeadlinesToRequests(mg: EntityManager, tenantId: string, taskIds: string[]): Promise<HandedDeadline[]> {
  return mg.query(
    `WITH handed AS (
       INSERT INTO end_of_support_actions (tenant_id, request_id, technology_version_id, application_id, asset_id, asset_milestone)
       SELECT l.tenant_id, r.id, l.technology_version_id, l.application_id, l.asset_id, l.asset_milestone
         FROM end_of_support_actions l
         JOIN portfolio_requests r ON r.tenant_id = $1 AND r.origin_task_id = l.task_id
        WHERE l.tenant_id = $1 AND l.task_id = ANY($2::uuid[])
       ON CONFLICT DO NOTHING
       RETURNING request_id, technology_version_id, application_id, asset_id, asset_milestone)
     SELECT h.*, v.label AS version, COALESCE(v.technology_id, h.application_id, h.asset_id) AS item_id
       FROM handed h
       LEFT JOIN technology_versions v ON v.tenant_id = $1 AND v.id = h.technology_version_id`,
    [tenantId, taskIds],
  );
}

/** What the audit row of an attachment holds, on the item's side (`record_id`): the record attached and the deadline. */
export function deadlineAuditValue(type: ActionType, id: string, deadline: Omit<HandedDeadline, 'request_id'>): Record<string, string | null> {
  return {
    [ACTION_RECORDS[type].column]: id,
    ...(deadline.technology_version_id ? { technology_id: deadline.item_id, technology_version_id: deadline.technology_version_id, version: deadline.version } : {}),
    ...(deadline.application_id ? { application_id: deadline.application_id } : {}),
    ...(deadline.asset_id ? { asset_id: deadline.asset_id, asset_milestone: deadline.asset_milestone } : {}),
  };
}
