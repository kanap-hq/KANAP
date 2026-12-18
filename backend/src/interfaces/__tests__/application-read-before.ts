import * as assert from 'node:assert/strict';
import type { EntityManager } from 'typeorm';
import { readDeploymentDesignations } from '../../app-instances/deployment-designation';
import { readApplicationEnds, readApplicationInterfaceRows } from '../interface-application-read';
import {
  hasInterfaceInstanceFilter, interfaceInstanceSelectionSql, readKeptInterfaceInstances, type InterfaceInstanceSelection,
} from '../interface-instance-selection';
import { effectiveBindingValue, sharedConfigJoin } from '../interface-usage-read';

const tool = effectiveBindingValue('integration_tool_application_id');
/** The interfaces of an application and the ends of their usages, as their SQL read them joined before (main 9f43ec4a8). */
const INTERFACES_BEFORE = `SELECT i.id, i.interface_reference, i.interface_id, i.name,
            sa.id AS source_application_id, sa.name AS source_application_name, sa.sequential_id AS source_application_reference,
            ta.id AS target_application_id, ta.name AS target_application_name, ta.sequential_id AS target_application_reference,
            ARRAY(SELECT mw.application_id::text FROM interface_middleware_applications mw
                    JOIN applications mwa ON mwa.tenant_id = mw.tenant_id AND mwa.id = mw.application_id
                   WHERE mw.tenant_id = i.tenant_id AND mw.interface_id = i.id ORDER BY mwa.name, mwa.id) AS middleware_application_ids,
            ARRAY(SELECT mwa.name FROM interface_middleware_applications mw
                    JOIN applications mwa ON mwa.tenant_id = mw.tenant_id AND mwa.id = mw.application_id
                   WHERE mw.tenant_id = i.tenant_id AND mw.interface_id = i.id ORDER BY mwa.name, mwa.id) AS middleware_application_names,
            i.integration_route_type = 'via_middleware' AS route_via_middleware,
            EXISTS (SELECT 1 FROM interface_middleware_applications mw
                     WHERE mw.tenant_id = i.tenant_id AND mw.interface_id = i.id AND mw.application_id = $2) AS is_middleware,
            EXISTS (SELECT 1 FROM interface_bindings b ${sharedConfigJoin}
                     WHERE b.tenant_id = i.tenant_id AND b.interface_id = i.id AND ${tool} = $2) AS is_integration_tool
       FROM interfaces i
       LEFT JOIN applications sa ON sa.tenant_id = i.tenant_id AND sa.id = i.source_application_id
       LEFT JOIN applications ta ON ta.tenant_id = i.tenant_id AND ta.id = i.target_application_id
      WHERE i.tenant_id = $1
        AND (i.source_application_id = $2 OR i.target_application_id = $2
          OR EXISTS (SELECT 1 FROM interface_bindings b
               JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
               LEFT JOIN app_instances s ON s.tenant_id = b.tenant_id AND s.id = b.source_instance_id
               LEFT JOIN app_instances t ON t.tenant_id = b.tenant_id AND t.id = b.target_instance_id
               ${sharedConfigJoin}
              WHERE b.tenant_id = i.tenant_id AND b.interface_id = i.id
                AND ($2 IN (s.application_id, t.application_id) OR ${tool} = $2
                  OR EXISTS (SELECT 1 FROM interface_middleware_applications mw
                              WHERE mw.tenant_id = i.tenant_id AND mw.interface_id = i.id AND mw.application_id = $2))))
      ORDER BY lower(i.name), i.id`;
