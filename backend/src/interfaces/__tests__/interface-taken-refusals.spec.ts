import { InterfaceBindingsService } from '../../interface-bindings/interface-bindings.service';
import { assertMessageName } from '../interface-messages';
import { InterfaceMappingsService } from '../services/interface-mappings.service';
import { ConnectionsLegsService } from '../../connections/services/connections-legs.service';
import { expectCodedRefusal } from '../../common/__tests__/coded-refusal';

// The refusals of a binding, a message, a mapping group, a mapping rule or the order of a hop that another one already holds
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
    status: 400, code: 'INTERFACE_MAPPING_SET_NAME_TAKEN', message: 'A mapping set with this name already exists',
    params: { name: 'Orders' },
  }, () => assertMessageName({ query: async () => [{ id: 'set-1', name: 'orders' }] } as any, 'tenant-1', 'interface-1', 'Orders', null));
  await expectCodedRefusal({
    status: 400, code: 'INTERFACE_MAPPING_RULE_KEY_TAKEN', message: 'A mapping rule with this rule_key already exists in this set',
    params: { key: 'ORD-1' },
  }, () => svc.ensureRuleKeyUnique('set-1', 'ORD-1', managerFinding({ one: { id: 'rule-1' } })));
}

async function testConnectionHopOrderTaken() {
  const svc: any = Object.create(ConnectionsLegsService.prototype);
  svc.ensureConnection = async () => undefined;
  const taken = { status: 400, code: 'CONNECTION_HOP_ORDER_TAKEN', message: 'Hop order 2 already exists for this connection', params: { order: 2 } } as const;
  const manager = (one: unknown) => managerFinding({ one, many: [{ id: 'hop-2', order_index: 2 }] });
  await expectCodedRefusal(taken, () => svc.createLeg('connection-1', 'tenant-1', { order_index: 2 }, null, { manager: manager(null) }));
  const repository = { findOne: async ({ where }: any) => (where.id ? { id: 'hop-1', order_index: 1 } : { id: 'hop-2', order_index: 2 }) };
  await expectCodedRefusal(taken, () => svc.updateLeg('connection-1', 'hop-1', 'tenant-1', { order_index: 2 }, null, { manager: { getRepository: () => repository } }));
}

async function main() {
  await testBindingTaken();
  await testMappingGroupAndRuleTaken();
  await testConnectionHopOrderTaken();
  console.log('interface-taken-refusals.spec: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
