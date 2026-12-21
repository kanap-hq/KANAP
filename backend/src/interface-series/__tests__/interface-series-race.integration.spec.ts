// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { InterfaceSharingCommandsService } from '../../interface-bindings/interface-sharing-commands.service';
import { IsolatedInterfaceEditor } from '../../interfaces/isolated-interface-editor';
import { services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { InterfacesService } from '../../interfaces/services/interfaces.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { assert, assertSucceeded, progress, runRaceSpecs, settle, withRace } from '../../spend/__tests__/race-harness';
import { Tenant } from '../../tenants/tenant.entity';
import { InterfaceSeriesService } from '../interface-series.service';

// Two confirmations of one series with the same idempotency key, on two connections of committed
// data (a double click, a request sent again after a lost answer): the first one holds the key's
// lock until it commits, the second waits for it, then answers the first result. One series.

function seriesService(mg: EntityManager, complete: boolean) {
  const settings = new ItOpsSettingsService(mg.getRepository(Tenant), mg.getRepository(Location), new AuditService(mg.getRepository(AuditLog)));
  const editor = complete ? new IsolatedInterfaceEditor(settings) : undefined;
  const base = services(mg, editor);
  (base.crud as any).integratedDocuments.provisionForInterface = async () => undefined;
  return new InterfaceSeriesService(new InterfacesService({} as any, base.crud, base.management, {} as any),
    new InterfaceInstanceCommandsService(settings), new InterfaceSharingCommandsService(settings), settings, editor);
}

async function testOneKeyTwoConfirmations(complete: boolean) {
  await withRace('interface-series-key', async (race) => {
    const { tenantId } = race;
    const command = await race.seedWith(async (runner) => {
      const person = await seedPerson(runner, tenantId, { first: 'Ada', last: 'Race' }, { applications: 'member' });
      const app = async (name: string) => (await runner.query('INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [tenantId, name]))[0].id;
      const [source, target, other] = [await app('ERP'), await app('Store'), await app('Warehouse')];
      const [model] = await runner.query(
        `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
         VALUES ($1, 'ERP → Store', 'Stock', $2, $3, 'master_data', 'direct', 'active') RETURNING id`, [tenantId, source, target]);
      const [leg] = await runner.query(
        `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format,
                                     order_index, source_application_id, target_application_id)
         VALUES ($1, $2, 'direct', 'source', 'target', 'scheduled', 'etl_batch', 'json', 1, $3, $4) RETURNING id`,
        [tenantId, model.id, complete ? source : null, complete ? target : null]);
      if (complete) return { userId: person.id as string, body: { operation: 'create_interface_series', interface_id: model.id,
        model_leg_id: leg.id, side: 'targets', rows: [{ application_id: other, name: 'ERP → Warehouse', deployments: [] }] } };
      return { userId: person.id as string, body: { operation: 'create_interface_series', interface_id: model.id, side: 'targets',
        rows: [{ source_application_id: source, target_application_id: other, name: 'ERP → Warehouse' }] } };
    });
    const actor = { tenantId, userId: command.userId, permissions: { applications: 'member' }, isAdmin: false };
    const shown = await race.seedWith((runner) => seriesService(runner.manager, complete).preview(command.body, actor, { manager: runner.manager }));
    const key = randomUUID();
    const confirm = (mg: EntityManager) => seriesService(mg, complete).apply(command.body, actor, { manager: mg, fingerprint: shown.fingerprint, idempotencyKey: key });

    const [first, second] = [await race.open('first'), await race.open('second')];
    const gate = race.gate(first, { label: 'after the key lock', when: 'after', match: (text) => text.includes('pg_advisory_xact_lock') });
    const one = race.start(first, confirm);
    assert.equal(await progress(one, { party: first, gate }), 'gated');
    const two = race.start(second, confirm);
    assert.equal(await progress(two, { party: second }), 'blocked', 'the second confirmation waits for the first');
    gate.release();
    const [a, b] = [await settle(one), await settle(two)];
    assertSucceeded(a, 'first');
    assertSucceeded(b, 'second');
    assert.deepEqual(b.ok && b.value, a.ok && a.value, 'the second answers the first result');
    const [counts] = await race.read(
      `SELECT (SELECT count(*)::int FROM interfaces WHERE tenant_id = $1) AS interfaces,
              (SELECT count(*)::int FROM audit_log WHERE tenant_id = $1 AND table_name = 'interface_series') AS series`, [tenantId]);
    assert.deepEqual(counts, { interfaces: 2, series: 1 }, 'one series');
  });
}

void runRaceSpecs('interface-series-race.integration.spec', [
  ['one key, two confirmations: one series, the first result twice', () => testOneKeyTwoConfirmations(false)],
  ['one key, two confirmations of a local replacement', () => testOneKeyTwoConfirmations(true)],
]);