const endsBefore = (kept: string) => `SELECT b.interface_id, p.id AS interface_instance_id, p.name AS interface_instance_name, p.environment,
            e.app_instance_id, e.role, tool.id AS tool_id, tool.name AS tool_name
       FROM interface_bindings b
       JOIN interface_instances p ON p.tenant_id = b.tenant_id AND p.id = b.interface_instance_id
             AND p.interface_id = b.interface_id AND p.environment = b.environment
       LEFT JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id AND l.interface_id = b.interface_id
       ${sharedConfigJoin}
       LEFT JOIN app_instances s ON s.tenant_id = b.tenant_id AND s.id = b.source_instance_id
       LEFT JOIN app_instances t ON t.tenant_id = b.tenant_id AND t.id = b.target_instance_id
       CROSS JOIN LATERAL (VALUES (s.id, s.application_id, l.from_role), (t.id, t.application_id, l.to_role))
             AS e(app_instance_id, application_id, role)
       LEFT JOIN applications tool ON tool.tenant_id = b.tenant_id AND tool.id = ${tool}
      WHERE b.tenant_id = $1 AND e.application_id = $2 AND b.interface_id = ANY($3::uuid[]) ${kept}`;

/**
 * The interfaces of an application without view, as their SQL read them joined before (main 0f9352294); `decided` adds
 * the ids that break the ties of two middlewares of one name and of two usages written at one instant.
 */
const historicalBefore = (decided: boolean) => `SELECT DISTINCT ON (i.id, b.environment)
         i.id AS interface_id, i.interface_reference, i.interface_id AS interface_code, i.name AS interface_name, b.environment,
         sa.id AS source_application_id, sa.name AS source_application_name, sa.sequential_id AS source_application_reference,
         ta.id AS target_application_id, ta.name AS target_application_name, ta.sequential_id AS target_application_reference,
         ARRAY(SELECT mw.application_id::text FROM interface_middleware_applications mw
                 JOIN applications mwa ON mwa.id = mw.application_id AND mwa.tenant_id = mw.tenant_id
                WHERE mw.interface_id = i.id AND mw.tenant_id = i.tenant_id ORDER BY mwa.name ASC${decided ? ', mwa.id' : ''}) AS middleware_application_ids,
         ARRAY(SELECT mwa.name FROM interface_middleware_applications mw
                 JOIN applications mwa ON mwa.id = mw.application_id AND mwa.tenant_id = mw.tenant_id
                WHERE mw.interface_id = i.id AND mw.tenant_id = i.tenant_id ORDER BY mwa.name ASC${decided ? ', mwa.id' : ''}) AS middleware_application_names,
         (i.integration_route_type = 'via_middleware') AS via_middleware,
         (CASE WHEN si.application_id = $2 THEN si.id WHEN ti.application_id = $2 THEN ti.id END)::text AS deployment_id,
         EXISTS (SELECT 1 FROM interface_middleware_applications mw
                  WHERE mw.interface_id = i.id AND mw.tenant_id = i.tenant_id AND mw.application_id = $2) AS is_middleware,
         EXISTS (SELECT 1 FROM interface_bindings b2
                  WHERE b2.interface_id = i.id AND b2.tenant_id = i.tenant_id AND b2.integration_tool_application_id = $2) AS is_integration_tool
       FROM interfaces i
       LEFT JOIN (
         interface_bindings b
         JOIN interface_legs l ON l.id = b.interface_leg_id AND l.tenant_id = b.tenant_id
         JOIN app_instances si ON si.id = b.source_instance_id AND si.tenant_id = b.tenant_id
         JOIN app_instances ti ON ti.id = b.target_instance_id AND ti.tenant_id = b.tenant_id
       ) ON b.interface_id = i.id AND b.tenant_id = i.tenant_id
       LEFT JOIN applications sa ON sa.id = i.source_application_id AND sa.tenant_id = i.tenant_id
       LEFT JOIN applications ta ON ta.id = i.target_application_id AND ta.tenant_id = i.tenant_id
       WHERE i.tenant_id = $1
         AND (b.id IS NOT NULL OR (i.source_application_id = $2 OR i.target_application_id = $2))
         AND (i.source_application_id = $2 OR i.target_application_id = $2
           OR EXISTS (SELECT 1 FROM interface_middleware_applications mw2
                       WHERE mw2.interface_id = i.id AND mw2.tenant_id = i.tenant_id AND mw2.application_id = $2)
           OR b.integration_tool_application_id = $2)
       ORDER BY i.id, b.environment NULLS LAST,
                (CASE WHEN si.application_id = $2 OR ti.application_id = $2 THEN 0 ELSE 1 END), b.created_at ASC${decided ? ', b.id ASC' : ''}`;

