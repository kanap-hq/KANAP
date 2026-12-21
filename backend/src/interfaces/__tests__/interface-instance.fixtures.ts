import type { EntityManager, QueryRunner } from 'typeorm';
import { AppInstance } from '../../app-instances/app-instance.entity';
import { Application } from '../../applications/application.entity';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceBindingsService } from '../../interface-bindings/interface-bindings.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { Tenant } from '../../tenants/tenant.entity';
import { InterfaceEntity } from '../interface.entity';
import { InterfaceLeg } from '../interface-leg.entity';
import { InterfaceMappingGroup } from '../interface-mapping-group.entity';
import { InterfaceMappingRule } from '../interface-mapping-rule.entity';
import { InterfaceMappingSet } from '../interface-mapping-set.entity';
import { InterfaceMiddlewareApplication } from '../interface-middleware-application.entity';
import { InterfaceMappingsService } from '../services/interface-mappings.service';
import { InterfacesListService } from '../services/interfaces-list.service';
import { InterfacesCrudService } from '../services/interfaces-crud.service';
import { InterfaceBindingsManagementService } from '../services/interface-bindings.service';
import { seedApps } from './interface-seed-helpers';

export function services(mg: EntityManager, editor?: import("../isolated-interface-editor").IsolatedInterfaceEditor) {
  const audit = new AuditService(mg.getRepository(AuditLog));
  const settings = new ItOpsSettingsService(mg.getRepository(Tenant), mg.getRepository(Location), audit);
  const intfs = mg.getRepository(InterfaceEntity);
  const legs = mg.getRepository(InterfaceLeg);
  const middleware = mg.getRepository(InterfaceMiddlewareApplication);
  const applications = mg.getRepository(Application);
  const bindings = mg.getRepository(InterfaceBinding);
  const mappings = new InterfaceMappingsService(intfs, legs, mg.getRepository(InterfaceMappingSet),
    mg.getRepository(InterfaceMappingGroup), mg.getRepository(InterfaceMappingRule), audit);
  return {
    settings, mappings,
    list: new InterfacesListService(intfs, legs, middleware, applications, bindings, settings),
    management: new InterfaceBindingsManagementService(intfs, legs, middleware, applications, bindings, settings, audit),
    bindings: new InterfaceBindingsService(bindings, intfs, legs, middleware, mg.getRepository(AppInstance), applications, audit, settings),
    crud: new InterfacesCrudService(intfs, legs, middleware, applications, bindings, settings, audit,
      { provisionForInterface: async () => {}, copyInterfaceSpecification: async () => {}, deleteForEntity: async () => {} } as any, mappings, {} as any, editor),
  };
}

/** An empty interface with two legs through a hub. Either leg can be its first binding. */
export async function seedRoute(runner: QueryRunner, tenantId: string) {
  const apps = await seedApps(runner, tenantId);
  const [hub] = await runner.query("INSERT INTO applications (tenant_id, name, etl_enabled) VALUES ($1, 'Hub', true) RETURNING id", [tenantId]);
  const [intf] = await runner.query(
    `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id,
                             data_category, integration_route_type, lifecycle)
     VALUES ($1, 'Orders', 'Orders', $2, $3, 'operational', 'via_middleware', 'deprecated') RETURNING id`,
    [tenantId, apps.source, apps.target],
  );
  await runner.query(
    'INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)',
    [tenantId, intf.id, hub.id],
  );
  const legs: { id: string; leg_type: string }[] = await runner.query(
    `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type,
                                 integration_pattern, data_format, order_index)
     VALUES ($1, $2, 'extract', 'source', 'middleware', 'schedule', 'batch', 'json', 1),
            ($1, $2, 'load', 'middleware', 'target', 'schedule', 'batch', 'json', 2)
     RETURNING id, leg_type`, [tenantId, intf.id],
  );
  const deployments: { id: string; application_id: string; environment: string }[] = await runner.query(
    `INSERT INTO app_instances (tenant_id, application_id, environment)
     VALUES ($1, $2, 'prod'), ($1, $2, 'qa'), ($1, $3, 'qa'), ($1, $4, 'qa') RETURNING id, application_id, environment`,
    [tenantId, hub.id, apps.source, apps.target],
  );
  const qa = (app: string) => deployments.find((row) => row.environment === 'qa' && row.application_id === app)!.id;
  const ends = (leg: string, source: string, target: string) => ({
    interface_leg_id: legs.find((row) => row.leg_type === leg)!.id, source_instance_id: source, target_instance_id: target,
  });
  const hubProd = deployments.find((row) => row.environment === 'prod')!.id;
  return {
    id: intf.id as string,
    extract: ends('extract', apps.sourceInstance, hubProd), load: ends('load', hubProd, apps.targetInstance),
    qaExtract: ends('extract', qa(apps.source), qa(hub.id)), qaLoad: ends('load', qa(hub.id), qa(apps.target)),
  };
}
