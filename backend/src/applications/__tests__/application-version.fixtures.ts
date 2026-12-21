import type { EntityManager } from 'typeorm';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { InterfaceSharingCommandsService } from '../../interface-bindings/interface-sharing-commands.service';
import { InterfaceEntity } from '../../interfaces/interface.entity';
import { InterfaceLeg } from '../../interfaces/interface-leg.entity';
import { InterfaceMappingGroup } from '../../interfaces/interface-mapping-group.entity';
import { InterfaceMappingRule } from '../../interfaces/interface-mapping-rule.entity';
import { InterfaceMappingSet } from '../../interfaces/interface-mapping-set.entity';
import { InterfaceMappingsService } from '../../interfaces/services/interface-mappings.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { Tenant } from '../../tenants/tenant.entity';
import { Application } from '../application.entity';
import { ApplicationsLifecycleService } from '../services/applications-lifecycle.service';

export function versionServices(manager: EntityManager, editor?: import("../../interfaces/isolated-interface-editor").IsolatedInterfaceEditor) {
  const audit = new AuditService(manager.getRepository(AuditLog));
  const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
  const mappings = new InterfaceMappingsService(manager.getRepository(InterfaceEntity), manager.getRepository(InterfaceLeg),
    manager.getRepository(InterfaceMappingSet), manager.getRepository(InterfaceMappingGroup), manager.getRepository(InterfaceMappingRule), audit);
  const lifecycle = new ApplicationsLifecycleService(manager.getRepository(Application), audit, mappings, settings, undefined, editor);
  const instances = new InterfaceInstanceCommandsService(settings);
  const sharing = new InterfaceSharingCommandsService(settings);
  return { lifecycle, instances, sharing };
}
