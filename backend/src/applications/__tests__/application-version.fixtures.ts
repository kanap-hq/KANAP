import type { EntityManager } from 'typeorm';
import { Features } from '../../config/features';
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

export function versionServices(manager: EntityManager) {
  const audit = new AuditService(manager.getRepository(AuditLog));
  const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
  const mappings = new InterfaceMappingsService(manager.getRepository(InterfaceEntity), manager.getRepository(InterfaceLeg),
    manager.getRepository(InterfaceMappingSet), manager.getRepository(InterfaceMappingGroup), manager.getRepository(InterfaceMappingRule), audit);
  const lifecycle = new ApplicationsLifecycleService(manager.getRepository(Application), audit, mappings, settings);
  const instances = new InterfaceInstanceCommandsService(settings);
  const sharing = new InterfaceSharingCommandsService(settings);
  return { lifecycle, instances, sharing };
}

export function targetModel(test: () => Promise<void>, enabled = true) {
  return async () => {
    const before = Features.INTERFACE_TARGET_MODEL;
    Features.INTERFACE_TARGET_MODEL = enabled;
    try { await test(); } finally { Features.INTERFACE_TARGET_MODEL = before; }
  };
}
