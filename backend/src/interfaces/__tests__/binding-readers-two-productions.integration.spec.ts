import 'dotenv/config';
import 'reflect-metadata';
import { AppInstance } from '../../app-instances/app-instance.entity';
import { pieces, piecesOf, seed, type World } from '../../app-instances/__tests__/two-productions.fixtures';
import { Application } from '../../applications/application.entity';
import { Asset } from '../../assets/asset.entity';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { Connection } from '../../connections/connection.entity';
import { ConnectionLeg } from '../../connections/connection-leg.entity';
import { ConnectionProtocol } from '../../connections/connection-protocol.entity';
import { ConnectionServer } from '../../connections/connection-server.entity';
import { ConnectionsListService } from '../../connections/services/connections-list.service';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceBindingsService } from '../../interface-bindings/interface-bindings.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { Tenant } from '../../tenants/tenant.entity';
import { InterfaceEntity } from '../interface.entity';
import { InterfaceLeg } from '../interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../interface-middleware-application.entity';
import { InterfacesListService } from '../services/interfaces-list.service';
import { interfaceInstanceOf } from './interface-seed-helpers';

/**
 * The readers of an interface's bindings name each deployment (id and the pieces of its label)
 * instead of its environment alone: the bindings of an interface, the interfaces list, the interfaces
 * of an application, the interfaces map, and the links of a network flow to bindings. The application
 * Ledger runs Production A, Production B and a shared Production "Group"; its interface to Vault is
 * bound in production on Production B.
 */

