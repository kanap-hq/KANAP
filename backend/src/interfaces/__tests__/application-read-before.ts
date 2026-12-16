import * as assert from 'node:assert/strict';
import type { EntityManager } from 'typeorm';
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

