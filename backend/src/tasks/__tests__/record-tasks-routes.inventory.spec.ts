import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { scanRoutes } from '../../audit/__tests__/controller-routes';
import { PermissionGuard } from '../../auth/permission.guard';
import { REQUIRE_LEVEL_KEY } from '../../auth/require-level.decorator';
import { RECORD_TASKS_KEY, RecordTasksGuard, type RecordTasksMeta, type TaskRecord } from '../record-tasks-access';
import { TaskReachScan } from './task-reach';

// The tasks of a record are read and changed with two rights, the record's and the tasks'
// (`record-tasks-access.ts`). A route serves them when its address names tasks, when it calls a
// service of the tasks, or when a read queries them (`task-reach.ts`), whatever its name. Every
// portfolio report is checked too, as reports speak of all the work. The Tasks page's own routes
// (`/tasks`) are left out. Such a route either
// - carries `@RecordTasksRoute(record, action)`: the record of its address, `read` for a GET only,
//   and `recordTasksScope` for the tasks it finds (a creation finds none);
// - or shows them within the record itself, on what `recordTasksRead` says the person reads;
// - or is named here, with the reason why neither applies.
// A new route is refused until it does one of the three.
const EXEMPT: Array<{ route: RegExp; reason: string }> = [
  { route: / \/admin\/scheduled-tasks(\/|$)/, reason: 'the background jobs of the platform, not the tasks of a workspace' },
  { route: / \/portfolio\/classification\/task-types(\/|$)/, reason: 'a list of settings: the types a task may have' },
  { route: / \/dashboard\/stale-tasks$/, reason: 'the tasks of the workspace, on the tasks right alone, in the participation of the Tasks page' },
  { route: / \/portfolio\/requests\/from-task\/:taskId$/, reason: 'a request made from one task: asks for the tasks right (member) and the participation itself' },
  { route: / \/knowledge\/:idOrRef\/relations\/tasks\/bulk-replace$/, reason: 'the links of a document: `assertRelationWriteAllowed` asks for the right of the linked family' },
  { route: / \/ai\//, reason: 'the assistant: each read and write asks for the rights of the person (`record-tasks-reads.integration.spec.ts`)' },
  { route: / \/(applications|assets)\/:id\/(relations(\/|$)|relations-tab$)/, reason: 'the Relations tab: a section per module the person reads, in their participation (`buildRelationsAccess`)' },
  { route: / \/\S+\/:id\/knowledge-context$/, reason: 'the documents of the linked records, each family on its own right' },
  { route: / \/\S+\/:id\/integrated-documents\/:slotKey$/, reason: 'a document: its links follow the right of each family' },
  { route: / \/portfolio\/(projects|requests)\/:id\/costs$/, reason: 'amounts computed from the time spent, which name no task' },
  { route: / \/(budget-lines|spend-items)\/:id\/change-type\/check$/, reason: 'the number of tasks a change of type carries, shown before the change' },
  { route: / \/portfolio\/reports\/(steering-summary|attention-by-assignee|classification-gaps)$/, reason: 'figures: numbers of tasks, none named' },
  { route: / \/portfolio\/reports\/time-logged(\/export)?$/, reason: 'figures: the hours per person and month, no task named' },
  { route: / \/portfolio\/reports\/capacity-heatmap(\/|$)/, reason: 'the load of the projects: no task is read' },
  { route: / \/portfolio\/reports\/(weekly\/)?filter-values$/, reason: 'the values of the filters: projects, teams and settings' },
  { route: / \/dashboard\/(my-contribution-projects|time-summary)$/, reason: 'figures: the number of tasks and the hours of the person, per project' },
  { route: / \/portfolio\/requests\/:id$/, reason: 'the origin task, on the tasks right and in the participation (`linked.reads.tasks`, `taskScope`)' },
  { route: / \/knowledge\/(relation-options\/:entity|:idOrRef)$/, reason: 'the links of a document: each family on its own right (`unreadableRelationFamilies`)' },
  { route: / \/audit-logs(\/|$)/, reason: 'the audit log, on its own right: the query only leaves out the tasks of confidential incidents' },
];

/** The portfolio reports. */
const REPORT = /^\/portfolio\/reports\//;

/** The records whose tasks a route may serve, by the start of the address. */
const RECORDS: Array<[RegExp, TaskRecord]> = [
  [/^\/contracts(\/|$)/, 'contract'],
  [/^\/(budget-lines|spend-items)(\/|$)/, 'spend_item'],
  [/^\/incidents(\/|$)/, 'incident'],
  [/^\/portfolio\/projects(\/|$)/, 'project'],
  [/^\/applications(\/|$)/, 'application'],
  [/^\/assets(\/|$)/, 'asset'],
];

/** The routes served today, so that a scan that misses them fails instead of passing on nothing. */
const SERVED = [
  'GET /contracts/:id/tasks', 'POST /contracts/:id/tasks', 'PATCH /contracts/:id/tasks',
  'GET /budget-lines/:id/tasks', 'POST /budget-lines/:id/tasks', 'PATCH /budget-lines/:id/tasks',
  'GET /spend-items/:id/tasks', 'POST /spend-items/:id/tasks', 'PATCH /spend-items/:id/tasks',
  'GET /incidents/:id/tasks', 'POST /incidents/:id/tasks', 'PATCH /incidents/:id/tasks',
  'GET /portfolio/projects/:projectId/tasks', 'POST /portfolio/projects/:projectId/tasks',
  'GET /applications/:id/related-tasks', 'GET /assets/:id/related-tasks',
  // Found by what they do, not by their address.
  'GET /contracts', 'GET /contracts/:id', 'GET /contracts/:id/renewal', 'POST /contracts/:id/renewal/renew',
  'GET /incidents', 'GET /incidents/:id', 'GET /incidents/:id/report',
  'GET /portfolio/team-members/:id/time-entries',
  'GET /portfolio/reports/weekly', 'GET /portfolio/reports/weekly/export', 'GET /portfolio/reports/upcoming', 'GET /portfolio/reports/flow',
];

const namesTasks = (address: string) => /\/[^/]*\btasks?\b[^/]*/i.test(address);
const CREATION = /\.create(ForTarget|ForItem)$/;

function run() {
  const scan = new TaskReachScan();
  const wrong: string[] = [];
  const found = new Set<string>();
  const exempted = new Set<RegExp>();
  let checked = 0;
  for (const { route, file, handler } of scanRoutes()) {
    const [verb, address] = route.split(' ');
    if (/^\/tasks(\/|$)/.test(address)) continue;
    const [className, method] = handler.split('.');
    const record = RECORDS.find(([start]) => start.test(address))?.[1];
    const reach = scan.reach(className, method);
    // From this file, in `src` as in the compiled tree of CI.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const target = require(path.join(__dirname, '../..', file.replace(/\.ts$/, '')))[className]?.prototype?.[method];
    const meta: RecordTasksMeta | undefined = target && Reflect.getMetadata(RECORD_TASKS_KEY, target);
    const serves = namesTasks(address) || !!meta || reach?.by === 'service' || (verb === 'GET' && (reach?.by === 'query' || REPORT.test(address)));
    if (!serves) continue;
    found.add(route);
    const exempt = EXEMPT.filter((entry) => entry.route.test(route));
    exempt.forEach((entry) => exempted.add(entry.route));
    if (exempt.length > 0 && !meta) continue;

    checked += 1;
    const refuse = (reason: string) => wrong.push(`${route} (${file}): ${reason}`);
    const text = scan.ownText(className, method);
    if (!meta) {
      if (namesTasks(address)) refuse('without @RecordTasksRoute');
      else if (!/\brecordTasksRead\s*\(/.test(text)) refuse(`reaches the tasks (${reach?.last ?? 'a report'}) without @RecordTasksRoute or recordTasksRead`);
      continue;
    }
    const guards: unknown[] = Reflect.getMetadata(GUARDS_METADATA, target) ?? [];
    // The rights are read by the first guard, the record's right checked by the second.
    if (Reflect.getMetadata(REQUIRE_LEVEL_KEY, target)?.resource !== 'tasks'
      || guards.indexOf(PermissionGuard) < 0 || guards.indexOf(RecordTasksGuard) < guards.indexOf(PermissionGuard)) refuse('the guards of @RecordTasksRoute are overridden');
    if (meta.record !== record) refuse(`declared on the record "${meta.record}", served under "${record ?? 'no record'}"`);
    if (meta.action === 'read' && verb !== 'GET') refuse(`declared "read" on a ${verb}`);
    if (!CREATION.test(reach?.last ?? '') && !/\brecordTasksScope\s*\(/.test(text)) refuse('without recordTasksScope');
  }
  assert.deepEqual(wrong, [], 'the tasks of a record are served outside the rule of tasks/record-tasks-access.ts');
  for (const route of SERVED) assert.ok(found.has(route), `${route} is found`);
  for (const { route, reason } of EXEMPT) assert.ok(exempted.has(route), `an exemption that matches no route: ${route} (${reason})`);
  console.log(`record-tasks-routes.inventory.spec: ok (${checked} routes)`);
}

run();