async function withBinding(fn: (w: World & { intf: string; binding: string; connection: string; target: string }) => Promise<void>) {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner, 'binding-readers');
    const q = (text: string, params: unknown[]) => runner.query(text, params);
    const [vault] = await q(`INSERT INTO applications (tenant_id, name, sequential_id, status) VALUES ($1, 'Vault', 'APP-2', 'enabled') RETURNING id::text AS id`, [w.tenantId]);
    const [target] = await q(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id::text AS id`, [w.tenantId, vault.id]);
    const [intf] = await q(
      `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle, interface_reference)
       VALUES ($1, 'Ledger to Vault', 'Purpose', $2, $3, 'master_data', 'direct', 'active', 'INT-1') RETURNING id::text AS id`, [w.tenantId, w.app, vault.id]);
    const [leg] = await q(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, 'direct', 'source', 'target', 'schedule', 'batch', 'json', 0) RETURNING id`, [w.tenantId, intf.id]);
    const [binding] = await q(
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id, environment, source_instance_id, target_instance_id, interface_instance_id)
       VALUES ($1, $2, $3, 'prod', $4, $5, $6) RETURNING id::text AS id`,
      [w.tenantId, intf.id, leg.id, w.prodB, target.id, await interfaceInstanceOf(runner, w.tenantId, intf.id, 'prod')]);
    const [connection] = await q(`INSERT INTO connections (tenant_id, connection_reference, name, topology) VALUES ($1, 'CON-1', 'Flow', 'server_to_server') RETURNING id::text AS id`, [w.tenantId]);
    await q(`INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id) VALUES ($1, $2, $3)`, [w.tenantId, binding.id, connection.id]);
    await fn({ ...w, intf: intf.id, binding: binding.id, connection: connection.id, target: target.id });
  });
}

const vaultProd = { name: null, companies: [], shared: true, alone: true };

function services(w: World) {
  const m = w.manager;
  const audit = new AuditService(m.getRepository(AuditLog));
  const settings = new ItOpsSettingsService(m.getRepository(Tenant), m.getRepository(Location), audit);
  const repos = [m.getRepository(InterfaceEntity), m.getRepository(InterfaceLeg), m.getRepository(InterfaceMiddlewareApplication), m.getRepository(Application), m.getRepository(InterfaceBinding)] as const;
  return {
    list: new InterfacesListService(...repos, settings),
    bindings: new InterfaceBindingsService(repos[4], repos[0], repos[1], repos[2], m.getRepository(AppInstance), repos[3], audit, settings),
    connections: new ConnectionsListService(
      m.getRepository(Connection), m.getRepository(ConnectionServer), m.getRepository(ConnectionProtocol), m.getRepository(ConnectionLeg), m.getRepository(Asset), settings,
    ),
  };
}

async function testInterfaceReaders() {
  await withBinding(async (w) => {
    const svc = services(w);
    const [row] = (await svc.bindings.list(w.intf, { manager: w.manager })).items;
    assert.deepEqual([piecesOf(row.source_deployment), piecesOf(row.target_deployment)], [pieces(w, w.prodB), vaultProd], 'the bindings of the interface');

    const { items } = await svc.list.list({ limit: 10 }, { manager: w.manager });
    const listed = items.find((item: any) => item.id === w.intf);
    assert.deepEqual(listed.binding_environments, ['prod']);
    assert.deepEqual(listed.binding_deployments.map(piecesOf), [vaultProd, pieces(w, w.prodB)], 'the list names the two productions apart, by label');

    const byApp = await svc.list.listByApplication(w.app, w.tenantId, { manager: w.manager });
    const bound = byApp.items.find((item) => item.environment === 'prod');
    assert.equal(bound?.deployment?.id, w.prodB);
    assert.deepEqual(piecesOf(bound?.deployment ?? null), pieces(w, w.prodB), 'the interfaces of an application name its deployment');

    const map = await svc.list.getMap({ environment: 'prod' }, w.tenantId, { manager: w.manager });
    const [drawn] = map.bindings ?? [];
    assert.deepEqual([piecesOf(drawn?.source_deployment), piecesOf(drawn?.target_deployment)], [pieces(w, w.prodB), vaultProd], 'the map');
  });
}

/**
 * Ledger → Vault through the middleware Hub: the step Hub → Vault was bound first. The interfaces of
 * Ledger still name its deployment, from the step Ledger → Hub.
 */
async function testThroughAMiddleware() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner, 'binding-readers-middleware');
    const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
    const vault = await one(`INSERT INTO applications (tenant_id, name, sequential_id, status) VALUES ($1, 'Vault', 'APP-2', 'enabled') RETURNING id`, [w.tenantId]);
    const hub = await one(`INSERT INTO applications (tenant_id, name, sequential_id, status) VALUES ($1, 'Hub', 'APP-3', 'enabled') RETURNING id`, [w.tenantId]);
    const vaultProd = await one(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, [w.tenantId, vault]);
    const hubProd = await one(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, [w.tenantId, hub]);
    const intf = await one(
      `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle, interface_reference)
       VALUES ($1, 'Ledger to Vault', 'Purpose', $2, $3, 'master_data', 'via_middleware', 'active', 'INT-1') RETURNING id`, [w.tenantId, w.app, vault]);
    await runner.query(`INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)`, [w.tenantId, intf, hub]);
    const leg = (index: number, type: string, from: string, to: string) => one(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, $3, $4, $5, 'schedule', 'batch', 'json', $6) RETURNING id`, [w.tenantId, intf, type, from, to, index]);
    const extract = await leg(0, 'extract', 'source', 'middleware');
    const load = await leg(1, 'load', 'middleware', 'target');
    const bind = async (legId: string, source: string, target: string, age: string) => runner.query(
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id, environment, source_instance_id, target_instance_id, created_at,
         interface_instance_id) VALUES ($1, $2, $3, 'prod', $4, $5, now() - $6::interval, $7)`,
      [w.tenantId, intf, legId, source, target, age, await interfaceInstanceOf(runner, w.tenantId, intf, 'prod')]);
    await bind(load, hubProd, vaultProd, '2 minutes');
    await bind(extract, w.prodB, hubProd, '1 minute');
    const byApp = await services(w).list.listByApplication(w.app, w.tenantId, { manager: w.manager });
    const row = byApp.items.find((item) => item.id === intf && item.environment === 'prod');
    assert.equal(row?.deployment?.id, w.prodB, 'the deployment of the application, from the step that reaches it');
  });
}

async function testConnectionReaders() {
  await withBinding(async (w) => {
    const svc = services(w);
    const linked = await svc.connections.listInterfaceLinks(w.connection, w.tenantId, { manager: w.manager });
    assert.deepEqual(piecesOf(linked.items[0]?.source_deployment ?? null), pieces(w, w.prodB), 'the links of a network flow');
    const [other] = await w.manager.query(`INSERT INTO connections (tenant_id, connection_reference, name, topology) VALUES ($1, 'CON-2', 'Other', 'server_to_server') RETURNING id::text AS id`, [w.tenantId]);
    const options = await svc.connections.listInterfaceLinkOptions(other.id, w.tenantId, {}, { manager: w.manager });
    const offered = options.items.find((item) => item.binding_id === w.binding);
    assert.deepEqual([piecesOf(offered?.source_deployment ?? null), piecesOf(offered?.target_deployment ?? null)], [pieces(w, w.prodB), vaultProd], 'the bindings a flow may link');
  });
}

void runSpecs('binding-readers-two-productions', [
  ['interface readers', testInterfaceReaders],
  ['network flow readers', testConnectionReaders],
  ['the interfaces of an application through a middleware', testThroughAMiddleware],
]);