/** The items of `historicalByApplication` as the code of before built them from its SQL, ties broken by id when `decided`. */
async function historicalItemsBefore(mg: EntityManager, tenantId: string, appId: string, decided: boolean) {
  const found: any[] = await mg.query(historicalBefore(decided), [tenantId, appId]);
  const designations = await readDeploymentDesignations(mg, tenantId, found.map((row) => row.deployment_id));
  return found.map((row) => ({
    id: row.interface_id, interface_reference: row.interface_reference, interface_id: row.interface_code, name: row.interface_name,
    environment: row.environment, source_application_id: row.source_application_id, source_application_name: row.source_application_name,
    source_application_reference: row.source_application_reference, target_application_id: row.target_application_id,
    target_application_name: row.target_application_name, target_application_reference: row.target_application_reference,
    middleware_application_ids: row.middleware_application_ids || [], middleware_application_names: row.middleware_application_names || [],
    // The original query compared the route before adding the roles of the application.
    integration_route_type: row.via_middleware == null ? null : row.via_middleware ? 'via_middleware' : 'direct',
    via_middleware: !!(row.via_middleware || row.is_middleware || row.is_integration_tool),
    deployment: row.deployment_id ? designations.get(row.deployment_id.toLowerCase()) ?? null : null,
  }));
}

/**
 * The interfaces of an application without view (`items`, as served) against their SQL of before with the ties broken
 * by id: the same rows in the same order. The SQL of before as it was differs at most by the deployment or the middleware
 * order of a tie it left open. Returns the rows and the ties left open.
 */
export async function historicalAsBefore(mg: EntityManager, tenantId: string, appId: string, items: unknown[]) {
  const decided = await historicalItemsBefore(mg, tenantId, appId, true);
  const today = await historicalItemsBefore(mg, tenantId, appId, false);
  assert.deepEqual(JSON.parse(JSON.stringify(items)), JSON.parse(JSON.stringify(decided)), `by application ${appId}`);
  const open = (row: any) => ({ ...row, deployment: undefined, middleware_application_ids: [...row.middleware_application_ids].sort(),
    middleware_application_names: [...row.middleware_application_names].sort() });
  assert.deepEqual(today.map(open), decided.map(open), `by application ${appId}: the SQL of before as it was`);
  return { rows: decided.length, ties: today.filter((row, i) => JSON.stringify(row) !== JSON.stringify(decided[i])).length };
}

/**
 * The reads of `readApplicationInterfaces`, one table at a time, against their SQL of before: the same interfaces in the
 * same order with the same keys, the same ends (in any order: the sheet sorts them), the selection's SQL for the kept ones.
 */
export async function applicationAsBefore(mg: EntityManager, tenantId: string, appId: string, selection?: InterfaceInstanceSelection) {
  const rows = await readApplicationInterfaceRows(mg, tenantId, appId);
  const before = await mg.query(INTERFACES_BEFORE, [tenantId, appId]);
  assert.deepEqual(rows, before, `interfaces of ${appId}`);
  assert.deepEqual(rows.map((row) => Object.keys(row)), before.map((row: object) => Object.keys(row)));
  if (!rows.length) return 0;
  const ids = rows.map((row) => row.id);
  const filtered = selection != null && hasInterfaceInstanceFilter(selection);
  const params: unknown[] = [tenantId, appId, ids];
  const bind = (value: unknown) => `$${params.push(value)}`;
  const kept = filtered ? `AND p.id IN (SELECT kept.interface_instance_id FROM (${interfaceInstanceSelectionSql('$1', selection!, bind, '$3')}) kept)` : '';
  const keptIds = filtered ? new Set((await readKeptInterfaceInstances(mg, tenantId, selection!, ids)).map((row) => row.id)) : null;
  const ends = (await readApplicationEnds(mg, tenantId, appId, ids, keptIds)).map((row) => JSON.stringify(row)).sort();
  assert.deepEqual(ends, (await mg.query(endsBefore(kept), params)).map((row: object) => JSON.stringify(row)).sort(), `ends of ${appId}`);
  return ends.length;
}

