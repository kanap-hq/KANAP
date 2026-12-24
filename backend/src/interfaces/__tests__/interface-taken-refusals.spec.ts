import { InterfaceBindingsService } from '../../interface-bindings/interface-bindings.service';
import { InterfaceMappingsService } from '../services/interface-mappings.service';
import { expectCodedRefusal } from '../../common/__tests__/coded-refusal';

// The refusals of a binding, a mapping group or a mapping rule that another one already holds
// carry a code and the value taken, which the screens word in their language. The repositories
// are in-memory stand-ins: no database.

/** A manager whose every repository answers with the rows given. */
function managerFinding(found: { one?: unknown; many?: unknown[] }): any {
  const repository = { findOne: async () => found.one ?? null, find: async () => found.many ?? [] };
  return { getRepository: () => repository, query: async (sql: string) =>
    sql.includes('WITH endpoints') ? [{ applicationIds: [], deploymentIds: [] }] :
    sql.includes('FROM interfaces') ? [{ id: 'interface-1' }] : [] };
}

async function testBindingTaken() {
  const svc: any = Object.create(InterfaceBindingsService.prototype);
  svc.ensureInterface = async (id: string) => ({ id });
  svc.ensureLeg = async (id: string) => ({ id });
  svc.itOpsSettings = { getSettingsForWrite: async () => ({}) };
  svc.deployments = async () => ({ sourceDeployment: { id: 'src', environment: 'prod' }, targetDeployment: { id: 'tgt', environment: 'prod' } });
  svc.validateInstanceAlignment = async () => undefined;
  const manager = managerFinding({});
  const query = manager.query;
  manager.query = (sql: string) => sql.includes('interface_instance_id AS id') ? [{ id: 'held' }] : query(sql);
  await expectCodedRefusal({
    status: 400, code: 'INTERFACE_BINDING_TAKEN', message: 'Binding already exists for this flow and environment',
    params: { environment: 'prod' },
  }, () => svc.create('interface-1', { interface_leg_id: 'leg-1', source_instance_id: 'src', target_instance_id: 'tgt' }, 'tenant-1', null, { manager }));
}

async function testMappingGroupAndRuleTaken() {
  const svc: any = Object.create(InterfaceMappingsService.prototype);
  await expectCodedRefusal({
    status: 400, code: 'INTERFACE_MAPPING_GROUP_TITLE_TAKEN', message: 'A mapping group with this title already exists in this set',
    params: { title: 'Orders' },
  }, () => svc.ensureGroupTitleUnique('set-1', 'Orders', managerFinding({ many: [{ id: 'group-1', title: ' orders ' }] })));
  await expectCodedRefusal({
    status: 400, code: 'INTERFACE_MAPPING_RULE_KEY_TAKEN', message: 'A mapping rule with this rule_key already exists in this set',
    params: { key: 'ORD-1' },
  }, () => svc.ensureRuleKeyUnique('set-1', 'ORD-1', managerFinding({ one: { id: 'rule-1' } })));
}

async function main() {
  await testBindingTaken();
  await testMappingGroupAndRuleTaken();
  console.log('interface-taken-refusals.spec: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
