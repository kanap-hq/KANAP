import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { scanRoutes } from '../../audit/__tests__/controller-routes';
import { PermissionGuard } from '../../auth/permission.guard';
import { REQUIRE_LEVEL_KEY } from '../../auth/require-level.decorator';
import { backendPath } from '../../common/__tests__/backend-root';
import { RECORD_TASKS_KEY, RecordTasksGuard } from '../record-tasks-access';

// The tasks of a record are read and changed with two rights, the record's and the tasks'
// (`record-tasks-access.ts`). Every route that names tasks under another address than the Tasks
// page's own (`/tasks`) carries `@RecordTasksRoute(...)`, or is named here with the reason it does
// not serve a record's tasks. A new route is refused until it does one or the other.
const EXEMPT: Array<{ route: RegExp; reason: string }> = [
  { route: / \/admin\/scheduled-tasks(\/|$)/, reason: 'the background jobs of the platform, not the tasks of a workspace' },
  { route: / \/portfolio\/classification\/task-types(\/|$)/, reason: 'a list of settings: the types a task may have' },
  { route: / \/dashboard\/stale-tasks$/, reason: 'the tasks of the workspace, on the tasks right alone, in the participation of the Tasks page' },
  { route: / \/portfolio\/requests\/from-task\/:taskId$/, reason: 'a request made from one task: asks for the tasks right (member) and the participation itself' },
  { route: / \/knowledge\/:idOrRef\/relations\/tasks\/bulk-replace$/, reason: 'the links of a document: `assertRelationWriteAllowed` asks for the right of the linked family' },
];

/** The routes served today, so that a scan that misses them fails instead of passing on nothing. */
const SERVED = [
  'GET /contracts/:id/tasks', 'POST /contracts/:id/tasks', 'PATCH /contracts/:id/tasks',
  'GET /budget-lines/:id/tasks', 'POST /budget-lines/:id/tasks', 'PATCH /budget-lines/:id/tasks',
  'GET /spend-items/:id/tasks', 'POST /spend-items/:id/tasks', 'PATCH /spend-items/:id/tasks',
  'GET /incidents/:id/tasks', 'POST /incidents/:id/tasks', 'PATCH /incidents/:id/tasks',
  'GET /portfolio/projects/:projectId/tasks', 'POST /portfolio/projects/:projectId/tasks',
  'GET /applications/:id/related-tasks', 'GET /assets/:id/related-tasks',
];

const namesTasks = (route: string) => /\/[^/]*\btasks?\b[^/]*/i.test(route.split(' ')[1]);
const ofTheTasksPage = (route: string) => /^\w+ \/tasks(\/|$)/.test(route);

function run() {
  const routes = scanRoutes().filter(({ route }) => namesTasks(route) && !ofTheTasksPage(route));
  for (const route of SERVED) assert.ok(routes.some((scanned) => scanned.route === route), `${route} is scanned`);

  const missing: string[] = [];
  let checked = 0;
  for (const { route, file, handler } of routes) {
    if (EXEMPT.some((exempt) => exempt.route.test(route))) continue;
    const [className, method] = handler.split('.');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const target = require(backendPath('src', file))[className]?.prototype?.[method];
    const guards: unknown[] = (target && Reflect.getMetadata(GUARDS_METADATA, target)) ?? [];
    const carriesTheRule = !!target && !!Reflect.getMetadata(RECORD_TASKS_KEY, target)
      && Reflect.getMetadata(REQUIRE_LEVEL_KEY, target)?.resource === 'tasks'
      // The rights are read by the first guard, the record's right checked by the second.
      && guards.indexOf(PermissionGuard) >= 0 && guards.indexOf(RecordTasksGuard) > guards.indexOf(PermissionGuard);
    if (!carriesTheRule) missing.push(`${route} (${file})`);
    checked += 1;
  }
  assert.deepEqual(missing, [], 'these routes serve the tasks of a record without @RecordTasksRoute (tasks/record-tasks-access.ts)');

  for (const { route: pattern, reason } of EXEMPT) {
    assert.ok(routes.some(({ route }) => pattern.test(route)), `an exemption that matches no route: ${pattern} (${reason})`);
  }
  console.log(`record-tasks-routes.inventory.spec: ok (${checked} routes)`);
}

run();
